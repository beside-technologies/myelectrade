-- =============================================================================
-- MyElectrade Migration 0009: Dedicated Customer Support Rep, Dispatch Counter Officer
-- & Regional Branch Manager Roles (Complete 10-Role Enterprise RBAC)
-- =============================================================================

-- 1. Add Granular Permissions for Customer Support Chat & Dispatch Counter Handover
INSERT INTO public.permissions (code, module, resource, action, description) VALUES
  ('crm:support:reply', 'crm', 'support', 'reply', 'Read and reply to client support messages and start outreach threads'),
  ('wms:dispatch:handover', 'wms', 'dispatch', 'handover', 'Issue and verify 6-digit pickup PINs, log cargo waybills, and mark shipments dispatched or delivered')
ON CONFLICT (code) DO NOTHING;

-- 2. Add 3 Real-World Wholesale Electronics Roles
INSERT INTO public.roles (code, name, description, is_system) VALUES
  (
    'customer_support_rep',
    'Customer Support & Sales Rep',
    'Responds to buyer chats, sends B2B quotes, tracks orders and stock availability, and logs restock requests without editing prices, CAC verification, or payments.',
    true
  ),
  (
    'dispatch_logistics_officer',
    'Dispatch & Counter Officer',
    'Operates the pickup counter and cargo park handover: verifies 6-digit runner pickup PINs, logs carrier waybills, and marks packed shipments dispatched or delivered.',
    true
  ),
  (
    'branch_manager',
    'Branch / Hub Manager',
    'Runs a regional hub end-to-end (local warehouse operations, bins, picking, inter-hub transfers, CAC verification, client limits, and support chat) without bank, payment, FX, or supplier cost access.',
    true
  )
ON CONFLICT (code) DO NOTHING;

-- 3. Map Permissions to Existing & New Roles (Strictly Cost-Masked & SoD-Safe)
INSERT INTO public.role_permissions (role_code, permission_code) VALUES
  -- Existing roles receiving the new explicit granular permissions
  ('owner', 'crm:support:reply'),
  ('owner', 'wms:dispatch:handover'),
  ('ops_catalog_manager', 'crm:support:reply'),
  ('finance_controller', 'crm:support:reply'),
  ('warehouse_supervisor', 'wms:dispatch:handover'),

  -- Customer Support & Sales Rep (front-line client messaging + quotes + read-only order/stock lookup)
  ('customer_support_rep', 'crm:support:reply'),
  ('customer_support_rep', 'crm:dealer:read'),
  ('customer_support_rep', 'crm:quote:read'),
  ('customer_support_rep', 'crm:quote:write'),
  ('customer_support_rep', 'orders:order:read'),
  ('customer_support_rep', 'catalog:product:read'),

  -- Dispatch & Counter Officer (front-counter pickup PIN release + cargo waybill handover only)
  ('dispatch_logistics_officer', 'wms:dispatch:handover'),
  ('dispatch_logistics_officer', 'orders:order:read'),

  -- Branch / Hub Manager (full regional hub ops + local CRM/KYB/chat; zero bank/payment/cost/FX/write-off access)
  ('branch_manager', 'wms:bin:manage'),
  ('branch_manager', 'wms:grn:write'),
  ('branch_manager', 'wms:inventory:read'),
  ('branch_manager', 'wms:inventory:write'),
  ('branch_manager', 'wms:order:pick_pack'),
  ('branch_manager', 'wms:dispatch:handover'),
  ('branch_manager', 'wms:cycle_count:execute'),
  ('branch_manager', 'orders:order:read'),
  ('branch_manager', 'orders:order:write'),
  ('branch_manager', 'crm:dealer:read'),
  ('branch_manager', 'crm:dealer:write'),
  ('branch_manager', 'crm:kyb:review'),
  ('branch_manager', 'crm:quote:read'),
  ('branch_manager', 'crm:quote:write'),
  ('branch_manager', 'crm:support:reply'),
  ('branch_manager', 'catalog:product:read')
ON CONFLICT DO NOTHING;

