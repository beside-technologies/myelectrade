-- =============================================================================
-- MyElectrade Migration 0010: Accounting, Operating Expenses (OPEX),
-- NTA 2025 Section 156 Input VAT Credit Tracking & Financial Analytics Views
-- =============================================================================

CREATE SEQUENCE IF NOT EXISTS public.seq_expense_no START 1 INCREMENT 1;

-- 1. Operating Expenses & Input VAT Ledger (Audit-Proof: Posted/Void, No Hard Deletes)
CREATE TABLE IF NOT EXISTS public.operating_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_number TEXT NOT NULL UNIQUE DEFAULT (
    'MET-EXP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_expense_no')::text, 6, '0')
  ),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN (
    'rent_warehouse',
    'power_diesel',
    'logistics_dispatch',
    'payroll_staff',
    'customs_clearing',
    'marketing_sales',
    'repairs_tools',
    'software_telecom',
    'professional_fees',
    'fixed_asset',
    'other'
  )),
  vendor_name TEXT NOT NULL,
  vendor_tin TEXT,
  description TEXT NOT NULL,
  net_amount_kobo BIGINT NOT NULL CHECK (net_amount_kobo >= 0),
  input_vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (input_vat_kobo >= 0),
  total_amount_kobo BIGINT NOT NULL CHECK (total_amount_kobo > 0),
  is_vat_claimable BOOLEAN NOT NULL DEFAULT true,
  payment_method TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (payment_method IN ('bank_transfer', 'cash', 'card')),
  reference_no TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'void')),
  recorded_by UUID NOT NULL REFERENCES public.profiles(id),
  voided_by UUID REFERENCES public.profiles(id),
  voided_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (total_amount_kobo = net_amount_kobo + input_vat_kobo)
);

CREATE INDEX IF NOT EXISTS idx_operating_expenses_date_status
  ON public.operating_expenses (expense_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_operating_expenses_warehouse_date
  ON public.operating_expenses (warehouse_id, expense_date DESC);

ALTER TABLE public.operating_expenses ENABLE ROW LEVEL SECURITY;

-- Strictly isolated to Owner, Finance Controller, and Auditor (Read-Only)
DROP POLICY IF EXISTS opex_select_finance ON public.operating_expenses;
CREATE POLICY opex_select_finance ON public.operating_expenses
  FOR SELECT TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:read')));

DROP POLICY IF EXISTS opex_insert_finance ON public.operating_expenses;
CREATE POLICY opex_insert_finance ON public.operating_expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    recorded_by = (SELECT auth.uid())
    AND (SELECT private.has_permission('finance:cogs_pnl:write'))
  );

DROP POLICY IF EXISTS opex_update_finance ON public.operating_expenses;
CREATE POLICY opex_update_finance ON public.operating_expenses
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('finance:cogs_pnl:write')))
  WITH CHECK ((SELECT private.has_permission('finance:cogs_pnl:write')));

REVOKE DELETE ON public.operating_expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.operating_expenses TO authenticated;
GRANT ALL ON public.operating_expenses TO service_role;

-- 2. Security-Invoker Inventory Valuation & Aging View by Warehouse Hub
CREATE OR REPLACE VIEW public.v_inventory_valuation_by_hub
WITH (security_invoker = true) AS
SELECT
  w.id AS warehouse_id,
  w.code AS warehouse_code,
  w.name AS warehouse_name,
  w.city,
  w.state,
  COUNT(su.id)::INT AS unit_count,
  COALESCE(SUM(COALESCE(suc.landed_cost_kobo, suc.estimated_landed_cost_kobo, 0)), 0)::BIGINT AS total_cost_kobo,
  COUNT(su.id) FILTER (WHERE su.received_at >= now() - INTERVAL '30 days')::INT AS age_0_30_units,
  COUNT(su.id) FILTER (WHERE su.received_at < now() - INTERVAL '30 days' AND su.received_at >= now() - INTERVAL '60 days')::INT AS age_31_60_units,
  COUNT(su.id) FILTER (WHERE su.received_at < now() - INTERVAL '60 days' AND su.received_at >= now() - INTERVAL '90 days')::INT AS age_61_90_units,
  COUNT(su.id) FILTER (WHERE su.received_at < now() - INTERVAL '90 days')::INT AS age_90_plus_units,
  COALESCE(
    SUM(COALESCE(suc.landed_cost_kobo, suc.estimated_landed_cost_kobo, 0))
    FILTER (WHERE su.received_at < now() - INTERVAL '90 days'),
    0
  )::BIGINT AS age_90_plus_cost_kobo
FROM public.warehouses w
LEFT JOIN public.serialized_units su
  ON su.warehouse_id = w.id
 AND su.status IN ('available', 'intake_qa')
LEFT JOIN public.serialized_unit_costs suc
  ON suc.unit_id = su.id
GROUP BY w.id, w.code, w.name, w.city, w.state;

GRANT SELECT ON public.v_inventory_valuation_by_hub TO authenticated;

