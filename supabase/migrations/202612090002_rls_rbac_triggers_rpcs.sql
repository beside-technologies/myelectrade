-- =============================================================================
-- MyElectrade Migration 0002: RLS, Private Security Helpers, Triggers & Atomic RPCs
-- Strictly adheres to Supabase Postgres Security & Performance Best Practices:
--   - ENABLE ROW LEVEL SECURITY on every public table
--   - Zero deprecated auth.role() calls; uses TO authenticated / TO anon
--   - Wrapped (select auth.uid()) for InitPlan caching
--   - Every UPDATE policy has BOTH USING and WITH CHECK
--   - All SECURITY DEFINER helpers live in private schema with SET search_path = ''
--   - Views use WITH (security_invoker = true)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PRIVATE SECURITY HELPERS (never exposed on PostgREST Data API)
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    JOIN public.staff_roles sr ON sr.staff_id = s.id
    JOIN public.role_permissions rp ON rp.role_code = sr.role_code
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
      AND (rp.permission_code = p_permission OR sr.role_code = 'owner')
  );
$$;

CREATE OR REPLACE FUNCTION private.has_role(p_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    JOIN public.staff_roles sr ON sr.staff_id = s.id
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
      AND sr.role_code = p_role
  );
$$;

CREATE OR REPLACE FUNCTION private.is_org_member(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = p_org_id
      AND o.owner_user_id = (SELECT auth.uid())
  ) OR EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = (SELECT auth.uid())
      AND om.is_active = true
      AND om.revoked_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION private.is_org_owner(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = p_org_id
      AND o.owner_user_id = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION private.user_has_unpaid_order()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE (o.buyer_user_id = (SELECT auth.uid())
           OR (o.organization_id IS NOT NULL AND private.is_org_member(o.organization_id)))
      AND o.status IN ('awaiting_payment', 'partially_paid', 'payment_review')
  );
$$;

REVOKE ALL ON FUNCTION private.is_active_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_permission(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_role(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_org_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_org_owner(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.user_has_unpaid_order() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_active_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_role(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_org_member(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_org_owner(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.user_has_unpaid_order() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. AUTH SIGNUP PROFILE TRIGGER
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', '')), '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();

-- -----------------------------------------------------------------------------
-- 3. SINGLE-SOURCE-OF-TRUTH INVENTORY TRIGGERS (NO MANUAL STOCK DRIFT)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sync_serialized_variant_qty()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_variant_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_variant_id := OLD.variant_id;
  ELSE
    v_variant_id := NEW.variant_id;
  END IF;

  UPDATE public.product_variants pv
  SET available_qty = (
    SELECT COUNT(*)::INT
    FROM public.serialized_units su
    WHERE su.variant_id = v_variant_id
      AND su.status = 'available'
  ),
  updated_at = now()
  WHERE pv.id = v_variant_id;

  IF TG_OP = 'UPDATE' AND OLD.variant_id IS DISTINCT FROM NEW.variant_id THEN
    UPDATE public.product_variants pv
    SET available_qty = (
      SELECT COUNT(*)::INT
      FROM public.serialized_units su
      WHERE su.variant_id = OLD.variant_id
        AND su.status = 'available'
    ),
    updated_at = now()
    WHERE pv.id = OLD.variant_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_sync_serialized_qty
  AFTER INSERT OR UPDATE OF status, variant_id OR DELETE ON public.serialized_units
  FOR EACH ROW EXECUTE FUNCTION private.sync_serialized_variant_qty();

CREATE OR REPLACE FUNCTION private.sync_quantity_variant_qty()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.variant_id IS NOT NULL THEN
    UPDATE public.product_variants pv
    SET available_qty = GREATEST(0, COALESCE((
      SELECT SUM(im.qty_delta)::INT
      FROM public.inventory_movements im
      WHERE im.variant_id = NEW.variant_id
    ), 0)),
    updated_at = now()
    WHERE pv.id = NEW.variant_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_quantity_qty
  AFTER INSERT ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION private.sync_quantity_variant_qty();

-- -----------------------------------------------------------------------------
-- 4. GOVERNANCE, INCOMPATIBLE ROLE GUARD & IMMUTABILITY TRIGGERS
-- -----------------------------------------------------------------------------
-- Incompatible Role Guard: block non-owner from holding conflicting SoD pairs
CREATE OR REPLACE FUNCTION private.enforce_incompatible_roles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_owner BOOLEAN;
  v_has_pick BOOLEAN;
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
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'wms:order:pick_pack'),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'finance:payment:confirm'),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'wms:cycle_count:execute'),
    EXISTS (SELECT 1 FROM effective_perms WHERE permission_code = 'wms:writeoff:approve')
  INTO v_has_pick, v_has_pay_confirm, v_has_cycle, v_has_writeoff;

  IF v_has_pick AND v_has_pay_confirm THEN
    RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_CONFLICT: Non-owner cannot hold both wms:order:pick_pack and finance:payment:confirm';
  END IF;

  IF v_has_cycle AND v_has_writeoff THEN
    RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_CONFLICT: Non-owner cannot hold both wms:cycle_count:execute and wms:writeoff:approve';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_incompatible_roles
  BEFORE INSERT OR UPDATE ON public.staff_roles
  FOR EACH ROW EXECUTE FUNCTION private.enforce_incompatible_roles();

-- Progressive Governance Trigger (solo_owner_mode vs dual_control_mode)
CREATE OR REPLACE FUNCTION private.enforce_progressive_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mode TEXT;
BEGIN
  IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
    SELECT governance_mode INTO v_mode FROM public.governance_settings WHERE id = 1;

    IF NEW.approved_by IS NULL THEN
      RAISE EXCEPTION 'GOVERNANCE_ERROR: approved_by is required when approving a request';
    END IF;

    IF NEW.approved_by = NEW.created_by THEN
      IF v_mode = 'dual_control_mode' THEN
        RAISE EXCEPTION 'DUAL_CONTROL_VIOLATION: created_by and approved_by must be different staff members in dual_control_mode';
      END IF;

      -- In solo_owner_mode, self-approval requires explicit solo_owner_override, step-up verification, and reason
      IF NOT NEW.solo_owner_override OR NEW.step_up_otp_verified_at IS NULL OR LENGTH(TRIM(COALESCE(NEW.reason, ''))) < 8 THEN
        RAISE EXCEPTION 'SOLO_OWNER_OVERRIDE_REQUIRED: Self-approval requires solo_owner_override = true, step_up_otp_verified_at, and a detailed reason';
      END IF;
    END IF;

    INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, solo_owner_override, reason, delta_json)
    VALUES (
      NEW.approved_by,
      'approval_granted:' || NEW.action_type,
      NEW.entity_table,
      NEW.entity_id::text,
      NEW.solo_owner_override,
      NEW.reason,
      jsonb_strip_nulls(jsonb_build_object('status', NEW.status, 'decision_notes', NEW.decision_notes))
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_progressive_governance
  BEFORE UPDATE ON public.approval_requests
  FOR EACH ROW EXECUTE FUNCTION private.enforce_progressive_governance();

-- Immutability Guard for NRS Invoices, Fiscal Credit Notes, and Audit Log
CREATE OR REPLACE FUNCTION private.prevent_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: Table %.% is append-only under NRS/NTAA compliance and cannot be updated or deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_immutable_invoices
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_mutation();

CREATE TRIGGER trg_immutable_credit_notes
  BEFORE UPDATE OR DELETE ON public.fiscal_credit_notes
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_mutation();

CREATE TRIGGER trg_immutable_audit_log
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_mutation();

REVOKE UPDATE, DELETE ON public.audit_log FROM anon, authenticated;
REVOKE UPDATE, DELETE ON public.invoices FROM anon, authenticated;
REVOKE UPDATE, DELETE ON public.fiscal_credit_notes FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. ENABLE ROW LEVEL SECURITY ON EVERY SINGLE PUBLIC TABLE
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_pickup_reps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyb_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_warehouse_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.governance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_vault_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.po_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grn_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landed_cost_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landed_cost_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cogs_variance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_credit_memos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_rmas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fx_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_bins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seal_rolls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.serialized_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.serialized_unit_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_seal_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cycle_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cycle_count_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_writeoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spare_parts_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disassembly_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_reps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_demand_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proforma_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipping_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packing_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiscal_credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sample_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranty_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 6. RLS POLICIES (CUSTOMER A VS B ISOLATION + STAFF RBAC + COST MASKING)
-- -----------------------------------------------------------------------------

-- Profiles
CREATE POLICY profiles_select_self_or_staff ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT private.is_active_staff()));

CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- Organizations & Members & Authorized Pickup Reps
CREATE POLICY orgs_select_member_or_staff ON public.organizations
  FOR SELECT TO authenticated
  USING ((SELECT private.is_org_member(id)) OR (SELECT private.has_permission('crm:dealer:read')));

CREATE POLICY orgs_insert_owner ON public.organizations
  FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = (SELECT auth.uid()));

