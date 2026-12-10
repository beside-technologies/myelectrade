-- =============================================================================
-- MyElectrade Migration 0008: Multi-Warehouse Locations, Staff Scopes & Inter-Hub Transfers
-- Enables creating and managing warehouses in multiple Nigerian cities/states,
-- assigning staff to one or more hubs, transferring serialized inventory between
-- hubs, and letting buyers choose an active pickup hub at checkout.
-- =============================================================================

-- 1. Allow authenticated buyers to view active pickup hub locations at checkout
-- (Only operational public location info: code, name, city, state, address)
DROP POLICY IF EXISTS warehouses_select_active_buyers ON public.warehouses;
CREATE POLICY warehouses_select_active_buyers ON public.warehouses
  FOR SELECT TO authenticated
  USING (is_active = true);

-- 2. Helpful index for multi-warehouse stock and transfer lookups
CREATE INDEX IF NOT EXISTS idx_serialized_units_warehouse_status
  ON public.serialized_units (warehouse_id, status);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_status_to_wh
  ON public.stock_transfers (status, to_warehouse_id);

-- 3. Atomic RPC: Create a new warehouse location and auto-seed standard bins
CREATE OR REPLACE FUNCTION public.create_warehouse_location(
  p_code TEXT,
  p_name TEXT,
  p_city TEXT,
  p_state TEXT,
  p_address TEXT,
  p_is_central_hub BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_clean_code TEXT := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_code, '')), '[^A-Za-z0-9_-]', '', 'g'));
  v_prefix TEXT;
  v_wh_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT private.has_role('owner') THEN
    RAISE EXCEPTION 'FORBIDDEN: Only the Owner can add new warehouse locations.';
  END IF;

  IF LENGTH(v_clean_code) < 3 OR LENGTH(TRIM(COALESCE(p_name, ''))) < 2 THEN
    RAISE EXCEPTION 'INVALID_WAREHOUSE: Warehouse code (min 3 chars) and name are required.';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_city, ''))) < 2 OR LENGTH(TRIM(COALESCE(p_state, ''))) < 2 THEN
    RAISE EXCEPTION 'INVALID_LOCATION: City and State are required.';
  END IF;

  IF p_is_central_hub THEN
    UPDATE public.warehouses SET is_central_hub = false, updated_at = now() WHERE is_central_hub = true;
  END IF;

  INSERT INTO public.warehouses (code, name, city, state, address, is_central_hub, is_active)
  VALUES (
    v_clean_code,
    TRIM(p_name),
    TRIM(p_city),
    TRIM(p_state),
    COALESCE(NULLIF(TRIM(p_address), ''), TRIM(p_city) || ', ' || TRIM(p_state)),
    COALESCE(p_is_central_hub, false),
    true
  )
  RETURNING id INTO v_wh_id;

  -- Auto-provision standard operational bins so the warehouse can receive stock immediately
  v_prefix := LEFT(SPLIT_PART(v_clean_code, '-', 1), 6);
  IF v_prefix = '' THEN v_prefix := LEFT(v_clean_code, 6); END IF;

  INSERT INTO public.warehouse_bins (warehouse_id, bin_code, zone_type, description)
  VALUES
    (v_wh_id, v_prefix || '-VAULT-01', 'vault', 'Primary high-value device vault'),
    (v_wh_id, v_prefix || '-QA-BENCH', 'qa_bench', '40-point diagnostic intake bench'),
    (v_wh_id, v_prefix || '-DISPATCH-HOLD', 'dispatch_hold', 'Packed shipments ready for pickup or cargo'),
    (v_wh_id, v_prefix || '-RMA-QUARANTINE', 'rma_quarantine', 'Quarantine and warranty inspection shelf'),
    (v_wh_id, v_prefix || '-ACC-SHELF-01', 'accessories_shelf', 'Quantity-tracked accessories shelf')
  ON CONFLICT (warehouse_id, bin_code) DO NOTHING;

  -- Automatically grant the creating Owner access scope to the new warehouse
  INSERT INTO public.staff_warehouse_scopes (staff_id, warehouse_id)
  SELECT s.id, v_wh_id
  FROM public.staff s
  WHERE s.user_id = v_actor
  ON CONFLICT DO NOTHING;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'warehouse_created',
    'warehouses',
    v_wh_id::text,
    'Added warehouse ' || v_clean_code || ' (' || TRIM(p_city) || ', ' || TRIM(p_state) || ')',
    jsonb_build_object(
      'code', v_clean_code,
      'name', TRIM(p_name),
      'city', TRIM(p_city),
      'state', TRIM(p_state),
      'is_central_hub', COALESCE(p_is_central_hub, false)
    )
  );

  RETURN jsonb_build_object('warehouse_id', v_wh_id, 'code', v_clean_code, 'name', TRIM(p_name));