-- 3. Atomic RPC: Record Operating Expense & Input VAT (NTA 2025 Section 156)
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
  p_reference_no TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_total_kobo BIGINT := COALESCE(p_net_amount_kobo, 0) + COALESCE(p_input_vat_kobo, 0);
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
    recorded_by
  )
  VALUES (
    COALESCE(p_expense_date, CURRENT_DATE),
    p_warehouse_id,
    p_category,
    TRIM(p_vendor_name),
    NULLIF(TRIM(COALESCE(p_vendor_tin, '')), ''),
    TRIM(p_description),
    GREATEST(0, COALESCE(p_net_amount_kobo, 0)),
    GREATEST(0, COALESCE(p_input_vat_kobo, 0)),
    v_total_kobo,
    COALESCE(p_is_vat_claimable, true),
    COALESCE(NULLIF(TRIM(p_payment_method), ''), 'bank_transfer'),
    NULLIF(TRIM(COALESCE(p_reference_no, '')), ''),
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
      'net_amount_kobo', p_net_amount_kobo,
      'input_vat_kobo', p_input_vat_kobo,
      'total_amount_kobo', v_total_kobo
    )
  );

  RETURN jsonb_build_object('expense_id', v_exp_id, 'expense_number', v_exp_no);
END;
$$;

REVOKE ALL ON FUNCTION public.record_operating_expense(DATE, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_operating_expense(DATE, UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, BOOLEAN, TEXT, TEXT) TO authenticated;

-- 4. Atomic RPC: Void an Operating Expense Safely (Immutable Audit Trail)
CREATE OR REPLACE FUNCTION public.void_operating_expense(
  p_expense_id UUID,
  p_reason TEXT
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

  SELECT * INTO v_exp FROM public.operating_expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXPENSE_NOT_FOUND';
  END IF;

  IF v_exp.status = 'void' THEN
    RAISE EXCEPTION 'ALREADY_VOIDED';
  END IF;

  UPDATE public.operating_expenses
  SET status = 'void',
      voided_by = v_actor,
      voided_reason = COALESCE(NULLIF(TRIM(p_reason), ''), 'Voided by finance desk'),
      updated_at = now()
  WHERE id = p_expense_id;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'operating_expense_voided',
    'operating_expenses',
    p_expense_id::text,
    COALESCE(NULLIF(TRIM(p_reason), ''), 'Voided ' || v_exp.expense_number),
    jsonb_build_object('expense_number', v_exp.expense_number, 'total_amount_kobo', v_exp.total_amount_kobo)
  );

  RETURN jsonb_build_object('ok', true, 'expense_number', v_exp.expense_number);
END;
$$;

REVOKE ALL ON FUNCTION public.void_operating_expense(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_operating_expense(UUID, TEXT) TO authenticated;

-- 5. Atomic RPC: Record Supplier Wire Payment (Accounts Payable & Realized FX)
CREATE OR REPLACE FUNCTION public.record_supplier_payment(
  p_supplier_id UUID,
  p_currency TEXT,
  p_amount_foreign_minor BIGINT,
  p_amount_ngn_kobo BIGINT,
  p_realized_fx_rate NUMERIC,
  p_wire_reference TEXT,
  p_paid_at TIMESTAMPTZ DEFAULT now()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_pay_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('finance:ap:write') THEN
    RAISE EXCEPTION 'FORBIDDEN: finance:ap:write permission required.';
  END IF;

  IF p_amount_foreign_minor <= 0 OR p_amount_ngn_kobo <= 0 OR p_realized_fx_rate <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Foreign amount, Naira amount, and FX rate must be positive.';
  END IF;

  IF LENGTH(TRIM(COALESCE(p_wire_reference, ''))) < 3 THEN
    RAISE EXCEPTION 'INVALID_REFERENCE: Wire or settlement reference is required.';
  END IF;

  INSERT INTO public.supplier_payments (
    supplier_id,
    currency,
    amount_foreign_minor,
    amount_ngn_kobo,
    realized_fx_rate,
    wire_reference,
    paid_at,
    recorded_by
  )
  VALUES (
    p_supplier_id,
    UPPER(TRIM(p_currency)),
    p_amount_foreign_minor,
    p_amount_ngn_kobo,
    p_realized_fx_rate,
    TRIM(p_wire_reference),
    COALESCE(p_paid_at, now()),
    v_actor
  )
  RETURNING id INTO v_pay_id;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'supplier_payment_recorded',
    'supplier_payments',
    v_pay_id::text,
    'Supplier wire ' || TRIM(p_wire_reference),
    jsonb_build_object(
      'supplier_id', p_supplier_id,
      'currency', UPPER(TRIM(p_currency)),
      'amount_foreign_minor', p_amount_foreign_minor,
      'amount_ngn_kobo', p_amount_ngn_kobo,
      'realized_fx_rate', p_realized_fx_rate
    )
  );

  RETURN jsonb_build_object('payment_id', v_pay_id);
END;
$$;

REVOKE ALL ON FUNCTION public.record_supplier_payment(UUID, TEXT, BIGINT, BIGINT, NUMERIC, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_supplier_payment(UUID, TEXT, BIGINT, BIGINT, NUMERIC, TEXT, TIMESTAMPTZ) TO authenticated;
