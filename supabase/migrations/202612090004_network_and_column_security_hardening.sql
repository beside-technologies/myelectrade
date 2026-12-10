-- =============================================================================
-- MyElectrade Migration 0004: DevTools Network-Tab & Column-Level Security Hardening
-- Closes every browser Network-tab & direct PostgREST REST API attack vector:
--   1. Moves min_floor_kobo, base_usd_cents, pricing_mode, besidebanq_discount_kobo
--      out of public.product_variants into RLS-locked product_variant_internal_pricing
--   2. Moves pickup_pin_hash out of public.shipments into shipment_pickup_secrets
--   3. Blocks buyers from self-modifying hold caps, cooldowns, or kyb_status via PATCH
--   4. Pins buyer INSERT statuses on payment_submissions, kyb_submissions,
--      warranty_claims, and stock_demand_requests so callers cannot forge 'confirmed'/'approved'
--   5. Adds atomic RPCs for Finance tranche confirmation + NRS Invoice issuance,
--      Hub Pickup PIN verification, and guarded Master FX commit
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ISOLATE INTERNAL PRICING FLOORS & USD BASE COSTS FROM PUBLIC NETWORK JSON
-- -----------------------------------------------------------------------------
CREATE TABLE public.product_variant_internal_pricing (
  variant_id UUID PRIMARY KEY REFERENCES public.product_variants(id) ON DELETE CASCADE,
  pricing_mode TEXT NOT NULL DEFAULT 'fixed_ngn' CHECK (pricing_mode IN ('fixed_ngn', 'fx_usd')),
  base_usd_cents BIGINT CHECK (base_usd_cents IS NULL OR base_usd_cents >= 0),
  min_floor_kobo BIGINT NOT NULL DEFAULT 0 CHECK (min_floor_kobo >= 0),
  besidebanq_discount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (besidebanq_discount_kobo >= 0),
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.product_variant_internal_pricing (
  variant_id, pricing_mode, base_usd_cents, min_floor_kobo, besidebanq_discount_kobo
)
SELECT id, pricing_mode, base_usd_cents, min_floor_kobo, besidebanq_discount_kobo
FROM public.product_variants
ON CONFLICT (variant_id) DO NOTHING;

ALTER TABLE public.product_variants
  DROP COLUMN IF EXISTS pricing_mode,
  DROP COLUMN IF EXISTS base_usd_cents,
  DROP COLUMN IF EXISTS min_floor_kobo,
  DROP COLUMN IF EXISTS besidebanq_discount_kobo;

ALTER TABLE public.product_variant_internal_pricing ENABLE ROW LEVEL SECURITY;

CREATE POLICY internal_pricing_select_staff ON public.product_variant_internal_pricing
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('catalog:pricing:write'))
    OR (SELECT private.has_permission('catalog:fx:read'))
    OR (SELECT private.has_permission('finance:cogs_pnl:read'))
  );

CREATE POLICY internal_pricing_manage_staff ON public.product_variant_internal_pricing
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('catalog:pricing:write')) OR (SELECT private.has_permission('catalog:fx:write')))
  WITH CHECK ((SELECT private.has_permission('catalog:pricing:write')) OR (SELECT private.has_permission('catalog:fx:write')));

REVOKE ALL ON public.product_variant_internal_pricing FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_variant_internal_pricing TO authenticated;
GRANT ALL ON public.product_variant_internal_pricing TO service_role;

-- -----------------------------------------------------------------------------
-- 2. ISOLATE HUB PICKUP PIN HASHES FROM SHIPMENTS NETWORK PAYLOADS
-- -----------------------------------------------------------------------------
CREATE TABLE public.shipment_pickup_secrets (
  shipment_id UUID PRIMARY KEY REFERENCES public.shipments(id) ON DELETE CASCADE,
  pickup_pin_hash TEXT NOT NULL,
  pickup_pin_display_for_buyer TEXT,
  generated_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

ALTER TABLE public.shipments DROP COLUMN IF EXISTS pickup_pin_hash;
ALTER TABLE public.shipment_pickup_secrets ENABLE ROW LEVEL SECURITY;

-- Only the ordering buyer/org owner can read the active plaintext PIN before verification;
-- warehouse staff verify via RPC without ever receiving the PIN or hash in DevTools Network!
CREATE POLICY pickup_secrets_select_buyer_only ON public.shipment_pickup_secrets
  FOR SELECT TO authenticated
  USING (
    verified_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.shipments sh
      JOIN public.orders o ON o.id = sh.order_id
      WHERE sh.id = shipment_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_owner(o.organization_id))))
    )
  );

