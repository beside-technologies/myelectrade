-- =============================================================================
-- MyElectrade Migration 0011: Nigerian WHT 2025 & Remittance Engine,
-- Staff Expense Request/Approval Workflow, Internal Company Asset Register,
-- and Owner-Editable Role SOPs (Strict Permission RLS + Integer BIGINT Kobo)
-- =============================================================================

CREATE SEQUENCE IF NOT EXISTS public.seq_expense_req_no START 1 INCREMENT 1;

-- -----------------------------------------------------------------------------
-- 1. ADD NIGERIAN WHT 2025 REGULATIONS & REMITTANCE COLUMNS TO OPERATING EXPENSES
-- -----------------------------------------------------------------------------
ALTER TABLE public.operating_expenses
  ADD COLUMN IF NOT EXISTS wht_category TEXT NOT NULL DEFAULT 'none'
    CHECK (wht_category IN ('none', 'goods', 'professional', 'rent', 'commission', 'construction', 'other')),
  ADD COLUMN IF NOT EXISTS is_vendor_resident BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS wht_rate_bps INT NOT NULL DEFAULT 0 CHECK (wht_rate_bps >= 0 AND wht_rate_bps <= 3000),
  ADD COLUMN IF NOT EXISTS wht_amount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (wht_amount_kobo >= 0),
  ADD COLUMN IF NOT EXISTS net_payable_to_vendor_kobo BIGINT NOT NULL DEFAULT 0 CHECK (net_payable_to_vendor_kobo >= 0),
  ADD COLUMN IF NOT EXISTS is_wht_remitted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS wht_remittance_ref TEXT,
  ADD COLUMN IF NOT EXISTS wht_remitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wht_remitted_by UUID REFERENCES public.profiles(id);

UPDATE public.operating_expenses
SET net_payable_to_vendor_kobo = total_amount_kobo - wht_amount_kobo
WHERE net_payable_to_vendor_kobo = 0 AND total_amount_kobo > 0;

CREATE INDEX IF NOT EXISTS idx_operating_expenses_wht_unremitted
  ON public.operating_expenses (is_wht_remitted, expense_date DESC)
  WHERE wht_amount_kobo > 0 AND status = 'posted';

-- Helper: Nigerian WHT 2025 Rate in Basis Points (doubles automatically when vendor TIN is missing)
CREATE OR REPLACE FUNCTION private.compute_wht_2025_bps(
  p_wht_category TEXT,
  p_has_tin BOOLEAN,
  p_is_resident BOOLEAN
)
RETURNS INT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_bps INT := 0;
BEGIN
  IF COALESCE(p_wht_category, 'none') = 'none' THEN
    RETURN 0;
  END IF;

  IF COALESCE(p_is_resident, true) THEN
    v_bps := CASE p_wht_category
      WHEN 'rent' THEN 1000          -- 10%
      WHEN 'professional' THEN 500   -- 5%
      WHEN 'commission' THEN 500     -- 5%
      WHEN 'goods' THEN 200          -- 2%
      WHEN 'construction' THEN 200   -- 2%
      ELSE 200
    END;
  ELSE
    v_bps := CASE p_wht_category
      WHEN 'rent' THEN 1000          -- 10%
      WHEN 'professional' THEN 1000  -- 10%
      WHEN 'commission' THEN 1000    -- 10%
      WHEN 'goods' THEN 500          -- 5%
      WHEN 'construction' THEN 500   -- 5%
      ELSE 500
    END;
  END IF;

  -- Statutory 2x WHT penalty when vendor does not provide a valid TIN
  IF NOT COALESCE(p_has_tin, false) THEN
    v_bps := v_bps * 2;
  END IF;

  RETURN LEAST(v_bps, 3000);
END;
$$;