CREATE POLICY orgs_update_owner_or_crm ON public.organizations
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_org_owner(id)) OR (SELECT private.has_permission('crm:dealer:write')))
  WITH CHECK ((SELECT private.is_org_owner(id)) OR (SELECT private.has_permission('crm:dealer:write')));

CREATE POLICY org_members_select ON public.organization_members
  FOR SELECT TO authenticated
  USING ((SELECT private.is_org_member(organization_id)) OR (SELECT private.has_permission('crm:dealer:read')));

CREATE POLICY org_members_manage_owner ON public.organization_members
  FOR ALL TO authenticated
  USING ((SELECT private.is_org_owner(organization_id)) OR (SELECT private.has_permission('crm:dealer:write')))
  WITH CHECK ((SELECT private.is_org_owner(organization_id)) OR (SELECT private.has_permission('crm:dealer:write')));

CREATE POLICY pickup_reps_select ON public.authorized_pickup_reps
  FOR SELECT TO authenticated
  USING ((SELECT private.is_org_member(organization_id)) OR (SELECT private.has_permission('wms:order:pick_pack')) OR (SELECT private.has_permission('crm:dealer:read')));

CREATE POLICY pickup_reps_manage_owner ON public.authorized_pickup_reps
  FOR ALL TO authenticated
  USING ((SELECT private.is_org_owner(organization_id)) OR (SELECT private.has_permission('crm:dealer:write')))
  WITH CHECK ((SELECT private.is_org_owner(organization_id)) OR (SELECT private.has_permission('crm:dealer:write')));

CREATE POLICY kyb_select ON public.kyb_submissions
  FOR SELECT TO authenticated
  USING ((SELECT private.is_org_member(organization_id)) OR (SELECT private.has_permission('crm:kyb:review')));

CREATE POLICY kyb_insert_member ON public.kyb_submissions
  FOR INSERT TO authenticated
  WITH CHECK (submitted_by = (SELECT auth.uid()) AND (SELECT private.is_org_member(organization_id)));

CREATE POLICY kyb_update_staff ON public.kyb_submissions
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('crm:kyb:review')))
  WITH CHECK ((SELECT private.has_permission('crm:kyb:review')));