-- 4. Update Segregation of Duties Guard to Also Block Dispatch Handover + Payment Confirmation
CREATE OR REPLACE FUNCTION private.enforce_incompatible_roles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_owner BOOLEAN;
  v_has_pick_or_dispatch BOOLEAN;
  v_has_pay_confirm BOOLEAN;
  v_has_cycle BOOLEAN;
  v_has_writeoff BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE staff_id = NEW.staff_id AND role_code = 'owner'
  ) OR NEW.role_code = 'owner' INTO v_is_owner;

  IF v_is_owner THEN
    RETURN NEW;
  END IF;

  WITH effective_perms AS (
    SELECT rp.permission_code
    FROM public.staff_roles sr
    JOIN public.role_permissions rp ON rp.role_code = sr.role_code
    WHERE sr.staff_id = NEW.staff_id
    UNION
    SELECT rp2.permission_code
    FROM public.role_permissions rp2
    WHERE rp2.role_code = NEW.role_code
  )
  SELECT
    EXISTS (
      SELECT 1 FROM effective_perms
      WHERE permission_code IN ('wms:order:pick_pack', 'wms:dispatch:handover')
    ),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'finance:payment:confirm'),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'wms:cycle_count:execute'),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'wms:writeoff:approve')
  INTO v_has_pick_or_dispatch, v_has_pay_confirm, v_has_cycle, v_has_writeoff;

  IF v_has_pick_or_dispatch AND v_has_pay_confirm THEN
    RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_CONFLICT: Non-owner cannot hold both physical pick/dispatch handover and payment confirmation permissions';
  END IF;

  IF v_has_cycle AND v_has_writeoff THEN
    RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_CONFLICT: Non-owner cannot hold both blind cycle-count execution and write-off approval permissions';
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Update Support Inbox RLS Policies for Dedicated Customer Support Reps (crm:support:reply)
DROP POLICY IF EXISTS support_threads_select ON public.support_threads;
CREATE POLICY support_threads_select ON public.support_threads
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('crm:support:reply'))
    OR (SELECT private.has_permission('crm:dealer:read'))
    OR (SELECT private.has_permission('orders:order:read'))
  );

DROP POLICY IF EXISTS support_threads_insert_staff ON public.support_threads;
CREATE POLICY support_threads_insert_staff ON public.support_threads
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (SELECT private.has_permission('crm:support:reply'))
      OR (SELECT private.has_permission('crm:dealer:write'))
      OR (SELECT private.has_permission('orders:order:write'))
      OR (SELECT private.has_permission('finance:payment:confirm'))
    )
  );

DROP POLICY IF EXISTS support_threads_update_staff ON public.support_threads;
CREATE POLICY support_threads_update_staff ON public.support_threads
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.has_permission('crm:support:reply'))
    OR (SELECT private.has_permission('crm:dealer:write'))
    OR (SELECT private.has_permission('orders:order:write'))
    OR (SELECT private.has_permission('finance:payment:confirm'))
  )
  WITH CHECK (
    (SELECT private.has_permission('crm:support:reply'))
    OR (SELECT private.has_permission('crm:dealer:write'))
    OR (SELECT private.has_permission('orders:order:write'))
    OR (SELECT private.has_permission('finance:payment:confirm'))
  );

DROP POLICY IF EXISTS support_messages_select ON public.support_messages;
CREATE POLICY support_messages_select ON public.support_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_threads st
      WHERE st.id = thread_id
        AND (
          st.buyer_user_id = (SELECT auth.uid())
          OR (st.organization_id IS NOT NULL AND (SELECT private.is_org_member(st.organization_id)))
          OR (SELECT private.has_permission('crm:support:reply'))
          OR (SELECT private.has_permission('crm:dealer:read'))
          OR (SELECT private.has_permission('orders:order:read'))
        )
    )
  );

DROP POLICY IF EXISTS support_messages_insert_staff ON public.support_messages;
CREATE POLICY support_messages_insert_staff ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND sender_kind = 'staff'
    AND (
      (SELECT private.has_permission('crm:support:reply'))
      OR (SELECT private.has_permission('crm:dealer:write'))
      OR (SELECT private.has_permission('orders:order:write'))
      OR (SELECT private.has_permission('finance:payment:confirm'))
    )
  );

-- 6. Allow Dispatch & Counter Officers to View & Hand Over Shipments (Without Opening New Splits or Vault Access)
DROP POLICY IF EXISTS shipments_select ON public.shipments;
CREATE POLICY shipments_select ON public.shipments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (
          o.buyer_user_id = (SELECT auth.uid())
          OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
          OR (SELECT private.has_permission('wms:order:pick_pack'))
          OR (SELECT private.has_permission('wms:dispatch:handover'))
          OR (SELECT private.has_permission('orders:order:read'))
        )
    )
  );