-- Upgrade record_operating_expense with optional WHT 2025 parameters (backwards compatible)
DROP FUNCTION IF EXISTS public.record_operating_expense(DATE, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.record_operating_expense(
  p_expense_date DATE,
  p_warehouse_id UUID,
  p_category TEXT,
  p_vendor_name TEXT,
  p_vendor_tin TEXT,
  p_description TEXT,
  p_net_amount_kobo BIGINT,
  p_input_vat_kobo BIGINT,
  p_is_vat_claimable BOOLEAN,
  p_payment_method TEXT,
  p_reference_no TEXT DEFAULT NULL,
  p_wht_category TEXT DEFAULT 'none',
  p_is_vendor_resident BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_net_kobo BIGINT := GREATEST(0, COALESCE(p_net_amount_kobo, 0));
  v_vat_kobo BIGINT := GREATEST(0, COALESCE(p_input_vat_kobo, 0));
  v_total_kobo BIGINT := v_net_kobo + v_vat_kobo;
  v_clean_tin TEXT := NULLIF(TRIM(COALESCE(p_vendor_tin, '')), '');
  v_wht_bps INT;
  v_wht_kobo BIGINT;
  v_net_payable BIGINT;
  v_exp_id UUID;
  v_exp_no TEXT;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('finance:cogs_pnl:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: finance:cogs_pnl:write permission required.';
  END IF;

  IF v_total_kobo <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Expense amount must be greater than zero.';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_vendor_name, ''))) < 2 OR LENGTH(TRIM(COALESCE(p_description, ''))) < 2 THEN
    RAISE EXCEPTION 'INVALID_DETAILS: Vendor name and expense description are required.';
  END IF;

  v_wht_bps := private.compute_wht_2025_bps(p_wht_category, v_clean_tin IS NOT NULL, p_is_vendor_resident);
  v_wht_kobo := ROUND((v_net_kobo::numeric * v_wht_bps::numeric) / 10000.0)::BIGINT;
  v_net_payable := GREATEST(0, v_total_kobo - v_wht_kobo);

  INSERT INTO public.operating_expenses (
    expense_date,
    warehouse_id,
    category,
    vendor_name,
    vendor_tin,
    description,
    net_amount_kobo,
    input_vat_kobo,
    total_amount_kobo,
    is_vat_claimable,
    payment_method,
    reference_no,
    wht_category,
    is_vendor_resident,
    wht_rate_bps,
    wht_amount_kobo,
    net_payable_to_vendor_kobo,
    recorded_by
  )
  VALUES (
    COALESCE(p_expense_date, CURRENT_DATE),
    p_warehouse_id,
    p_category,
    TRIM(p_vendor_name),
    v_clean_tin,
    TRIM(p_description),
    v_net_kobo,
    v_vat_kobo,
    v_total_kobo,
    COALESCE(p_is_vat_claimable, true),
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'bank_transfer'),
    NULLIF(TRIM(COALESCE(p_reference_no, '')), ''),
    COALESCE(NULLIF(TRIM(p_wht_category), ''), 'none'),
    COALESCE(p_is_vendor_resident, true),
    v_wht_bps,
    v_wht_kobo,
    v_net_payable,
    v_actor
  )
  RETURNING id, expense_number INTO v_exp_id, v_exp_no;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'operating_expense_recorded',
    'operating_expenses',
    v_exp_id::text,
    v_exp_no || ' · ' || TRIM(p_vendor_name),
    jsonb_build_object(
      'expense_number', v_exp_no,
      'category', p_category,
      'net_amount_kobo', v_net_kobo,
      'input_vat_kobo', v_vat_kobo,
      'wht_rate_bps', v_wht_bps,
      'wht_amount_kobo', v_wht_kobo,
      'net_payable_to_vendor_kobo', v_net_payable
    )
  );

  RETURN jsonb_build_object(
    'expense_id', v_exp_id,
    'expense_number', v_exp_no,
    'wht_amount_kobo', v_wht_kobo,
    'net_payable_to_vendor_kobo', v_net_payable
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_operating_expense(DATE, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_operating_expense(DATE, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_wht_remitted(
  p_expense_id UUID,
  p_remittance_ref TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_exp public.operating_expenses%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('finance:cogs_pnl:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: finance:cogs_pnl:write permission required.';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_remittance_ref, ''))) < 3 THEN
    RAISE EXCEPTION 'INVALID_REF: Enter the NRS/LIRS WHT remittance receipt reference.';
  END IF;

  SELECT * INTO v_exp FROM public.operating_expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXPENSE_NOT_FOUND';
  END IF;

  IF v_exp.wht_amount_kobo <= 0 OR v_exp.status <> 'posted' THEN
    RAISE EXCEPTION 'NO_WHT_DUE: This expense has no active WHT deduction to remit.';
  END IF;

  UPDATE public.operating_expenses
  SET is_wht_remitted = true,
      wht_remittance_ref = TRIM(p_remittance_ref),
      wht_remitted_at = now(),
      wht_remitted_by = v_actor,
      updated_at = now()
  WHERE id = p_expense_id;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'wht_remitted',
    'operating_expenses',
    p_expense_id::text,
    'Remitted WHT for ' || v_exp.expense_number || ' (Ref: ' || TRIM(p_remittance_ref) || ')',
    jsonb_build_object('wht_amount_kobo', v_exp.wht_amount_kobo, 'remittance_ref', TRIM(p_remittance_ref))
  );

  RETURN jsonb_build_object('ok', true, 'expense_number', v_exp.expense_number);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_wht_remitted(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_wht_remitted(UUID, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. STAFF EXPENSE REQUEST -> APPROVAL -> PAYOUT WORKFLOW
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expense_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number TEXT NOT NULL UNIQUE DEFAULT (
    'MET-EXR-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_expense_req_no')::text, 6, '0')
  ),
  requester_user_id UUID NOT NULL REFERENCES public.profiles(id),
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN (
    'rent_warehouse', 'power_diesel', 'logistics_dispatch', 'payroll_staff',
    'customs_clearing', 'marketing_sales', 'repairs_tools', 'software_telecom',
    'professional_fees', 'fixed_asset', 'other'
  )),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  vendor_tin TEXT,
  vendor_bank_name TEXT,
  vendor_account_number TEXT,
  vendor_account_name TEXT,
  payout_method TEXT NOT NULL DEFAULT 'direct_vendor_pay'
    CHECK (payout_method IN ('direct_vendor_pay', 'staff_reimbursement')),
  net_amount_kobo BIGINT NOT NULL CHECK (net_amount_kobo > 0),
  input_vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (input_vat_kobo >= 0),
  is_vat_claimable BOOLEAN NOT NULL DEFAULT true,
  wht_category TEXT NOT NULL DEFAULT 'none'
    CHECK (wht_category IN ('none', 'goods', 'professional', 'rent', 'commission', 'construction', 'other')),
  is_vendor_resident BOOLEAN NOT NULL DEFAULT true,
  wht_rate_bps INT NOT NULL DEFAULT 0,
  wht_amount_kobo BIGINT NOT NULL DEFAULT 0,
  net_payout_kobo BIGINT NOT NULL CHECK (net_payout_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  payout_reference TEXT,
  paid_at TIMESTAMPTZ,
  posted_expense_id UUID REFERENCES public.operating_expenses(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_requests_status_created
  ON public.expense_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expense_requests_requester
  ON public.expense_requests (requester_user_id, created_at DESC);

ALTER TABLE public.expense_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS expense_requests_select ON public.expense_requests;
CREATE POLICY expense_requests_select ON public.expense_requests
  FOR SELECT TO authenticated
  USING (
    requester_user_id = (SELECT auth.uid())
    OR (SELECT private.has_permission('finance:cogs_pnl:read'))
  );

DROP POLICY IF EXISTS expense_requests_insert_staff ON public.expense_requests;
CREATE POLICY expense_requests_insert_staff ON public.expense_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    requester_user_id = (SELECT auth.uid())
    AND status = 'pending'
    AND (SELECT private.is_active_staff())
  );

DROP POLICY IF EXISTS expense_requests_update_finance ON public.expense_requests;
CREATE POLICY expense_requests_update_finance ON public.expense_requests
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')));

REVOKE DELETE ON public.expense_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.expense_requests TO authenticated;
GRANT ALL ON public.expense_requests TO service_role;

CREATE OR REPLACE FUNCTION public.submit_expense_request(
  p_warehouse_id UUID,
  p_category TEXT,
  p_title TEXT,
  p_description TEXT,
  p_vendor_name TEXT,
  p_vendor_tin TEXT,
  p_vendor_bank_name TEXT,
  p_vendor_account_number TEXT,
  p_vendor_account_name TEXT,
  p_payout_method TEXT,
  p_net_amount_kobo BIGINT,
  p_input_vat_kobo BIGINT DEFAULT 0,
  p_is_vat_claimable BOOLEAN DEFAULT true,
  p_wht_category TEXT DEFAULT 'none',
  p_is_vendor_resident BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_net_kobo BIGINT := GREATEST(0, COALESCE(p_net_amount_kobo, 0));
  v_vat_kobo BIGINT := GREATEST(0, COALESCE(p_input_vat_kobo, 0));
  v_clean_tin TEXT := NULLIF(TRIM(COALESCE(p_vendor_tin, '')), '');
  v_effective_wht_cat TEXT := CASE WHEN p_payout_method = 'staff_reimbursement' THEN 'none' ELSE COALESCE(p_wht_category, 'none') END;
  v_wht_bps INT;
  v_wht_kobo BIGINT;
  v_net_payout BIGINT;
  v_req_id UUID;
  v_req_no TEXT;
BEGIN
  IF v_actor IS NULL OR NOT private.is_active_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN: Active staff membership required to submit expense requests.';
  END IF;

  IF v_net_kobo <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Net amount must be greater than zero.';
  END IF;

  v_wht_bps := private.compute_wht_2025_bps(v_effective_wht_cat, v_clean_tin IS NOT NULL, p_is_vendor_resident);
  v_wht_kobo := ROUND((v_net_kobo::numeric * v_wht_bps::numeric) / 10000.0)::BIGINT;
  v_net_payout := GREATEST(0, (v_net_kobo + v_vat_kobo) - v_wht_kobo);

  INSERT INTO public.expense_requests (
    requester_user_id, warehouse_id, category, title, description,
    vendor_name, vendor_tin, vendor_bank_name, vendor_account_number, vendor_account_name,
    payout_method, net_amount_kobo, input_vat_kobo, is_vat_claimable,
    wht_category, is_vendor_resident, wht_rate_bps, wht_amount_kobo, net_payout_kobo
  )
  VALUES (
    v_actor, p_warehouse_id, p_category, TRIM(p_title), TRIM(p_description),
    TRIM(p_vendor_name), v_clean_tin,
    NULLIF(TRIM(COALESCE(p_vendor_bank_name, '')), ''),
    NULLIF(TRIM(COALESCE(p_vendor_account_number, '')), ''),
    NULLIF(TRIM(COALESCE(p_vendor_account_name, '')), ''),
    COALESCE(NULLIF(TRIM(p_payout_method), ''), 'direct_vendor_pay'),
    v_net_kobo, v_vat_kobo, COALESCE(p_is_vat_claimable, true),
    v_effective_wht_cat, COALESCE(p_is_vendor_resident, true),
    v_wht_bps, v_wht_kobo, v_net_payout
  )
  RETURNING id, request_number INTO v_req_id, v_req_no;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor, 'expense_request_submitted', 'expense_requests', v_req_id::text,
    v_req_no || ' · ' || TRIM(p_title),
    jsonb_build_object('request_number', v_req_no, 'net_payout_kobo', v_net_payout, 'wht_amount_kobo', v_wht_kobo)
  );

  RETURN jsonb_build_object('request_id', v_req_id, 'request_number', v_req_no, 'net_payout_kobo', v_net_payout);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_expense_request(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_expense_request(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_expense_request(
  p_request_id UUID,
  p_action TEXT,
  p_notes TEXT DEFAULT NULL,
  p_payout_reference TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_req public.expense_requests%ROWTYPE;
  v_exp_id UUID;
  v_exp_no TEXT;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('finance:cogs_pnl:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: finance:cogs_pnl:write permission required.';
  END IF;

  IF p_action NOT IN ('approve', 'reject', 'mark_paid') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;

  SELECT * INTO v_req FROM public.expense_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  IF p_action = 'approve' THEN
    IF v_req.status <> 'pending' THEN
      RAISE EXCEPTION 'INVALID_TRANSITION: Only pending requests can be approved.';
    END IF;
    UPDATE public.expense_requests
    SET status = 'approved', reviewed_by = v_actor, reviewed_at = now(),
        review_notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''), updated_at = now()
    WHERE id = p_request_id;

  ELSIF p_action = 'reject' THEN
    IF v_req.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'INVALID_TRANSITION: Paid or already rejected requests cannot be rejected.';
    END IF;
    UPDATE public.expense_requests
    SET status = 'rejected', reviewed_by = v_actor, reviewed_at = now(),
        review_notes = COALESCE(NULLIF(TRIM(COALESCE(p_notes, '')), ''), 'Declined by Finance'),
        updated_at = now()
    WHERE id = p_request_id;

  ELSIF p_action = 'mark_paid' THEN
    IF v_req.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'INVALID_TRANSITION: Request is already paid or rejected.';
    END IF;
    IF LENGTH(TRIM(COALESCE(p_payout_reference, ''))) < 3 THEN
      RAISE EXCEPTION 'PAYOUT_REF_REQUIRED: Enter bank transfer reference before marking paid.';
    END IF;

    INSERT INTO public.operating_expenses (
      expense_date, warehouse_id, category, vendor_name, vendor_tin, description,
      net_amount_kobo, input_vat_kobo, total_amount_kobo, is_vat_claimable,
      payment_method, reference_no, wht_category, is_vendor_resident,
      wht_rate_bps, wht_amount_kobo, net_payable_to_vendor_kobo, recorded_by
    )
    VALUES (
      CURRENT_DATE, v_req.warehouse_id, v_req.category, v_req.vendor_name, v_req.vendor_tin,
      v_req.title || ': ' || v_req.description,
      v_req.net_amount_kobo, v_req.input_vat_kobo, (v_req.net_amount_kobo + v_req.input_vat_kobo),
      v_req.is_vat_claimable, 'bank_transfer', TRIM(p_payout_reference),
      v_req.wht_category, v_req.is_vendor_resident, v_req.wht_rate_bps, v_req.wht_amount_kobo,
      v_req.net_payout_kobo, v_actor
    )
    RETURNING id, expense_number INTO v_exp_id, v_exp_no;

    UPDATE public.expense_requests
    SET status = 'paid',
        reviewed_by = COALESCE(reviewed_by, v_actor),
        reviewed_at = COALESCE(reviewed_at, now()),
        payout_reference = TRIM(p_payout_reference),
        paid_at = now(),
        posted_expense_id = v_exp_id,
        updated_at = now()
    WHERE id = p_request_id;
  END IF;

  INSERT INTO public.notifications (user_id, category, title, body, link_path)
  VALUES (
    v_req.requester_user_id,
    'governance',
    'Expense Request ' || UPPER(REPLACE(p_action, '_', ' ')) || ' (' || v_req.request_number || ')',
    CASE p_action
      WHEN 'approve' THEN 'Your expense request "' || v_req.title || '" has been approved for disbursement.'
      WHEN 'reject' THEN 'Your expense request "' || v_req.title || '" was declined. Note: ' || COALESCE(NULLIF(TRIM(p_notes), ''), 'No note provided.')
      ELSE 'Your expense request "' || v_req.title || '" has been paid (Ref: ' || TRIM(p_payout_reference) || ') and posted as ' || COALESCE(v_exp_no, 'OPEX') || '.'
    END,
    '/admin/analytics'
  );

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor, 'expense_request_' || p_action, 'expense_requests', p_request_id::text,
    COALESCE(NULLIF(TRIM(p_notes), ''), v_req.request_number),
    jsonb_strip_nulls(jsonb_build_object('request_number', v_req.request_number, 'payout_reference', p_payout_reference, 'posted_expense_number', v_exp_no))
  );

  RETURN jsonb_build_object('ok', true, 'request_number', v_req.request_number, 'posted_expense_number', v_exp_no);
END;
$$;

REVOKE ALL ON FUNCTION public.review_expense_request(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_expense_request(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. INTERNAL COMPANY ASSET REGISTER (SEPARATE FROM SELLABLE INVENTORY)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_tag TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'laptop_pc', 'barcode_scanner', 'diagnostic_rig', 'printer_labeler',
    'company_phone', 'power_inverter', 'security_cctv', 'furniture_other'
  )),
  serial_number TEXT,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  assigned_staff_id UUID REFERENCES public.staff(id) ON DELETE SET NULL,
  purchase_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (purchase_cost_kobo >= 0),
  purchase_date DATE,
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'spare', 'in_repair', 'lost', 'retired')),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_company_assets_warehouse_status
  ON public.company_assets (warehouse_id, status);

ALTER TABLE public.company_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_assets_select_staff ON public.company_assets;
CREATE POLICY company_assets_select_staff ON public.company_assets
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('wms:inventory:read'))
    OR (SELECT private.has_permission('finance:cogs_pnl:read'))
    OR (SELECT private.has_permission('security:rbac:read'))
  );