-- RBAC & Governance tables
CREATE POLICY staff_select_self_or_admin ON public.staff
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.has_permission('security:rbac:read')));

CREATE POLICY staff_manage_owner ON public.staff
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('security:rbac:manage')))
  WITH CHECK ((SELECT private.has_permission('security:rbac:manage')));

CREATE POLICY roles_select_staff ON public.roles
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY permissions_select_staff ON public.permissions
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY role_permissions_select_staff ON public.role_permissions
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY staff_roles_select_self_or_admin ON public.staff_roles
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.user_id = (SELECT auth.uid()))
    OR (SELECT private.has_permission('security:rbac:read'))
  );

CREATE POLICY staff_roles_manage_owner ON public.staff_roles
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('security:rbac:manage')))
  WITH CHECK ((SELECT private.has_permission('security:rbac:manage')));

CREATE POLICY staff_warehouse_scopes_select ON public.staff_warehouse_scopes
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY staff_warehouse_scopes_manage ON public.staff_warehouse_scopes
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('security:rbac:manage')))
  WITH CHECK ((SELECT private.has_permission('security:rbac:manage')));

CREATE POLICY governance_select_staff ON public.governance_settings
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY governance_update_owner ON public.governance_settings
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_role('owner')));

CREATE POLICY approval_requests_select_staff ON public.approval_requests
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY approval_requests_insert_staff ON public.approval_requests
  FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND (SELECT private.is_active_staff()));

CREATE POLICY approval_requests_update_approver ON public.approval_requests
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('security:approvals:decide')))
  WITH CHECK ((SELECT private.has_permission('security:approvals:decide')));

CREATE POLICY audit_log_select_authorized ON public.audit_log
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('security:audit:read')));

CREATE POLICY audit_log_insert_staff ON public.audit_log
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_active_staff()));

-- Public Storefront Catalog & Shipping Rates (read-only for anon/authenticated)
CREATE POLICY products_select_public ON public.products
  FOR SELECT TO anon, authenticated
  USING (is_published = true OR (SELECT private.has_permission('catalog:product:read')));

CREATE POLICY products_manage_catalog ON public.products
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:product:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:product:write')));

CREATE POLICY variants_select_public ON public.product_variants
  FOR SELECT TO anon, authenticated
  USING (
    (is_active = true AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true))
    OR (SELECT private.has_permission('catalog:product:read'))
  );

CREATE POLICY variants_manage_catalog ON public.product_variants
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:product:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:product:write')));

CREATE POLICY media_select_public ON public.product_media
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
    OR (SELECT private.has_permission('catalog:product:read'))
  );

CREATE POLICY media_manage_catalog ON public.product_media
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:product:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:product:write')));

CREATE POLICY pricing_tiers_select_public ON public.pricing_tiers
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
    OR (SELECT private.has_permission('catalog:product:read'))
  );

CREATE POLICY pricing_tiers_manage_catalog ON public.pricing_tiers
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:pricing:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:pricing:write')));

CREATE POLICY shipping_rates_select_public ON public.shipping_rates
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR (SELECT private.is_active_staff()));

CREATE POLICY shipping_rates_manage ON public.shipping_rates
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:pricing:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:pricing:write')));

CREATE POLICY fx_settings_select_staff ON public.fx_settings
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('catalog:fx:read')));

CREATE POLICY fx_settings_update_owner ON public.fx_settings
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('catalog:fx:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:fx:write')));

-- Warehouses, Bins, Seals, Serialized Units (Operational, Cost-Masked)
CREATE POLICY warehouses_select_staff ON public.warehouses
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY warehouses_manage_owner ON public.warehouses
  FOR ALL TO authenticated
  USING ((SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_role('owner')));

CREATE POLICY bins_select_staff ON public.warehouse_bins
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY bins_manage_wms ON public.warehouse_bins
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:bin:manage')))
  WITH CHECK ((SELECT private.has_permission('wms:bin:manage')));

CREATE POLICY seal_rolls_select_staff ON public.seal_rolls
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY seal_rolls_manage_owner ON public.seal_rolls
  FOR ALL TO authenticated
  USING ((SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_role('owner')));

CREATE POLICY serialized_units_select_staff_or_buyer ON public.serialized_units
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('wms:inventory:read'))
    OR EXISTS (
      SELECT 1
      FROM public.shipment_items si
      JOIN public.shipments sh ON sh.id = si.shipment_id
      JOIN public.orders o ON o.id = sh.order_id
      WHERE si.unit_id = serialized_units.id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
    )
  );

CREATE POLICY serialized_units_manage_wms ON public.serialized_units
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:write')))
  WITH CHECK ((SELECT private.has_permission('wms:inventory:write')));

-- STRICT DATABASE-LEVEL COST & SUPPLIER MASKING (Warehouse, QA, Sales NEVER see these)
CREATE POLICY unit_costs_select_finance_proc ON public.serialized_unit_costs
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY unit_costs_manage_finance_proc ON public.serialized_unit_costs
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')) OR (SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')) OR (SELECT private.has_permission('procurement:po:write')));

CREATE POLICY suppliers_select_proc_fin ON public.suppliers
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:supplier:read')) OR (SELECT private.has_permission('finance:cogs_pnl:read')));

CREATE POLICY suppliers_manage_proc ON public.suppliers
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:supplier:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:supplier:write')));

-- Supplier Vault Contacts: strictly Owner + Procurement Manager only
CREATE POLICY supplier_vault_select ON public.supplier_vault_contacts
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:vault:read')));