REVOKE ALL ON public.shipment_pickup_secrets FROM anon;
GRANT SELECT ON public.shipment_pickup_secrets TO authenticated;
GRANT ALL ON public.shipment_pickup_secrets TO service_role;

-- -----------------------------------------------------------------------------
-- 3. ANTI-TAMPER TRIGGERS BLOCKING DIRECT DEVTOOLS PATCH ESCALATION
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.protect_profile_governance_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.has_permission('crm:dealer:write') THEN
    IF NEW.max_open_unpaid_orders IS DISTINCT FROM OLD.max_open_unpaid_orders
       OR NEW.max_hold_units IS DISTINCT FROM OLD.max_hold_units
       OR NEW.hold_priority_suspended_until IS DISTINCT FROM OLD.hold_priority_suspended_until
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at THEN
      RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Account caps, cooldowns, and email cannot be modified by self';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_governance ON public.profiles;
CREATE TRIGGER trg_protect_profile_governance
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.protect_profile_governance_columns();

CREATE OR REPLACE FUNCTION private.protect_organization_kyb_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (SELECT auth.uid()) IS NOT NULL AND NOT private.has_permission('crm:kyb:review') THEN
      NEW.kyb_status := 'unverified';
      NEW.assigned_sales_rep_id := NULL;
      NEW.avg_reorder_interval_days := NULL;
      NEW.last_order_at := NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF (SELECT auth.uid()) IS NOT NULL AND NOT private.has_permission('crm:kyb:review') THEN
    IF NEW.kyb_status IS DISTINCT FROM OLD.kyb_status
       OR NEW.assigned_sales_rep_id IS DISTINCT FROM OLD.assigned_sales_rep_id
       OR NEW.avg_reorder_interval_days IS DISTINCT FROM OLD.avg_reorder_interval_days
       OR NEW.last_order_at IS DISTINCT FROM OLD.last_order_at
       OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Organization KYB status and CRM assignments are staff-controlled';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_org_kyb ON public.organizations;
CREATE TRIGGER trg_protect_org_kyb
  BEFORE INSERT OR UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION private.protect_organization_kyb_columns();

-- -----------------------------------------------------------------------------
-- 4. PIN BUYER INSERT STATUSES SO CALLERS CANNOT FORGE APPROVED/CONFIRMED ROWS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS payment_submissions_insert_buyer ON public.payment_submissions;
CREATE POLICY payment_submissions_insert_buyer ON public.payment_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = (SELECT auth.uid())
    AND status = 'pending_review'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND review_notes IS NULL
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
        AND o.status IN ('awaiting_payment', 'partially_paid', 'payment_review')
    )
  );

DROP POLICY IF EXISTS kyb_insert_member ON public.kyb_submissions;
CREATE POLICY kyb_insert_member ON public.kyb_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = (SELECT auth.uid())
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND review_notes IS NULL
    AND (SELECT private.is_org_member(organization_id))
  );

DROP POLICY IF EXISTS warranty_claims_insert_buyer ON public.warranty_claims;
CREATE POLICY warranty_claims_insert_buyer ON public.warranty_claims
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_user_id = (SELECT auth.uid())
    AND status = 'submitted'
    AND inspected_by IS NULL
    AND inspected_at IS NULL
    AND replacement_unit_id IS NULL
    AND seal_intact_verified IS NULL
    AND no_physical_or_liquid_damage_verified IS NULL
    AND activation_lock_off_verified IS NULL
    AND imei_manifest_matched IS NULL
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id
        AND (o.buyer_user_id = (SELECT auth.uid())
             OR (o.organization_id IS NOT NULL AND (SELECT private.is_org_member(o.organization_id))))
    )
  );

DROP POLICY IF EXISTS demand_requests_insert_buyer ON public.stock_demand_requests;
CREATE POLICY demand_requests_insert_buyer ON public.stock_demand_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND status = 'open'
    AND notified_at IS NULL
  );