DROP POLICY IF EXISTS company_assets_manage_ops ON public.company_assets;
CREATE POLICY company_assets_manage_ops ON public.company_assets
  FOR ALL TO authenticated
  USING (
    (SELECT private.has_role('owner'))
    OR (SELECT private.has_permission('wms:bin:manage'))
    OR (SELECT private.has_permission('finance:cogs_pnl:write'))
  )
  WITH CHECK (
    (SELECT private.has_role('owner'))
    OR (SELECT private.has_permission('wms:bin:manage'))
    OR (SELECT private.has_permission('finance:cogs_pnl:write'))
  );

GRANT SELECT, INSERT, UPDATE ON public.company_assets TO authenticated;
GRANT ALL ON public.company_assets TO service_role;

-- -----------------------------------------------------------------------------
-- 4. OWNER-EDITABLE BUILT-IN ROLE SOPs (PLAYBOOKS & DAILY CHECKLISTS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_sops (
  role_code TEXT PRIMARY KEY REFERENCES public.roles(code) ON DELETE CASCADE,
  daily_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  workflow_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  sla_targets JSONB NOT NULL DEFAULT '[]'::jsonb,
  reporting_cadence TEXT NOT NULL DEFAULT 'Daily shift handover summary',
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.role_sops ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS role_sops_select_staff ON public.role_sops;
CREATE POLICY role_sops_select_staff ON public.role_sops
  FOR SELECT TO authenticated
  USING ((SELECT private.is_active_staff()));

DROP POLICY IF EXISTS role_sops_manage_owner ON public.role_sops;
CREATE POLICY role_sops_manage_owner ON public.role_sops
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('security:rbac:manage')))
  WITH CHECK ((SELECT private.has_permission('security:rbac:manage')));