CREATE POLICY supplier_vault_manage ON public.supplier_vault_contacts
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:vault:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:vault:write')));

CREATE POLICY po_select ON public.purchase_orders
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:po:read')) OR (SELECT private.has_permission('finance:ap:read')));

CREATE POLICY po_manage ON public.purchase_orders
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:po:write')));

CREATE POLICY po_items_select ON public.po_items
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:po:read')) OR (SELECT private.has_permission('finance:ap:read')));

CREATE POLICY po_items_manage ON public.po_items
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:po:write')));

CREATE POLICY inbound_shipments_select ON public.inbound_shipments
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:po:read')) OR (SELECT private.has_permission('wms:grn:write')));

CREATE POLICY inbound_shipments_manage ON public.inbound_shipments
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:po:write')));

CREATE POLICY grns_select ON public.grns
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY grns_manage ON public.grns
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:grn:write')) OR (SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('wms:grn:write')) OR (SELECT private.has_permission('procurement:po:write')));

CREATE POLICY grn_discrepancies_select ON public.grn_discrepancies
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY grn_discrepancies_manage ON public.grn_discrepancies
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:grn:write')) OR (SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('wms:grn:write')) OR (SELECT private.has_permission('procurement:po:write')));

CREATE POLICY landed_cost_lines_select ON public.landed_cost_lines
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY landed_cost_lines_manage ON public.landed_cost_lines
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')) OR (SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')) OR (SELECT private.has_permission('procurement:po:write')));

CREATE POLICY landed_cost_adj_select ON public.landed_cost_adjustments
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')));

CREATE POLICY landed_cost_adj_manage ON public.landed_cost_adjustments
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')));

CREATE POLICY cogs_variance_select ON public.cogs_variance_entries
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')));

CREATE POLICY cogs_variance_insert ON public.cogs_variance_entries
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')));

CREATE POLICY supplier_payments_select ON public.supplier_payments
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:ap:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY supplier_payments_manage ON public.supplier_payments
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:ap:write')))
  WITH CHECK ((SELECT private.has_permission('finance:ap:write')));

CREATE POLICY supplier_credit_memos_select ON public.supplier_credit_memos
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:ap:read')) OR (SELECT private.has_permission('procurement:po:read')));

CREATE POLICY supplier_credit_memos_manage ON public.supplier_credit_memos
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:po:write')) OR (SELECT private.has_permission('finance:ap:write')))
  WITH CHECK ((SELECT private.has_permission('procurement:po:write')) OR (SELECT private.has_permission('finance:ap:write')));

CREATE POLICY supplier_rmas_select ON public.supplier_rmas
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('procurement:po:read')) OR (SELECT private.has_permission('qa:rma:review')));

CREATE POLICY supplier_rmas_manage ON public.supplier_rmas
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('procurement:po:write')) OR (SELECT private.has_permission('qa:rma:review')))
  WITH CHECK ((SELECT private.has_permission('procurement:po:write')) OR (SELECT private.has_permission('qa:rma:review')));

-- Operational WMS & Repair tables
CREATE POLICY seal_history_select ON public.unit_seal_history
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY seal_history_insert ON public.unit_seal_history
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('wms:inventory:write')) OR (SELECT private.has_permission('qa:repair:write')));

CREATE POLICY inv_movements_select ON public.inventory_movements
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY inv_movements_insert ON public.inventory_movements
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('wms:inventory:write')) OR (SELECT private.has_permission('qa:repair:write')));

CREATE POLICY stock_transfers_select ON public.stock_transfers
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY stock_transfers_manage ON public.stock_transfers
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:write')))
  WITH CHECK ((SELECT private.has_permission('wms:inventory:write')));

CREATE POLICY cycle_counts_select ON public.cycle_counts
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY cycle_counts_manage ON public.cycle_counts
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:cycle_count:execute')) OR (SELECT private.has_permission('wms:writeoff:approve')))
  WITH CHECK ((SELECT private.has_permission('wms:cycle_count:execute')) OR (SELECT private.has_permission('wms:writeoff:approve')));

CREATE POLICY cycle_count_items_select ON public.cycle_count_items
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY cycle_count_items_insert ON public.cycle_count_items
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('wms:cycle_count:execute')));

CREATE POLICY writeoffs_select ON public.inventory_writeoffs
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('wms:inventory:read')) OR (SELECT private.has_permission('finance:cogs_pnl:read')));

CREATE POLICY writeoffs_manage ON public.inventory_writeoffs
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:writeoff:approve')) OR (SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_permission('wms:writeoff:approve')) OR (SELECT private.has_role('owner')));

CREATE POLICY spare_parts_select ON public.spare_parts_inventory
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('qa:repair:read')) OR (SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY spare_parts_manage ON public.spare_parts_inventory
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('qa:repair:write')) OR (SELECT private.has_permission('wms:inventory:write')))
  WITH CHECK ((SELECT private.has_permission('qa:repair:write')) OR (SELECT private.has_permission('wms:inventory:write')));

CREATE POLICY repair_wo_select ON public.repair_work_orders
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('qa:repair:read')) OR (SELECT private.has_permission('wms:inventory:read')));

CREATE POLICY repair_wo_manage ON public.repair_work_orders
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('qa:repair:write')))
  WITH CHECK ((SELECT private.has_permission('qa:repair:write')));

CREATE POLICY disassembly_wo_select ON public.disassembly_work_orders
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('qa:repair:read')) OR (SELECT private.has_permission('finance:cogs_pnl:read')));

CREATE POLICY disassembly_wo_manage ON public.disassembly_work_orders
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('qa:repair:write')))
  WITH CHECK ((SELECT private.has_permission('qa:repair:write')));