DROP POLICY IF EXISTS shipments_update_dispatch ON public.shipments;
CREATE POLICY shipments_update_dispatch ON public.shipments
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('wms:dispatch:handover')))
  WITH CHECK ((SELECT private.has_permission('wms:dispatch:handover')));

-- 7. Upgrade Hub Pickup PIN RPCs: Allow wms:dispatch:handover + Dynamic Multi-Warehouse Name
CREATE OR REPLACE FUNCTION public.issue_shipment_pickup_pin(p_shipment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_pin TEXT;
  v_order_id UUID;
  v_buyer_id UUID;
  v_wh_name TEXT;
BEGIN
  IF v_uid IS NULL OR (
    NOT private.has_permission('wms:order:pick_pack')
    AND NOT private.has_permission('wms:dispatch:handover')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:order:pick_pack or wms:dispatch:handover permission required';
  END IF;

  SELECT sh.order_id, o.buyer_user_id, COALESCE(w.name, 'our pickup hub')
  INTO v_order_id, v_buyer_id, v_wh_name
  FROM public.shipments sh
  JOIN public.orders o ON o.id = sh.order_id
  LEFT JOIN public.warehouses w ON w.id = sh.warehouse_id
  WHERE sh.id = p_shipment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SHIPMENT_NOT_FOUND';
  END IF;

  v_pin := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

  INSERT INTO public.shipment_pickup_secrets (shipment_id, pickup_pin_hash, pickup_pin_display_for_buyer, generated_by)
  VALUES (p_shipment_id, encode(extensions.digest(v_pin, 'sha256'), 'hex'), v_pin, v_uid)
  ON CONFLICT (shipment_id) DO UPDATE
  SET pickup_pin_hash = EXCLUDED.pickup_pin_hash,
      pickup_pin_display_for_buyer = EXCLUDED.pickup_pin_display_for_buyer,
      generated_by = v_uid,
      created_at = now(),
      verified_at = NULL;

  UPDATE public.shipments
  SET status = 'ready_for_pickup', updated_at = now()
  WHERE id = p_shipment_id;

  INSERT INTO public.notifications (user_id, category, title, body, link_path)
  VALUES (
    v_buyer_id,
    'shipment',
    'Hub Pickup PIN Ready',
    'Your order is packed for collection at ' || v_wh_name || '. Share your 6-digit Pickup PIN only with your authorized runner.',
    '/app/orders/' || v_order_id::text
  );

  RETURN jsonb_build_object('status', 'pin_issued_to_buyer', 'shipment_id', p_shipment_id);
END;
$$;

REVOKE ALL ON FUNCTION public.issue_shipment_pickup_pin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_shipment_pickup_pin(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_shipment_pickup_pin(
  p_shipment_id UUID,
  p_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_secret public.shipment_pickup_secrets%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR (
    NOT private.has_permission('wms:order:pick_pack')
    AND NOT private.has_permission('wms:dispatch:handover')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:order:pick_pack or wms:dispatch:handover permission required';
  END IF;

  SELECT * INTO v_secret FROM public.shipment_pickup_secrets WHERE shipment_id = p_shipment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_ACTIVE_PICKUP_PIN';
  END IF;

  IF v_secret.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'PICKUP_PIN_ALREADY_USED';
  END IF;

  IF v_secret.pickup_pin_hash <> encode(extensions.digest(TRIM(p_pin), 'sha256'), 'hex') THEN
    RAISE EXCEPTION 'INVALID_PICKUP_PIN';
  END IF;

  UPDATE public.shipment_pickup_secrets
  SET verified_at = now(), pickup_pin_display_for_buyer = NULL
  WHERE shipment_id = p_shipment_id;

  UPDATE public.shipments
  SET status = 'delivered',
      pickup_pin_verified_at = now(),
      delivered_at = now(),
      dispatched_by = v_uid,
      dispatched_at = COALESCE(dispatched_at, now()),
      updated_at = now()
  WHERE id = p_shipment_id;

  UPDATE public.serialized_units su
  SET status = 'dispatched',
      dispatched_at = COALESCE(su.dispatched_at, now()),
      updated_at = now()
  FROM public.shipment_items si
  WHERE si.shipment_id = p_shipment_id AND si.unit_id = su.id;

  RETURN jsonb_build_object('verified', true, 'shipment_id', p_shipment_id, 'status', 'delivered');
END;
$$;

REVOKE ALL ON FUNCTION public.verify_shipment_pickup_pin(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_shipment_pickup_pin(UUID, TEXT) TO authenticated;