GRANT SELECT, INSERT, UPDATE ON public.role_sops TO authenticated;
GRANT ALL ON public.role_sops TO service_role;

-- Seed practical baseline SOPs for all 10 ERP roles
INSERT INTO public.role_sops (role_code, daily_checklist, workflow_steps, sla_targets, reporting_cadence) VALUES
  (
    'owner',
    '["Review 30-day Net Profit and cash position across corporate banks","Check pending high-value approvals, expense requests, and FX shift alerts","Audit staff access changes and unremitted WHT/VAT deadlines"]'::jsonb,
    '["Approve regional warehouse openings and corporate settlement bank accounts","Review monthly NRS VAT and WHT remittance filings before the 21st","Verify supplier wire FX rates against landed cost margins"]'::jsonb,
    '["Approve urgent hub expense requests within 4 hours","Review FX rate shifts >5% same day"]'::jsonb,
    'Weekly P&L review & monthly statutory tax sign-off'
  ),
  (
    'branch_manager',
    '["Inspect hub opening vault balance and open paid orders to pack","Clear pending local buyer CAC verification reviews and escalations","Submit any hub diesel, logistics, or maintenance expense requests with receipts"]'::jsonb,
    '["Ensure every paid order is picked with exact IMEI scans and tamper seal","Coordinate inter-hub stock transfers and confirm incoming arrivals","Review slow-moving stock and support inbox escalations before close"]'::jsonb,
    '["Same-day dispatch for orders paid before 2:00 PM","CAC review turnaround under 2 business hours"]'::jsonb,
    'Daily close-of-business hub handover report'
  ),
  (
    'ops_catalog_manager',
    '["Verify published products have accurate pricing tiers, grades, and studio photos","Process pending buyer CAC verification submissions and restock requests","Monitor unpaid order hold timers and extend holds when bank alerts delay"]'::jsonb,
    '["Create product variants cleanly with exact SIM spec and cosmetic grade","Review buyer CAC PDF/image clearly before approving 50-unit hold upgrades","Keep shipping rate zones accurate across Lagos and interstate corridors"]'::jsonb,
    '["Publish newly cleared stock lots within 1 hour of QA sign-off","CAC verification review within 2 business hours"]'::jsonb,
    'Daily catalog & buyer activation summary'
  ),
  (
    'customer_support_rep',
    '["Clear all open Support Inbox threads awaiting staff reply","Follow up with buyers waiting on waybills, pickup PINs, or restock alerts","Prepare accurate B2B quotes and escalate payment receipt issues to Finance"]'::jsonb,
    '["Check live order status and catalog stock before quoting availability","Attach clear photos/PDFs inside Support Inbox rather than personal phones","Mark resolved threads closed once buyer confirms delivery"]'::jsonb,
    '["First response to buyer chat under 15 minutes during business hours","Zero unanswered open threads at shift close"]'::jsonb,
    'Daily open-ticket & buyer feedback summary'
  ),
  (
    'finance_controller',
    '["Match every pending bank transfer receipt against live corporate bank alerts","Review and disburse approved hub expense requests with bank references","Monitor Output VAT, Input VAT credits, and unremitted WHT deductions"]'::jsonb,
    '["Verify sender name, exact Naira amount, and NIP session ID before clicking Confirm","Issue sequential VAT Credit Notes for approved returns or short picks","Record supplier foreign wire payments with realized NGN/USD FX rate"]'::jsonb,
    '["Confirm clear bank transfers within 20 minutes during banking hours","Export monthly NRS VAT & WHT schedules by the 18th (due 21st)"]'::jsonb,
    'Daily bank reconciliation & monthly P&L / Tax pack'
  ),
  (
    'procurement_manager',
    '["Review open buyer restock demand requests to guide container purchasing","Track inbound shipments and update estimated landed cost in Naira","Audit supplier defect/RMA rates before placing repeat purchase orders"]'::jsonb,
    '["Keep confidential supplier contact vault and wire details updated","Coordinate expected arrival dates with Lagos and regional warehouse teams","Log supplier RMAs and credit memos for DOA units found during intake"]'::jsonb,
    '["Update landed cost estimates within 24 hours of clearing invoices","Raise supplier RMA claims within 48 hours of failed intake QA"]'::jsonb,
    'Weekly inbound pipeline & supplier scorecard'
  ),
  (
    'warehouse_supervisor',
    '["Scan every incoming device IMEI/serial and tamper seal directly into assigned bins","Pick paid orders via atomic IMEI scan and stage packed parcels for handover","Run scheduled blind ABC cycle counts on high-value smartphone vaults"]'::jsonb,
    '["Never hand over stock without a confirmed Paid order and Shipment record","Log inter-hub transfers as In Transit until destination hub confirms arrival","Maintain internal scanners, diagnostic PCs, and label printers in Company Assets"]'::jsonb,
    '["Complete GRN intake scan within 4 hours of physical delivery","Pack paid orders within 60 minutes of payment confirmation"]'::jsonb,
    'Daily bin count & dispatch variance log'
  ),
  (
    'dispatch_logistics_officer',
    '["Verify authorized runner ID and 6-digit Pickup PIN before releasing any parcel","Log carrier name and waybill number for every bonded and interstate shipment","Upload clear packing/handover confirmation and mark delivered upon sign-off"]'::jsonb,
    '["Check that buyer runner name matches authorized pickup list","Enter buyer 6-digit Pickup PIN inside Warehouse & Dispatch to unlock release","Never release unpaid or unpicked boxes under any verbal instruction"]'::jsonb,
    '["Counter runner handover under 10 minutes upon valid PIN","Log park waybill numbers within 30 minutes of cargo drop-off"]'::jsonb,
    'Daily dispatch & waybill handover log'
  ),
  (
    'qa_repair_tech',
    '["Run 40-point diagnostic checks (3uTools/PhoneCheck) on all Intake QA devices","Inspect returned warranty claims against the 5-criteria untampered checklist","Apply sequential tamper warranty seals to passing devices before vault transfer"]'::jsonb,
    '["Verify battery health, True Tone, FaceID/TouchID, network unlock, and Activation Lock OFF","Approve valid warranty swaps/credits or document clear photo reasons for tampered declines","Quarantine entire GRN batches immediately if systemic defects appear"]'::jsonb,
    '["Intake QA turnaround within 24 hours of lot arrival","Warranty RMA inspection decision within 24 hours of unit receipt"]'::jsonb,
    'Daily QA pass/fail & warranty defect report'
  ),
  (
    'auditor_readonly',
    '["Spot-check Audit Log for Solo Owner overrides, voided expenses, and role edits","Cross-check issued VAT invoices, credit notes, and WHT remittance references","Verify Segregation of Duties compliance across all active staff accounts"]'::jsonb,
    '["Export CSV audit archives, VAT registers, and P&L schedules independently","Flag any aging 90+ day inventory or unremitted tax balances to Management","Review quarterly inventory valuation against physical cycle count logs"]'::jsonb,
    '["Monthly independent compliance sign-off prior to tax filing"]'::jsonb,
    'Monthly internal control & tax audit memo'
  )
ON CONFLICT (role_code) DO NOTHING;