-- CRM, Quotes, Orders & Shipments (Strict Buyer Isolation)
CREATE POLICY sales_reps_select ON public.sales_reps
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

CREATE POLICY sales_reps_manage ON public.sales_reps
  FOR ALL TO authenticated
  USING ((SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_role('owner')));

CREATE POLICY commissions_select ON public.commission_entries
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')) OR (SELECT private.has_permission('crm:dealer:read')));

CREATE POLICY commissions_manage ON public.commission_entries
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')));

CREATE POLICY demand_requests_select ON public.stock_demand_requests
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('crm:dealer:read'))
    OR (SELECT private.has_permission('procurement:po:read'))
  );

CREATE POLICY demand_requests_insert_buyer ON public.stock_demand_requests
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY demand_requests_update_staff ON public.stock_demand_requests
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('procurement:po:write')))
  WITH CHECK ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('procurement:po:write')));

CREATE POLICY quotes_select ON public.quotes
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('crm:quote:read'))
  );

CREATE POLICY quotes_manage_staff ON public.quotes
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('crm:quote:write')))
  WITH CHECK ((SELECT private.has_permission('crm:quote:write')));

CREATE POLICY pfi_select ON public.proforma_invoices
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('crm:dealer:read'))
  );

CREATE POLICY pfi_insert_buyer ON public.proforma_invoices
  FOR INSERT TO authenticated
  WITH CHECK (buyer_user_id = (SELECT auth.uid()));

CREATE POLICY orders_select ON public.orders
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('orders:order:read'))
  );

CREATE POLICY orders_update_staff ON public.orders
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('orders:order:write')) OR (SELECT private.has_permission('finance:payment:confirm')))
  WITH CHECK ((SELECT private.has_permission('orders:order:write')) OR (SELECT private.has_permission('finance:payment:confirm')));

CREATE POLICY order_items_select ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('orders:order:read')))
    )
  );

CREATE POLICY shipments_select ON public.shipments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('wms:order:pick_pack'))
             OR (SELECT private.has_permission('orders:order:read')))
    )
  );

CREATE POLICY shipments_manage_wms ON public.shipments
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('wms:order:pick_pack')))
  WITH CHECK ((SELECT private.has_permission('wms:order:pick_pack')));

CREATE POLICY shipment_items_select ON public.shipment_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shipments sh
      JOIN public.orders o ON o.id = sh.order_id
      WHERE sh.id = shipment_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('wms:order:pick_pack'))
             OR (SELECT private.has_permission('orders:order:read')))
    )
  );

CREATE POLICY packing_evidence_select ON public.packing_evidence
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shipments sh
      JOIN public.orders o ON o.id = sh.order_id
      WHERE sh.id = shipment_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('wms:order:pick_pack'))
             OR (SELECT private.has_permission('orders:order:read')))
    )
  );

CREATE POLICY packing_evidence_insert_wms ON public.packing_evidence
  FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = (SELECT auth.uid()) AND (SELECT private.has_permission('wms:order:pick_pack')));

-- Protected Corporate Bank Accounts (NEVER publicly scrapable!)
CREATE POLICY payment_accounts_select_protected ON public.payment_accounts
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_role('owner'))
    OR (SELECT private.has_permission('finance:payment:confirm'))
    OR (is_active = true AND is_live_enabled = true AND (SELECT private.user_has_unpaid_order()))
  );

CREATE POLICY payment_accounts_manage_owner ON public.payment_accounts
  FOR ALL TO authenticated
  USING ((SELECT private.has_role('owner')))
  WITH CHECK ((SELECT private.has_role('owner')));

CREATE POLICY payment_submissions_select ON public.payment_submissions
  FOR SELECT TO authenticated
  USING (
    submitted_by = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
    )
    OR (SELECT private.has_permission('finance:payment:confirm'))
  );

CREATE POLICY payment_submissions_insert_buyer ON public.payment_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
        AND o.status IN ('awaiting_payment', 'partially_paid', 'payment_review')
    )
  );

CREATE POLICY payment_submissions_update_finance ON public.payment_submissions
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('finance:payment:confirm')))
  WITH CHECK ((SELECT private.has_permission('finance:payment:confirm')));

CREATE POLICY payment_events_select_finance ON public.payment_events
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:payment:confirm')) OR (SELECT private.has_permission('finance:cogs_pnl:read')));

-- NRS Invoices, Credit Notes, Receipts, Store Credit Notes, Sample Vouchers
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('finance:invoice:read')))
    )
  );

CREATE POLICY invoices_insert_finance ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('finance:payment:confirm')));

CREATE POLICY credit_notes_select ON public.fiscal_credit_notes
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('finance:invoice:read')))
    )
  );

CREATE POLICY credit_notes_insert_finance ON public.fiscal_credit_notes
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('finance:credit_note:issue')));

CREATE POLICY receipts_select ON public.receipts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id)))
             OR (SELECT private.has_permission('finance:invoice:read')))
    )
  );

CREATE POLICY receipts_insert_finance ON public.receipts
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_permission('finance:payment:confirm')));

CREATE POLICY store_credit_select ON public.store_credit_notes
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('finance:credit_note:issue'))
  );

CREATE POLICY store_credit_manage_finance ON public.store_credit_notes
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('finance:credit_note:issue')))
  WITH CHECK ((SELECT private.has_permission('finance:credit_note:issue')));

CREATE POLICY sample_vouchers_select ON public.sample_vouchers
  FOR SELECT TO authenticated
  USING (buyer_user_id = (SELECT auth.uid()) OR (SELECT private.has_permission('crm:dealer:read')));