-- -----------------------------------------------------------------------------
-- 5. ATOMIC ERP RPCs: TRANCHE CONFIRMATION + NRS INVOICE, PICKUP PIN & FX COMMIT
-- -----------------------------------------------------------------------------

-- 5A. Finance confirms or rejects a multi-tranche transfer proof; auto-issues NRS invoice at 100% paid
CREATE OR REPLACE FUNCTION public.review_payment_submission(
  p_submission_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_sub public.payment_submissions%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_gov public.governance_settings%ROWTYPE;
  v_buyer_name TEXT;
  v_buyer_address TEXT;
  v_buyer_tin TEXT;
  v_new_paid BIGINT;
  v_next_status TEXT;
  v_invoice_number TEXT;
BEGIN
  IF v_uid IS NULL OR NOT private.has_permission('finance:payment:confirm') THEN
    RAISE EXCEPTION 'FORBIDDEN: finance:payment:confirm permission required';
  END IF;

  IF p_decision NOT IN ('confirmed', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;

  SELECT * INTO v_sub FROM public.payment_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND OR v_sub.status <> 'pending_review' THEN
    RAISE EXCEPTION 'SUBMISSION_ALREADY_PROCESSED';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_sub.order_id FOR UPDATE;

  UPDATE public.payment_submissions
  SET status = p_decision,
      review_notes = p_notes,
      reviewed_by = v_uid,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = v_sub.id;

  IF p_decision = 'confirmed' THEN
    v_new_paid := v_order.paid_kobo + v_sub.amount_kobo;
    v_next_status := CASE WHEN v_new_paid >= v_order.total_kobo THEN 'paid' ELSE 'partially_paid' END;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        paid_at = CASE WHEN v_next_status = 'paid' THEN COALESCE(paid_at, now()) ELSE paid_at END,
        updated_at = now()
    WHERE id = v_order.id;

    INSERT INTO public.receipts (order_id, payment_submission_id, amount_kobo, issued_by)
    VALUES (v_order.id, v_sub.id, v_sub.amount_kobo, v_uid);

    -- Auto-issue immutable sequential NRS VAT Invoice when fully paid
    IF v_next_status = 'paid' THEN
      SELECT * INTO v_gov FROM public.governance_settings WHERE id = 1;
      SELECT
        COALESCE(o.legal_name, p.full_name, p.email),
        COALESCE(o.business_address, v_order.delivery_address),
        o.tin
      INTO v_buyer_name, v_buyer_address, v_buyer_tin
      FROM public.profiles p
      LEFT JOIN public.organizations o ON o.id = v_order.organization_id
      WHERE p.id = v_order.buyer_user_id;

      INSERT INTO public.invoices (
        order_id, buyer_legal_name, buyer_address, buyer_tin,
        supplier_legal_name, supplier_cac, supplier_tin,
        subtotal_kobo, vat_rate_bps, vat_kobo, total_kobo
      )
      VALUES (
        v_order.id,
        COALESCE(v_buyer_name, 'Wholesale Buyer'),
        v_buyer_address,
        v_buyer_tin,
        COALESCE(v_gov.company_legal_name, 'MyElectrade Nigeria Limited'),
        v_gov.company_cac_number,
        v_gov.company_tin,
        v_order.subtotal_kobo,
        CASE WHEN v_order.vat_kobo > 0 THEN 750 ELSE 0 END,
        v_order.vat_kobo,
        v_order.total_kobo
      )
      ON CONFLICT (order_id) DO NOTHING
      RETURNING invoice_number INTO v_invoice_number;
    END IF;
  ELSE
    v_new_paid := v_order.paid_kobo;
    v_next_status := v_order.status;
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_uid,
    'payment_tranche_' || p_decision,
    'payment_submissions',
    v_sub.id::text,
    p_notes,
    jsonb_strip_nulls(jsonb_build_object(
      'order_id', v_order.id,
      'amount_kobo', v_sub.amount_kobo,
      'paid_kobo', v_new_paid,
      'order_status', v_next_status,
      'invoice_number', v_invoice_number
    ))
  );

  RETURN jsonb_build_object(
    'decision', p_decision,
    'paid_kobo', v_new_paid,
    'order_status', v_next_status,
    'invoice_number', v_invoice_number
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_payment_submission(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_payment_submission(UUID, TEXT, TEXT) TO authenticated;

-- 5B. Generate & Verify 6-Digit Hub Pickup PIN (hash never exposed to WMS staff browser)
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
BEGIN
  IF v_uid IS NULL OR NOT private.has_permission('wms:order:pick_pack') THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:order:pick_pack permission required';
  END IF;

  SELECT sh.order_id, o.buyer_user_id
  INTO v_order_id, v_buyer_id
  FROM public.shipments sh
  JOIN public.orders o ON o.id = sh.order_id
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
    'Lagos Hub Pickup PIN Ready',
    'Your order is packed for Lagos Central Hub collection. Share your 6-digit Pickup PIN only with your authorized runner.',
    '/app/orders/' || v_order_id::text
  );

  -- Never return plaintext PIN to warehouse staff; only buyer reads it via RLS!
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
  IF v_uid IS NULL OR NOT private.has_permission('wms:order:pick_pack') THEN
    RAISE EXCEPTION 'FORBIDDEN: wms:order:pick_pack permission required';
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

-- 5C. Guarded Master FX Update Commit (Single Batch Audit Entry + Floor Clamping + +/-15% Guard)
CREATE OR REPLACE FUNCTION public.commit_master_fx_rate(
  p_new_ngn_per_usd_kobo BIGINT,
  p_owner_large_shift_confirmed BOOLEAN DEFAULT false,
  p_reason TEXT DEFAULT 'Routine FX market update'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_old_rate BIGINT;
  v_pct NUMERIC;
  v_updated_count INT := 0;
BEGIN
  IF v_uid IS NULL OR NOT private.has_permission('catalog:fx:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: catalog:fx:write permission required';
  END IF;

  IF p_new_ngn_per_usd_kobo IS NULL OR p_new_ngn_per_usd_kobo <= 0 THEN
    RAISE EXCEPTION 'INVALID_FX_RATE';
  END IF;

  SELECT ngn_per_usd_kobo INTO v_old_rate FROM public.fx_settings WHERE id = 1 FOR UPDATE;
  v_pct := ((p_new_ngn_per_usd_kobo - v_old_rate)::NUMERIC / v_old_rate::NUMERIC) * 100;

  IF ABS(v_pct) > 15 AND NOT (p_owner_large_shift_confirmed AND private.has_role('owner')) THEN
    RAISE EXCEPTION 'LARGE_FX_SHIFT_GUARD: Shift of % percent exceeds +/-15 percent and requires Owner confirmation', ROUND(v_pct, 2);
  END IF;

  UPDATE public.fx_settings
  SET last_rate_kobo = v_old_rate,
      ngn_per_usd_kobo = p_new_ngn_per_usd_kobo,
      updated_by = v_uid,
      updated_at = now()
  WHERE id = 1;

  UPDATE public.product_variants pv
  SET unit_price_kobo = GREATEST(
        ip.min_floor_kobo,
        ROUND((ROUND((ip.base_usd_cents::NUMERIC * p_new_ngn_per_usd_kobo::NUMERIC) / 100) / 10000))::BIGINT * 10000
      ),
      updated_at = now()
  FROM public.product_variant_internal_pricing ip
  WHERE ip.variant_id = pv.id
    AND ip.pricing_mode = 'fx_usd'
    AND ip.base_usd_cents IS NOT NULL;
  GET DIAGNOSTICS v_updated_count = ROW_COUNT;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, batch_count, reason, delta_json)
  VALUES (
    v_uid,
    'master_fx_rate_commit',
    'fx_settings',
    '1',
    v_updated_count,
    p_reason,
    jsonb_build_object('old_rate_kobo', v_old_rate, 'new_rate_kobo', p_new_ngn_per_usd_kobo, 'pct_shift', ROUND(v_pct, 2), 'variants_repriced', v_updated_count)
  );

  RETURN jsonb_build_object(
    'old_rate_kobo', v_old_rate,
    'new_rate_kobo', p_new_ngn_per_usd_kobo,
    'pct_shift', ROUND(v_pct, 2),
    'variants_repriced', v_updated_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_master_fx_rate(BIGINT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_master_fx_rate(BIGINT, BOOLEAN, TEXT) TO authenticated;