END;
$$;

REVOKE ALL ON FUNCTION public.create_warehouse_location(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_warehouse_location(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- 4. Atomic RPC: Assign or remove a warehouse scope on an existing staff member
CREATE OR REPLACE FUNCTION public.manage_staff_warehouses(
  p_staff_id UUID,
  p_warehouse_id UUID,
  p_action TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_wh_code TEXT;
  v_staff_code TEXT;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('security:rbac:manage') THEN
    RAISE EXCEPTION 'FORBIDDEN: security:rbac:manage permission required.';
  END IF;

  IF p_action NOT IN ('add', 'remove') THEN
    RAISE EXCEPTION 'INVALID_ACTION: Expected add or remove.';
  END IF;

  SELECT staff_code INTO v_staff_code FROM public.staff WHERE id = p_staff_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_NOT_FOUND';
  END IF;

  SELECT code INTO v_wh_code FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WAREHOUSE_NOT_FOUND';
  END IF;

  IF p_action = 'add' THEN
    INSERT INTO public.staff_warehouse_scopes (staff_id, warehouse_id)
    VALUES (p_staff_id, p_warehouse_id)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.staff_warehouse_scopes
    WHERE staff_id = p_staff_id AND warehouse_id = p_warehouse_id;
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'staff_warehouse_' || p_action,
    'staff_warehouse_scopes',
    p_staff_id::text,
    'Warehouse ' || v_wh_code || ' ' || p_action || ' on ' || v_staff_code,
    jsonb_build_object('staff_code', v_staff_code, 'warehouse_code', v_wh_code, 'action', p_action)
  );

  RETURN jsonb_build_object('ok', true, 'staff_code', v_staff_code, 'warehouse_code', v_wh_code);
END;
$$;

REVOKE ALL ON FUNCTION public.manage_staff_warehouses(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_staff_warehouses(UUID, UUID, TEXT) TO authenticated;

-- 5. Atomic RPC: Transfer a serialized unit between two warehouses (instant or tracked)
CREATE OR REPLACE FUNCTION public.transfer_serialized_unit(
  p_scanned_identifier TEXT,
  p_to_warehouse_id UUID,
  p_to_bin_id UUID DEFAULT NULL,
  p_complete_immediately BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_clean_id TEXT := UPPER(TRIM(COALESCE(p_scanned_identifier, '')));
  v_unit public.serialized_units%ROWTYPE;
  v_dest_bin_id UUID := p_to_bin_id;
  v_transfer_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('wms:inventory:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:inventory:write permission required.';
  END IF;

  IF v_clean_id = '' THEN
    RAISE EXCEPTION 'INVALID_IDENTIFIER: Scan or enter an IMEI or serial number.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.warehouses WHERE id = p_to_warehouse_id AND is_active = true) THEN
    RAISE EXCEPTION 'INVALID_DESTINATION: Destination warehouse is missing or inactive.';
  END IF;

  SELECT * INTO v_unit
  FROM public.serialized_units
  WHERE UPPER(COALESCE(imei_1, '')) = v_clean_id
     OR UPPER(COALESCE(serial_no, '')) = v_clean_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNIT_NOT_FOUND: No serialized device matched %.', v_clean_id;
  END IF;

  IF v_unit.status NOT IN ('available', 'intake_qa') THEN
    RAISE EXCEPTION 'UNIT_NOT_TRANSFERABLE: Device is currently % and cannot be transferred.', v_unit.status;
  END IF;

  IF v_unit.warehouse_id = p_to_warehouse_id AND (v_dest_bin_id IS NULL OR v_unit.bin_id = v_dest_bin_id) THEN
    RAISE EXCEPTION 'SAME_LOCATION: Device is already in the selected warehouse and bin.';
  END IF;

  IF v_dest_bin_id IS NULL THEN
    SELECT id INTO v_dest_bin_id
    FROM public.warehouse_bins
    WHERE warehouse_id = p_to_warehouse_id AND is_active = true
    ORDER BY (zone_type = 'vault') DESC, bin_code ASC
    LIMIT 1;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.warehouse_bins
      WHERE id = v_dest_bin_id AND warehouse_id = p_to_warehouse_id
    ) THEN
      RAISE EXCEPTION 'BIN_MISMATCH: Selected destination bin does not belong to the destination warehouse.';
    END IF;
  END IF;

  INSERT INTO public.stock_transfers (
    unit_id,
    variant_id,
    qty,
    from_warehouse_id,
    from_bin_id,
    to_warehouse_id,
    to_bin_id,
    handed_over_by,
    received_by,
    status,
    received_at
  )
  VALUES (
    v_unit.id,
    v_unit.variant_id,
    1,
    v_unit.warehouse_id,
    v_unit.bin_id,
    p_to_warehouse_id,
    v_dest_bin_id,
    v_actor,
    CASE WHEN p_complete_immediately THEN v_actor ELSE NULL END,
    CASE WHEN p_complete_immediately THEN 'completed' ELSE 'in_transit' END,
    CASE WHEN p_complete_immediately THEN now() ELSE NULL END
  )
  RETURNING id INTO v_transfer_id;

  IF p_complete_immediately THEN
    UPDATE public.serialized_units
    SET warehouse_id = p_to_warehouse_id,
        bin_id = v_dest_bin_id,
        updated_at = now()
    WHERE id = v_unit.id;
  ELSE
    -- Hide in-transit unit from active storefront sale until destination hub receives it
    UPDATE public.serialized_units
    SET status = 'quarantine',
        updated_at = now()
    WHERE id = v_unit.id;
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    CASE WHEN p_complete_immediately THEN 'warehouse_transfer_completed' ELSE 'warehouse_transfer_dispatched' END,
    'stock_transfers',
    v_transfer_id::text,
    'Transferred unit ' || COALESCE(v_unit.imei_1, v_unit.serial_no),
    jsonb_build_object(
      'unit_id', v_unit.id,
      'from_warehouse_id', v_unit.warehouse_id,
      'to_warehouse_id', p_to_warehouse_id,
      'to_bin_id', v_dest_bin_id,
      'completed', p_complete_immediately
    )
  );

  RETURN jsonb_build_object(
    'transfer_id', v_transfer_id,
    'identifier', COALESCE(v_unit.imei_1, v_unit.serial_no),
    'status', CASE WHEN p_complete_immediately THEN 'completed' ELSE 'in_transit' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_serialized_unit(TEXT, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_serialized_unit(TEXT, UUID, UUID, BOOLEAN) TO authenticated;

-- 6. Atomic RPC: Receive an in-transit inter-warehouse transfer at destination hub
CREATE OR REPLACE FUNCTION public.receive_stock_transfer(
  p_transfer_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_tr public.stock_transfers%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('wms:inventory:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:inventory:write permission required.';
  END IF;

  SELECT * INTO v_tr FROM public.stock_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRANSFER_NOT_FOUND';
  END IF;

  IF v_tr.status <> 'in_transit' THEN
    RAISE EXCEPTION 'TRANSFER_ALREADY_CLOSED: Transfer is already %.', v_tr.status;
  END IF;

  UPDATE public.stock_transfers
  SET status = 'completed',
      received_by = v_actor,
      received_at = now()
  WHERE id = p_transfer_id;

  IF v_tr.unit_id IS NOT NULL THEN
    UPDATE public.serialized_units
    SET warehouse_id = v_tr.to_warehouse_id,
        bin_id = v_tr.to_bin_id,
        status = 'available',
        updated_at = now()
    WHERE id = v_tr.unit_id;
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'warehouse_transfer_received',
    'stock_transfers',
    p_transfer_id::text,
    'Received inter-warehouse transfer into destination hub',
    jsonb_build_object('unit_id', v_tr.unit_id, 'to_warehouse_id', v_tr.to_warehouse_id, 'to_bin_id', v_tr.to_bin_id)
  );

  RETURN jsonb_build_object('ok', true, 'transfer_id', p_transfer_id);
END;
$$;

REVOKE ALL ON FUNCTION public.receive_stock_transfer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer(UUID) TO authenticated;