CREATE POLICY warranty_claims_select ON public.warranty_claims
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('qa:rma:review'))
  );

CREATE POLICY warranty_claims_insert_buyer ON public.warranty_claims
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
    )
  );

CREATE POLICY warranty_claims_update_qa ON public.warranty_claims
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('qa:rma:review')))
  WITH CHECK ((SELECT private.has_permission('qa:rma:review')));

CREATE POLICY notifications_select_self ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY notifications_update_self ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY notification_logs_select_staff ON public.notification_logs
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('security:audit:read')));

-- -----------------------------------------------------------------------------
-- 7. SECURITY-INVOKER ANALYTICS VIEW (Respects RLS automatically)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_unit_profitability
WITH (security_invoker = true) AS
SELECT
  su.id AS unit_id,
  su.variant_id,
  su.grn_id,
  su.status,
  su.imei_1,
  su.serial_no,
  su.dispatched_at,
  suc.supplier_id,
  suc.po_id,
  suc.fob_usd_cents,
  suc.estimated_landed_cost_kobo,
  suc.landed_cost_kobo,
  suc.repair_cost_kobo,
  suc.warranty_replacement_cost_kobo,
  COALESCE((
    SELECT SUM(cve.variance_kobo)
    FROM public.cogs_variance_entries cve
    WHERE cve.unit_id = su.id
  ), 0)::BIGINT AS cogs_variance_kobo
FROM public.serialized_units su
JOIN public.serialized_unit_costs suc ON suc.unit_id = su.id;

-- -----------------------------------------------------------------------------
-- 8. ATOMIC BUSINESS RPC FUNCTIONS
-- -----------------------------------------------------------------------------

-- 8A. Atomic Wholesale Order Checkout with Mid-Checkout Price-Change Guard & 60-Min Soft Stock Hold
CREATE OR REPLACE FUNCTION public.create_wholesale_order(
  p_idempotency_key TEXT,
  p_organization_id UUID,
  p_items JSONB,
  p_expected_total_kobo BIGINT,
  p_delivery_risk_mode TEXT,
  p_delivery_address TEXT,
  p_shipping_fee_kobo BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_profile public.profiles%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_open_unpaid_count INT;
  v_total_units INT := 0;
  v_subtotal_kobo BIGINT := 0;
  v_vat_mode TEXT;
  v_vat_kobo BIGINT := 0;
  v_grand_total_kobo BIGINT := 0;
  v_item RECORD;
  v_variant public.product_variants%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_held_qty INT;
  v_effective_available INT;
  v_order_id UUID;
  v_order_number TEXT;
  v_hold_priority BOOLEAN := true;
  v_hold_expires TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign-in required';
  END IF;

  IF p_idempotency_key IS NULL OR LENGTH(TRIM(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  -- Idempotent replay check
  SELECT * INTO v_existing_order FROM public.orders WHERE idempotency_key = p_idempotency_key AND buyer_user_id = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'created',
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'total_kobo', v_existing_order.total_kobo,
      'hold_expires_at', v_existing_order.hold_expires_at
    );
  END IF;

  IF p_organization_id IS NOT NULL AND NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_ORGANIZATION';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  -- Anti-hoarding open unpaid order cap
  SELECT COUNT(*)::INT INTO v_open_unpaid_count
  FROM public.orders
  WHERE buyer_user_id = v_uid
    AND status IN ('awaiting_payment', 'partially_paid');

  IF v_open_unpaid_count >= v_profile.max_open_unpaid_orders THEN
    RAISE EXCEPTION 'OPEN_ORDER_CAP_REACHED: Complete or cancel an existing unpaid order before creating another';
  END IF;

  -- Check abuse cooldown (3 expired holds in 7 days suspends soft-hold priority)
  IF v_profile.hold_priority_suspended_until IS NOT NULL AND v_profile.hold_priority_suspended_until > now() THEN
    v_hold_priority := false;
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  -- Lock variants in deterministic UUID order to prevent deadlocks & verify live stock
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value ->> 'variant_id')
  LOOP
    SELECT * INTO v_variant
    FROM public.product_variants
    WHERE id = (v_item.value ->> 'variant_id')::UUID AND is_active = true
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'VARIANT_UNAVAILABLE: %', (v_item.value ->> 'variant_id');
    END IF;

    SELECT * INTO v_product FROM public.products WHERE id = v_variant.product_id AND is_published = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_UNPUBLISHED';
    END IF;

    -- Compute live available minus unexpired active holds
    SELECT COALESCE(SUM(oi.qty), 0)::INT INTO v_held_qty
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.variant_id = v_variant.id
      AND o.status IN ('awaiting_payment', 'partially_paid')
      AND o.hold_priority_granted = true
      AND o.hold_expires_at > now();

    v_effective_available := GREATEST(0, v_variant.available_qty - v_held_qty);

    IF (v_item.value ->> 'qty')::INT <= 0 OR (v_item.value ->> 'qty')::INT > v_effective_available THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: % has only % units available', v_variant.sku, v_effective_available;
    END IF;

    v_total_units := v_total_units + (v_item.value ->> 'qty')::INT;
    v_subtotal_kobo := v_subtotal_kobo + (v_variant.unit_price_kobo * (v_item.value ->> 'qty')::INT);
  END LOOP;

  IF v_hold_priority AND v_total_units > v_profile.max_hold_units THEN
    RAISE EXCEPTION 'HOLD_UNIT_CAP_EXCEEDED: Current account cap is % units per unpaid hold', v_profile.max_hold_units;
  END IF;

  SELECT vat_mode INTO v_vat_mode FROM public.governance_settings WHERE id = 1;
  IF COALESCE(v_vat_mode, 'standard_7_5') = 'standard_7_5' THEN
    v_vat_kobo := ROUND((v_subtotal_kobo::NUMERIC * 75) / 1000)::BIGINT;
  ELSE
    v_vat_kobo := 0;
  END IF;

  v_grand_total_kobo := v_subtotal_kobo + v_vat_kobo + GREATEST(0, COALESCE(p_shipping_fee_kobo, 0));

  -- Mid-Checkout Price-Change Guard (protects buyer against concurrent FX updates)
  IF p_expected_total_kobo IS DISTINCT FROM v_grand_total_kobo THEN
    RETURN jsonb_build_object(
      'status', 'PRICE_CHANGED',
      'expected_total_kobo', p_expected_total_kobo,
      'current_total_kobo', v_grand_total_kobo,
      'subtotal_kobo', v_subtotal_kobo,
      'vat_kobo', v_vat_kobo
    );
  END IF;

  v_hold_expires := CASE WHEN v_hold_priority THEN now() + INTERVAL '60 minutes' ELSE NULL END;

  INSERT INTO public.orders (
    idempotency_key,
    buyer_user_id,
    organization_id,
    subtotal_kobo,
    shipping_fee_kobo,
    vat_kobo,
    total_kobo,
    delivery_risk_mode,
    unboxing_video_policy_accepted_at,
    delivery_address,
    hold_expires_at,
    hold_priority_granted
  )
  VALUES (
    p_idempotency_key,
    v_uid,
    p_organization_id,
    v_subtotal_kobo,
    GREATEST(0, COALESCE(p_shipping_fee_kobo, 0)),
    v_vat_kobo,
    v_grand_total_kobo,
    p_delivery_risk_mode,
    now(),
    p_delivery_address,
    v_hold_expires,
    v_hold_priority
  )
  RETURNING id, order_number INTO v_order_id, v_order_number;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    SELECT *
    INTO v_variant
    FROM public.product_variants pv
    WHERE pv.id = (v_item.value ->> 'variant_id')::UUID;

    INSERT INTO public.order_items (
      order_id, variant_id, sku_snapshot, title_snapshot, spec_snapshot,
      qty, unit_price_kobo, line_total_kobo
    )
    VALUES (
      v_order_id,
      v_variant.id,
      v_variant.sku,
      (SELECT title FROM public.products WHERE id = v_variant.product_id),
      v_variant.storage_label || ' / ' || v_variant.color_label || ' / ' || v_variant.sim_spec || ' / ' || v_variant.grade,
      (v_item.value ->> 'qty')::INT,
      v_variant.unit_price_kobo,
      v_variant.unit_price_kobo * (v_item.value ->> 'qty')::INT
    );
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'created',
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_kobo', v_grand_total_kobo,
    'hold_expires_at', v_hold_expires
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_wholesale_order(TEXT, UUID, JSONB, BIGINT, TEXT, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_wholesale_order(TEXT, UUID, JSONB, BIGINT, TEXT, TEXT, BIGINT) TO authenticated;

-- 8B. Atomic IMEI Picking Guard (FOR UPDATE SKIP LOCKED + Strict Variant-Match Validation)
CREATE OR REPLACE FUNCTION public.pick_serialized_unit(
  p_shipment_id UUID,
  p_order_item_id UUID,
  p_scanned_identifier TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_order_item public.order_items%ROWTYPE;
  v_unit public.serialized_units%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT private.has_permission('wms:order:pick_pack') THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:order:pick_pack permission required';
  END IF;

  SELECT * INTO v_order_item FROM public.order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_ITEM_NOT_FOUND';
  END IF;

  IF v_order_item.picked_qty >= v_order_item.qty THEN
    RAISE EXCEPTION 'ORDER_ITEM_ALREADY_PICKED';
  END IF;

  SELECT * INTO v_unit
  FROM public.serialized_units
  WHERE (imei_1 = TRIM(p_scanned_identifier) OR serial_no = TRIM(p_scanned_identifier))
    AND status = 'available'
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNIT_NOT_AVAILABLE: Identifier not found in available stock or locked by another picker';
  END IF;

  -- Strict variant-match validation (prevents shipping 256GB or US eSIM on a 128GB UK Physical SIM line)
  IF v_unit.variant_id <> v_order_item.variant_id THEN
    RAISE EXCEPTION 'VARIANT_MISMATCH: Scanned unit does not match order line SKU (%)', v_order_item.sku_snapshot;
  END IF;

  UPDATE public.serialized_units
  SET status = 'allocated', updated_at = now()
  WHERE id = v_unit.id;

  INSERT INTO public.shipment_items (shipment_id, order_item_id, unit_id, qty, picked_by)
  VALUES (p_shipment_id, p_order_item_id, v_unit.id, 1, v_uid);

  UPDATE public.order_items
  SET picked_qty = picked_qty + 1
  WHERE id = p_order_item_id;

  RETURN jsonb_build_object(
    'status', 'picked',
    'unit_id', v_unit.id,
    'imei_1', v_unit.imei_1,
    'serial_no', v_unit.serial_no,
    'seal_id', v_unit.seal_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pick_serialized_unit(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pick_serialized_unit(UUID, UUID, TEXT) TO authenticated;

-- 8C. 1-Click GRN Lot Quarantine (Moves unsold lot units off storefront & lists affected dealers)
CREATE OR REPLACE FUNCTION public.quarantine_grn_lot(
  p_grn_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_quarantined_count INT := 0;
  v_sold_count INT := 0;
BEGIN
  IF v_uid IS NULL OR NOT (private.has_permission('wms:inventory:write') OR private.has_permission('qa:rma:review')) THEN
    RAISE EXCEPTION 'FORBIDDEN: Lot quarantine permission required';
  END IF;

  UPDATE public.serialized_units
  SET status = 'quarantine', updated_at = now()
  WHERE grn_id = p_grn_id
    AND status IN ('available', 'intake_qa');
  GET DIAGNOSTICS v_quarantined_count = ROW_COUNT;

  SELECT COUNT(*)::INT INTO v_sold_count
  FROM public.serialized_units
  WHERE grn_id = p_grn_id
    AND status IN ('allocated', 'dispatched');

  UPDATE public.grns SET status = 'quarantined', updated_at = now() WHERE id = p_grn_id;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, batch_count, reason, delta_json)
  VALUES (
    v_uid,
    'lot_quarantined',
    'grns',
    p_grn_id::text,
    v_quarantined_count,
    p_reason,
    jsonb_build_object('quarantined_unsold_units', v_quarantined_count, 'already_dispatched_units', v_sold_count)
  );

  RETURN jsonb_build_object(
    'grn_id', p_grn_id,
    'quarantined_unsold_units', v_quarantined_count,
    'already_dispatched_units', v_sold_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.quarantine_grn_lot(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quarantine_grn_lot(UUID, TEXT) TO authenticated;

-- 8D. Scheduled Cleanup: Release Expired 60-Min Soft Holds & Apply 3-Strike Abuse Cooldown (service_role only)
CREATE OR REPLACE FUNCTION public.release_expired_stock_holds()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expired_count INT := 0;
BEGIN
  WITH expired AS (
    UPDATE public.orders
    SET status = 'expired', updated_at = now()
    WHERE status = 'awaiting_payment'
      AND hold_expires_at IS NOT NULL
      AND hold_expires_at <= now()
    RETURNING buyer_user_id
  ),
  repeat_offenders AS (
    SELECT o.buyer_user_id
    FROM public.orders o
    WHERE o.buyer_user_id IN (SELECT buyer_user_id FROM expired)
      AND o.status = 'expired'
      AND o.updated_at >= now() - INTERVAL '7 days'
    GROUP BY o.buyer_user_id
    HAVING COUNT(*) >= 3
  )
  UPDATE public.profiles p
  SET hold_priority_suspended_until = now() + INTERVAL '7 days', updated_at = now()
  WHERE p.id IN (SELECT buyer_user_id FROM repeat_offenders);

  GET DIAGNOSTICS v_expired_count = ROW_COUNT;

  RETURN jsonb_build_object('processed_at', now(), 'suspended_profiles_updated', v_expired_count);
END;
$$;

REVOKE ALL ON FUNCTION public.release_expired_stock_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_stock_holds() TO service_role;

-- 8E. Zero-PII Public Device Authenticity Verification (service_role only, invoked via Turnstile Edge Function)
CREATE OR REPLACE FUNCTION public.verify_public_device(p_identifier TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean TEXT := UPPER(TRIM(COALESCE(p_identifier, '')));
  v_row RECORD;
BEGIN
  IF LENGTH(v_clean) < 8 THEN
    RETURN jsonb_build_object('verified', false);
  END IF;

  SELECT
    p.title AS model,
    pv.storage_label,
    pv.color_label,
    pv.grade,
    pv.sim_spec,
    pv.network_lock,
    pv.is_warranty_eligible,
    su.status,
    su.seal_id IS NOT NULL AS seal_applied,
    su.dispatched_at,
    su.warranty_expires_at
  INTO v_row
  FROM public.serialized_units su
  JOIN public.product_variants pv ON pv.id = su.variant_id
  JOIN public.products p ON p.id = pv.product_id
  WHERE (su.imei_1 = v_clean OR UPPER(COALESCE(su.serial_no, '')) = v_clean)
    AND su.status IN ('dispatched', 'rma_open', 'rma_received', 'warranty_swapped')
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('verified', false);
  END IF;

  RETURN jsonb_build_object(
    'verified', true,
    'model', v_row.model,
    'storage', v_row.storage_label,
    'color', v_row.color_label,
    'grade', v_row.grade,
    'sim_spec', v_row.sim_spec,
    'network_lock', v_row.network_lock,
    'seal_status', CASE WHEN v_row.seal_applied THEN 'Tamper-Evident Seal Logged' ELSE 'Not Sealed' END,
    'warranty_status', CASE
      WHEN NOT v_row.is_warranty_eligible THEN 'As-Is / No Warranty'
      WHEN v_row.warranty_expires_at IS NULL THEN 'Pending Activation'
      WHEN v_row.warranty_expires_at > now() THEN 'Active Until ' || to_char(v_row.warranty_expires_at, 'YYYY-MM-DD')
      ELSE 'Expired'
    END,
    'dispatched_month_year', CASE WHEN v_row.dispatched_at IS NOT NULL THEN to_char(v_row.dispatched_at, 'Mon YYYY') ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_public_device(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_public_device(TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 9. EXPLICIT LEAST-PRIVILEGE DATA API GRANTS (RLS enforces row ownership/RBAC)
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Anonymous storefront reads only
GRANT SELECT ON public.products, public.product_variants, public.product_media, public.pricing_tiers, public.shipping_rates TO anon;

-- Authenticated baseline reads & writes governed by RLS policies above
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE UPDATE, DELETE ON public.audit_log, public.invoices, public.fiscal_credit_notes FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.payment_events FROM anon, authenticated;
GRANT SELECT ON public.v_unit_profitability TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
