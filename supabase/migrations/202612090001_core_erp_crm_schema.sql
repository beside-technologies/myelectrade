-- =============================================================================
-- MyElectrade Migration 0001: Complete Wholesale Commerce, Serialized ERP & B2B CRM Schema
-- Spec: PRD v5.1.0 | Postgres 17 | All money in integer BIGINT kobo or USD cents
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Non-exposed private schema for SECURITY DEFINER authorization helpers
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- Sequential Document Numbering (NRS / Nigeria Tax Act 2025 Section 152 Ready)
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_invoice_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_credit_note_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_order_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_po_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_grn_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_shipment_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_rma_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_quote_no START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_pfi_no START 1 INCREMENT 1;

-- -----------------------------------------------------------------------------
-- 1. IDENTITY, ORGANIZATIONS, RBAC & GOVERNANCE
-- -----------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  phone TEXT,
  whatsapp_phone TEXT,
  city TEXT,
  state TEXT,
  account_type TEXT NOT NULL DEFAULT 'dealer' CHECK (account_type IN ('dealer', 'corporate', 'individual')),
  max_open_unpaid_orders INT NOT NULL DEFAULT 2 CHECK (max_open_unpaid_orders >= 0),
  max_hold_units INT NOT NULL DEFAULT 10 CHECK (max_hold_units >= 0),
  hold_priority_suspended_until TIMESTAMPTZ,
  onboarding_completed_at TIMESTAMPTZ,
  anonymized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  legal_name TEXT NOT NULL,
  trading_name TEXT,
  cac_number TEXT,
  tin TEXT,
  business_address TEXT,
  city TEXT,
  state TEXT,
  kyb_status TEXT NOT NULL DEFAULT 'unverified' CHECK (kyb_status IN ('unverified', 'pending', 'verified', 'rejected')),
  avg_reorder_interval_days INT,
  last_order_at TIMESTAMPTZ,
  assigned_sales_rep_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL CHECK (member_role IN ('owner', 'purchasing_manager', 'accounts_viewer')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE public.authorized_pickup_reps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  id_type TEXT NOT NULL CHECK (id_type IN ('NIN', 'drivers_license', 'voters_card', 'international_passport')),
  id_last4 TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  revoked_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.kyb_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id),
  document_type TEXT NOT NULL CHECK (document_type IN ('cac_certificate', 'tin_certificate', 'director_id', 'utility_bill')),
  cloudinary_public_id TEXT NOT NULL,
  cloudinary_resource_type TEXT NOT NULL DEFAULT 'image' CHECK (cloudinary_resource_type IN ('image', 'raw')),
  original_filename TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  staff_code TEXT NOT NULL UNIQUE,
  job_title TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  mfa_enforced BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.roles (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.permissions (
  code TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE public.role_permissions (
  role_code TEXT NOT NULL REFERENCES public.roles(code) ON DELETE CASCADE,
  permission_code TEXT NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE public.staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL REFERENCES public.roles(code) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, role_code)
);

CREATE TABLE public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  is_central_hub BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.staff_warehouse_scopes (
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, warehouse_id)
);

CREATE TABLE public.governance_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  governance_mode TEXT NOT NULL DEFAULT 'solo_owner_mode' CHECK (governance_mode IN ('solo_owner_mode', 'dual_control_mode')),
  vat_mode TEXT NOT NULL DEFAULT 'standard_7_5' CHECK (vat_mode IN ('standard_7_5', 'small_company_exempt')),
  company_legal_name TEXT NOT NULL DEFAULT 'MyElectrade Nigeria Limited',
  company_cac_number TEXT,
  company_tin TEXT,
  hub_address TEXT NOT NULL DEFAULT 'Lagos Central Hub, Nigeria',
  warranty_days_grade_a_plus INT NOT NULL DEFAULT 90,
  warranty_days_grade_a INT NOT NULL DEFAULT 60,
  warranty_days_grade_b INT NOT NULL DEFAULT 30,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL CHECK (action_type IN ('po_approval', 'bank_account_change', 'inventory_writeoff', 'high_value_credit_note', 'fx_large_shift', 'below_floor_quote')),
  entity_table TEXT NOT NULL,
  entity_id UUID NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  approved_by UUID REFERENCES public.profiles(id),
  solo_owner_override BOOLEAN NOT NULL DEFAULT false,
  step_up_otp_verified_at TIMESTAMPTZ,
  decision_notes TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable append-only delta audit log (500 MB free-tier optimized)
CREATE TABLE public.audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_user_id UUID REFERENCES public.profiles(id),
  action TEXT NOT NULL,
  entity_table TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  batch_count INT NOT NULL DEFAULT 1,
  solo_owner_override BOOLEAN NOT NULL DEFAULT false,
  reason TEXT,
  delta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. PROCUREMENT, SUPPLIER VAULT, LANDED COST & ACCOUNTS PAYABLE
-- -----------------------------------------------------------------------------
CREATE TABLE public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_code TEXT NOT NULL UNIQUE,
  display_alias TEXT NOT NULL,
  country TEXT NOT NULL,
  default_currency TEXT NOT NULL DEFAULT 'USD' CHECK (default_currency IN ('USD', 'CNY', 'AED', 'GBP', 'NGN')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Strictly locked by RLS to owner & procurement_manager only
CREATE TABLE public.supplier_vault_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
  legal_entity_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  wechat_or_whatsapp TEXT,
  email TEXT,
  bank_wire_instructions TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number TEXT NOT NULL UNIQUE DEFAULT ('MET-PO-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_po_no')::text, 6, '0')),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'CNY', 'AED', 'GBP', 'NGN')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'in_transit', 'partially_received', 'received', 'closed', 'cancelled')),
  total_foreign_minor BIGINT NOT NULL DEFAULT 0 CHECK (total_foreign_minor >= 0),
  expected_arrival_date DATE,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  approved_by UUID REFERENCES public.profiles(id),
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. CATALOG, FX ENGINE, WAREHOUSE BINS & SERIALIZED INVENTORY
-- -----------------------------------------------------------------------------
CREATE TABLE public.fx_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ngn_per_usd_kobo BIGINT NOT NULL CHECK (ngn_per_usd_kobo > 0),
  last_rate_kobo BIGINT,
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.warehouse_bins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  bin_code TEXT NOT NULL,
  zone_type TEXT NOT NULL CHECK (zone_type IN ('vault', 'qa_bench', 'repair_bay', 'dispatch_hold', 'rma_quarantine', 'accessories_shelf')),
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, bin_code)
);

CREATE TABLE public.seal_rolls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  roll_code TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL DEFAULT 'MET-SEAL-',
  range_start BIGINT NOT NULL CHECK (range_start > 0),
  range_end BIGINT NOT NULL CHECK (range_end >= range_start),
  issued_to_staff_id UUID REFERENCES public.staff(id),
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  brand TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('smartphones', 'laptops', 'tablets', 'accessories')),
  tracking_mode TEXT NOT NULL CHECK (tracking_mode IN ('imei_serialized', 'serial_only', 'quantity_only')),
  summary TEXT NOT NULL DEFAULT '',
  diagnostic_standard TEXT NOT NULL DEFAULT '40-Point Lagos Hub QA',
  walkaround_video_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE,
  storage_label TEXT NOT NULL,
  color_label TEXT NOT NULL,
  sim_spec TEXT NOT NULL DEFAULT 'N/A' CHECK (sim_spec IN ('US Spec (eSIM Only)', 'UK / EU Spec (Physical SIM + eSIM)', 'HK / China Spec (Dual Physical SIM)', 'Global Physical SIM', 'N/A')),
  network_lock TEXT NOT NULL DEFAULT 'Factory Unlocked (FU)' CHECK (network_lock IN ('Factory Unlocked (FU)', 'Carrier Locked (Clearance)', 'Wi-Fi Only', 'N/A')),
  grade TEXT NOT NULL CHECK (grade IN ('Brand New Sealed', 'Grade A+ (Pristine)', 'Grade A (Standard Wholesale)', 'Grade B (Value Tier)', 'Grade D (As-Is / Parts-Only)')),
  packaging_type TEXT NOT NULL DEFAULT 'Device Only (Bare Handset)' CHECK (packaging_type IN ('Device Only (Bare Handset)', 'Follow-Come Box', 'Generic Box + Cable', 'Factory Sealed Retail Box')),
  pricing_mode TEXT NOT NULL DEFAULT 'fixed_ngn' CHECK (pricing_mode IN ('fixed_ngn', 'fx_usd')),
  base_usd_cents BIGINT CHECK (base_usd_cents IS NULL OR base_usd_cents >= 0),
  unit_price_kobo BIGINT NOT NULL CHECK (unit_price_kobo >= 0),
  min_floor_kobo BIGINT NOT NULL DEFAULT 0 CHECK (min_floor_kobo >= 0),
  besidebanq_discount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (besidebanq_discount_kobo >= 0),
  available_qty INT NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  is_warranty_eligible BOOLEAN NOT NULL DEFAULT true,
  is_mixed_clearance_lot BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.product_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  media_role TEXT NOT NULL CHECK (media_role IN ('studio_cover', 'hub_tray_photo', 'diagnostic_screenshot')),
  cloudinary_public_id TEXT NOT NULL,
  cloudinary_url TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.pricing_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  grade TEXT NOT NULL,
  sim_spec TEXT NOT NULL,
  tier_name TEXT NOT NULL,
  min_qty INT NOT NULL CHECK (min_qty >= 1),
  max_qty INT CHECK (max_qty IS NULL OR max_qty >= min_qty),
  discount_bps INT NOT NULL DEFAULT 0 CHECK (discount_bps >= 0 AND discount_bps <= 5000),
  fixed_unit_price_kobo BIGINT CHECK (fixed_unit_price_kobo IS NULL OR fixed_unit_price_kobo >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.po_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  expected_qty INT NOT NULL CHECK (expected_qty > 0),
  received_qty INT NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  fob_unit_foreign_minor BIGINT NOT NULL CHECK (fob_unit_foreign_minor >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.inbound_shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_ref TEXT NOT NULL UNIQUE,
  po_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  carrier_name TEXT NOT NULL,
  awb_or_bl_number TEXT,
  status TEXT NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'clearing', 'arrived_hub', 'closed')),
  estimated_freight_kobo BIGINT NOT NULL DEFAULT 0 CHECK (estimated_freight_kobo >= 0),
  estimated_customs_kobo BIGINT NOT NULL DEFAULT 0 CHECK (estimated_customs_kobo >= 0),
  arrived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.grns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_number TEXT NOT NULL UNIQUE DEFAULT ('MET-GRN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_grn_no')::text, 6, '0')),
  po_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE RESTRICT,
  inbound_shipment_id UUID REFERENCES public.inbound_shipments(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  received_by UUID NOT NULL REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'qa_complete', 'quarantined', 'closed')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.grn_discrepancies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_id UUID NOT NULL REFERENCES public.grns(id) ON DELETE CASCADE,
  po_item_id UUID REFERENCES public.po_items(id) ON DELETE SET NULL,
  discrepancy_type TEXT NOT NULL CHECK (discrepancy_type IN ('shortage', 'overage', 'wrong_spec', 'carrier_locked', 'doa_failure', 'cosmetic_downgrade')),
  qty_affected INT NOT NULL CHECK (qty_affected > 0),
  claim_amount_foreign_minor BIGINT NOT NULL DEFAULT 0 CHECK (claim_amount_foreign_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'credited', 'resolved')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.landed_cost_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inbound_shipment_id UUID NOT NULL REFERENCES public.inbound_shipments(id) ON DELETE CASCADE,
  cost_category TEXT NOT NULL CHECK (cost_category IN ('air_freight', 'sea_freight', 'customs_duty', 'clearing_agent', 'local_haulage', 'fx_wire_spread', 'demurrage', 'other')),
  phase TEXT NOT NULL CHECK (phase IN ('estimated', 'actual')),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo >= 0),
  allocation_method TEXT NOT NULL DEFAULT 'by_value' CHECK (allocation_method IN ('by_value', 'by_unit_count')),
  reference_doc TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.landed_cost_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inbound_shipment_id UUID NOT NULL REFERENCES public.inbound_shipments(id) ON DELETE CASCADE,
  total_variance_kobo BIGINT NOT NULL,
  unsold_units_adjusted INT NOT NULL DEFAULT 0,
  sold_units_posted INT NOT NULL DEFAULT 0,
  posted_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Operational serialized unit record (accessible to WMS/QA staff WITHOUT supplier cost leakage)
CREATE TABLE public.serialized_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  grn_id UUID REFERENCES public.grns(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  imei_1 TEXT UNIQUE,
  imei_2 TEXT,
  serial_no TEXT UNIQUE,
  battery_health_pct INT CHECK (battery_health_pct IS NULL OR (battery_health_pct >= 0 AND battery_health_pct <= 100)),
  battery_cycle_count INT CHECK (battery_cycle_count IS NULL OR battery_cycle_count >= 0),
  seal_id TEXT UNIQUE,
  diagnostic_tool TEXT CHECK (diagnostic_tool IS NULL OR diagnostic_tool IN ('3uTools', 'PhoneCheck', 'NSYS', 'Manual 40-Point')),
  diagnostic_passed BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'intake_qa' CHECK (status IN (
    'po_expected', 'intake_qa', 'available', 'quarantine', 'in_repair',
    'allocated', 'dispatched', 'rma_open', 'rma_received',
    'warranty_swapped', 'warranty_credited', 'rma_rejected',
    'supplier_rma_claimed', 'written_off', 'disassembled'
  )),
  replaced_by_unit_id UUID REFERENCES public.serialized_units(id) ON DELETE SET NULL,
  dispatched_at TIMESTAMPTZ,
  warranty_expires_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (imei_1 IS NOT NULL OR serial_no IS NOT NULL)
);

-- Isolated 1:1 financial cost & supplier origin table (RLS-locked to Finance, Procurement, Owner)
CREATE TABLE public.serialized_unit_costs (
  unit_id UUID PRIMARY KEY REFERENCES public.serialized_units(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  po_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  fob_usd_cents BIGINT NOT NULL DEFAULT 0 CHECK (fob_usd_cents >= 0),
  estimated_landed_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (estimated_landed_cost_kobo >= 0),
  landed_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (landed_cost_kobo >= 0),
  repair_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (repair_cost_kobo >= 0),
  warranty_replacement_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (warranty_replacement_cost_kobo >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.unit_seal_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE CASCADE,
  seal_id TEXT NOT NULL UNIQUE,
  seal_roll_id UUID REFERENCES public.seal_rolls(id) ON DELETE SET NULL,
  previous_seal_id TEXT,
  reason TEXT NOT NULL,
  applied_by UUID NOT NULL REFERENCES public.profiles(id),
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Authoritative quantity ledger for quantity_only accessories & spare parts
CREATE TABLE public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('intake', 'pick', 'return', 'repair_consume', 'disassembly_harvest', 'transfer_in', 'transfer_out', 'writeoff', 'adjustment')),
  qty_delta INT NOT NULL CHECK (qty_delta <> 0),
  reference_type TEXT,
  reference_id UUID,
  reason TEXT NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  qty INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  from_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  from_bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  to_warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  to_bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  handed_over_by UUID NOT NULL REFERENCES public.profiles(id),
  received_by UUID REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'completed', 'cancelled')),
  handed_over_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ
);

CREATE TABLE public.cycle_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  abc_class TEXT NOT NULL CHECK (abc_class IN ('A', 'B', 'C')),
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'reconciled')),
  conducted_by UUID NOT NULL REFERENCES public.profiles(id),
  reviewed_by UUID REFERENCES public.profiles(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE public.cycle_count_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_count_id UUID NOT NULL REFERENCES public.cycle_counts(id) ON DELETE CASCADE,
  scanned_identifier TEXT NOT NULL,
  matched_unit_id UUID REFERENCES public.serialized_units(id) ON DELETE SET NULL,
  expected_in_bin BOOLEAN NOT NULL DEFAULT true,
  variance_status TEXT NOT NULL CHECK (variance_status IN ('matched', 'missing', 'misplaced', 'unexpected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.inventory_writeoffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  qty INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  writeoff_cost_kobo BIGINT NOT NULL CHECK (writeoff_cost_kobo >= 0),
  reason TEXT NOT NULL,
  approval_request_id UUID REFERENCES public.approval_requests(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'rejected')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.spare_parts_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  part_sku TEXT NOT NULL UNIQUE,
  part_name TEXT NOT NULL,
  compatible_model TEXT NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  bin_id UUID REFERENCES public.warehouse_bins(id) ON DELETE SET NULL,
  qty_on_hand INT NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  unit_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_kobo >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.repair_work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (source_type IN ('intake_qa', 'dealer_rma', 'warehouse_damage')),
  diagnosis TEXT NOT NULL,
  parts_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (parts_cost_kobo >= 0),
  labor_cost_kobo BIGINT NOT NULL DEFAULT 0 CHECK (labor_cost_kobo >= 0),
  old_variant_id UUID NOT NULL REFERENCES public.product_variants(id),
  new_variant_id UUID REFERENCES public.product_variants(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'qa_pending', 'completed', 'ber_disassembly')),
  technician_id UUID NOT NULL REFERENCES public.profiles(id),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.disassembly_work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  harvested_parts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  recovered_value_kobo BIGINT NOT NULL DEFAULT 0 CHECK (recovered_value_kobo >= 0),
  net_writeoff_kobo BIGINT NOT NULL DEFAULT 0 CHECK (net_writeoff_kobo >= 0),
  technician_id UUID NOT NULL REFERENCES public.profiles(id),
  approved_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Supplier AP Subledger
CREATE TABLE public.supplier_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  po_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'CNY', 'AED', 'GBP', 'NGN')),
  amount_foreign_minor BIGINT NOT NULL CHECK (amount_foreign_minor > 0),
  amount_ngn_kobo BIGINT NOT NULL CHECK (amount_ngn_kobo > 0),
  realized_fx_rate NUMERIC(14, 4) NOT NULL CHECK (realized_fx_rate > 0),
  wire_reference TEXT NOT NULL UNIQUE,
  paid_at TIMESTAMPTZ NOT NULL,
  recorded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.supplier_credit_memos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  source_grn_discrepancy_id UUID REFERENCES public.grn_discrepancies(id) ON DELETE SET NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'CNY', 'AED', 'GBP', 'NGN')),
  amount_foreign_minor BIGINT NOT NULL CHECK (amount_foreign_minor > 0),
  remaining_foreign_minor BIGINT NOT NULL CHECK (remaining_foreign_minor >= 0),
  applied_to_po_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_applied', 'applied', 'void')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.supplier_rmas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  grn_id UUID REFERENCES public.grns(id) ON DELETE SET NULL,
  po_id UUID REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  claim_amount_foreign_minor BIGINT NOT NULL DEFAULT 0 CHECK (claim_amount_foreign_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'opened' CHECK (status IN ('opened', 'shipped_to_supplier', 'credited', 'replaced', 'denied')),
  credit_memo_id UUID REFERENCES public.supplier_credit_memos(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. B2B CRM, QUOTES, ORDERS, SHIPMENTS & LOGISTICS
-- -----------------------------------------------------------------------------
CREATE TABLE public.sales_reps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL UNIQUE REFERENCES public.staff(id) ON DELETE CASCADE,
  rep_code TEXT NOT NULL UNIQUE,
  commission_margin_bps INT NOT NULL DEFAULT 0 CHECK (commission_margin_bps >= 0 AND commission_margin_bps <= 3000),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.organizations
  ADD CONSTRAINT fk_org_sales_rep
  FOREIGN KEY (assigned_sales_rep_id) REFERENCES public.sales_reps(id) ON DELETE SET NULL;

CREATE TABLE public.stock_demand_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  requested_model_text TEXT NOT NULL,
  sim_spec TEXT,
  grade TEXT,
  requested_qty INT NOT NULL CHECK (requested_qty > 0),
  contact_phone_or_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'planned_in_po', 'notified', 'fulfilled', 'closed')),
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number TEXT NOT NULL UNIQUE DEFAULT ('MET-QTE-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_quote_no')::text, 6, '0')),
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  sales_rep_id UUID REFERENCES public.sales_reps(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'counter_requested', 'approved', 'converted_to_order', 'expired', 'declined')),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal_kobo BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_kobo >= 0),
  vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  total_kobo BIGINT NOT NULL DEFAULT 0 CHECK (total_kobo >= 0),
  requires_floor_override BOOLEAN NOT NULL DEFAULT false,
  floor_override_approved_by UUID REFERENCES public.profiles(id),
  valid_until TIMESTAMPTZ NOT NULL,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.proforma_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pfi_number TEXT NOT NULL UNIQUE DEFAULT ('MET-PFI-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_pfi_no')::text, 6, '0')),
  buyer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  buyer_name TEXT NOT NULL,
  items_snapshot_json JSONB NOT NULL,
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo >= 0),
  vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  total_kobo BIGINT NOT NULL CHECK (total_kobo >= 0),
  valid_until TIMESTAMPTZ NOT NULL,
  converted_order_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.shipping_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_code TEXT NOT NULL UNIQUE,
  zone_name TEXT NOT NULL,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('hub_pickup', 'lagos_bonded_delivery', 'interstate_buyer_risk', 'interstate_insured')),
  flat_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (flat_fee_kobo >= 0),
  insurance_bps INT NOT NULL DEFAULT 0 CHECK (insurance_bps >= 0 AND insurance_bps <= 1000),
  estimated_transit_label TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE DEFAULT ('MET-ORD-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_order_no')::text, 6, '0')),
  idempotency_key TEXT NOT NULL UNIQUE,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  sales_rep_id UUID REFERENCES public.sales_reps(id) ON DELETE SET NULL,
  quote_id UUID REFERENCES public.quotes(id) ON DELETE SET NULL,
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo >= 0),
  shipping_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee_kobo >= 0),
  vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  store_credit_applied_kobo BIGINT NOT NULL DEFAULT 0 CHECK (store_credit_applied_kobo >= 0),
  total_kobo BIGINT NOT NULL CHECK (total_kobo >= 0),
  paid_kobo BIGINT NOT NULL DEFAULT 0 CHECK (paid_kobo >= 0),
  delivery_risk_mode TEXT NOT NULL CHECK (delivery_risk_mode IN ('lagos_bonded_delivery', 'hub_pickup', 'interstate_buyer_risk', 'interstate_insured')),
  unboxing_video_policy_accepted_at TIMESTAMPTZ NOT NULL,
  delivery_address TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN (
    'awaiting_payment', 'payment_review', 'partially_paid', 'paid',
    'partially_fulfilled', 'fulfilled', 'expired', 'cancelled', 'disputed'
  )),
  hold_expires_at TIMESTAMPTZ,
  hold_priority_granted BOOLEAN NOT NULL DEFAULT true,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  sku_snapshot TEXT NOT NULL,
  title_snapshot TEXT NOT NULL,
  spec_snapshot TEXT NOT NULL,
  qty INT NOT NULL CHECK (qty > 0),
  picked_qty INT NOT NULL DEFAULT 0 CHECK (picked_qty >= 0),
  unit_price_kobo BIGINT NOT NULL CHECK (unit_price_kobo >= 0),
  line_total_kobo BIGINT NOT NULL CHECK (line_total_kobo >= 0),
  tier_applied TEXT NOT NULL DEFAULT 'Standard',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_number TEXT NOT NULL UNIQUE DEFAULT ('MET-SHP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_shipment_no')::text, 6, '0')),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE RESTRICT,
  fulfillment_type TEXT NOT NULL CHECK (fulfillment_type IN ('hub_pickup', 'lagos_dispatch', 'interstate_cargo')),
  carrier_name TEXT,
  waybill_number TEXT,
  authorized_pickup_rep_id UUID REFERENCES public.authorized_pickup_reps(id) ON DELETE SET NULL,
  pickup_pin_hash TEXT,
  pickup_pin_verified_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'picking' CHECK (status IN ('picking', 'packed', 'dispatched', 'ready_for_pickup', 'delivered', 'delivery_exception')),
  dispatched_by UUID REFERENCES public.profiles(id),
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.shipment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES public.order_items(id) ON DELETE RESTRICT,
  unit_id UUID UNIQUE REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  qty INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  picked_by UUID NOT NULL REFERENCES public.profiles(id),
  picked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.packing_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES public.shipments(id) ON DELETE CASCADE,
  cloudinary_public_id TEXT NOT NULL,
  cloudinary_resource_type TEXT NOT NULL DEFAULT 'image' CHECK (cloudinary_resource_type IN ('image', 'video')),
  original_filename TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.cogs_variance_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_id UUID NOT NULL REFERENCES public.landed_cost_adjustments(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  variance_kobo BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.commission_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_rep_id UUID NOT NULL REFERENCES public.sales_reps(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  gross_margin_kobo BIGINT NOT NULL,
  commission_kobo BIGINT NOT NULL CHECK (commission_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued', 'eligible', 'paid', 'clawed_back')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. PAYMENTS, NRS INVOICING, CREDIT NOTES, WARRANTY & NOTIFICATIONS
-- -----------------------------------------------------------------------------
CREATE TABLE public.payment_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  channel_code TEXT NOT NULL DEFAULT 'corporate_bank_transfer' CHECK (channel_code IN ('corporate_bank_transfer', 'paystack_dva', 'monnify_dynamic', 'besidebanq_direct')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_live_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.payment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id),
  payment_account_id UUID REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  sender_bank TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  transfer_session_id TEXT NOT NULL UNIQUE,
  cloudinary_public_id TEXT NOT NULL,
  cloudinary_resource_type TEXT NOT NULL DEFAULT 'image' CHECK (cloudinary_resource_type IN ('image', 'raw')),
  original_filename TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'confirmed', 'rejected')),
  review_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('corporate_bank', 'paystack_dva', 'monnify', 'besidebanq')),
  provider_event_id TEXT NOT NULL UNIQUE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo >= 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable NRS / Nigeria Tax Act 2025 Sequential VAT Invoices (6-year statutory retention)
CREATE TABLE public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE DEFAULT ('MET-INV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_invoice_no')::text, 6, '0')),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  buyer_legal_name TEXT NOT NULL,
  buyer_address TEXT,
  buyer_tin TEXT,
  supplier_legal_name TEXT NOT NULL,
  supplier_cac TEXT,
  supplier_tin TEXT,
  date_of_supply DATE NOT NULL DEFAULT CURRENT_DATE,
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo >= 0),
  vat_rate_bps INT NOT NULL DEFAULT 750 CHECK (vat_rate_bps IN (0, 750)),
  vat_kobo BIGINT NOT NULL DEFAULT 0 CHECK (vat_kobo >= 0),
  total_kobo BIGINT NOT NULL CHECK (total_kobo >= 0),
  nrs_irn TEXT,
  nrs_qr_payload TEXT,
  nrs_status TEXT NOT NULL DEFAULT 'not_submitted' CHECK (nrs_status IN ('not_submitted', 'pending', 'cleared', 'rejected')),
  ubl_payload JSONB,
  cloudinary_public_id TEXT,
  cloudinary_resource_type TEXT DEFAULT 'raw',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Immutable Sequential Fiscal VAT Credit Notes (reversing VAT cleanly for short-picks/returns)
CREATE TABLE public.fiscal_credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number TEXT NOT NULL UNIQUE DEFAULT ('MET-CN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_credit_note_no')::text, 6, '0')),
  original_invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  subtotal_reversal_kobo BIGINT NOT NULL CHECK (subtotal_reversal_kobo >= 0),
  vat_reversal_kobo BIGINT NOT NULL DEFAULT 0 CHECK (vat_reversal_kobo >= 0),
  total_reversal_kobo BIGINT NOT NULL CHECK (total_reversal_kobo >= 0),
  nrs_irn TEXT,
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_submission_id UUID REFERENCES public.payment_submissions(id) ON DELETE SET NULL,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  cloudinary_public_id TEXT,
  cloudinary_resource_type TEXT DEFAULT 'raw',
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Single-merchant closed-loop store credit notes (non-withdrawable; pure electronics distributor)
CREATE TABLE public.store_credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  source_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  fiscal_credit_note_id UUID REFERENCES public.fiscal_credit_notes(id) ON DELETE SET NULL,
  original_kobo BIGINT NOT NULL CHECK (original_kobo > 0),
  remaining_kobo BIGINT NOT NULL CHECK (remaining_kobo >= 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'void')),
  issued_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.sample_vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sample_order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  rebate_kobo BIGINT NOT NULL CHECK (rebate_kobo > 0),
  min_bulk_units INT NOT NULL DEFAULT 5 CHECK (min_bulk_units >= 2),
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.warranty_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rma_number TEXT NOT NULL UNIQUE DEFAULT ('MET-RMA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.seq_rma_no')::text, 6, '0')),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  unit_id UUID NOT NULL REFERENCES public.serialized_units(id) ON DELETE RESTRICT,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  issue_description TEXT NOT NULL,
  cloudinary_public_id TEXT,
  cloudinary_resource_type TEXT DEFAULT 'image' CHECK (cloudinary_resource_type IN ('image', 'video')),
  original_filename TEXT,
  seal_intact_verified BOOLEAN,
  no_physical_or_liquid_damage_verified BOOLEAN,
  activation_lock_off_verified BOOLEAN,
  imei_manifest_matched BOOLEAN,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN (
    'submitted', 'qa_review', 'awaiting_return_unit', 'unit_inspected',
    'approved_swap', 'replacement_dispatched', 'approved_credit', 'credit_issued', 'rejected_with_reason'
  )),
  replacement_unit_id UUID REFERENCES public.serialized_units(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  inspected_by UUID REFERENCES public.profiles(id),
  inspected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('order', 'payment', 'shipment', 'warranty', 'quote', 'stock_alert', 'governance')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_path TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.notification_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email_resend', 'email_brevo', 'in_app')),
  template_key TEXT NOT NULL,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed')),
  provider_message_id TEXT,
  error_detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. PERFORMANCE & RLS PREDICATE INDEXES
-- -----------------------------------------------------------------------------
CREATE INDEX idx_org_owner ON public.organizations (owner_user_id);
CREATE INDEX idx_org_members_user_active ON public.organization_members (user_id, organization_id) WHERE is_active = true;
CREATE INDEX idx_pickup_reps_org ON public.authorized_pickup_reps (organization_id) WHERE is_active = true;
CREATE INDEX idx_kyb_org ON public.kyb_submissions (organization_id, status);
CREATE INDEX idx_staff_user_active ON public.staff (user_id) WHERE is_active = true;
CREATE INDEX idx_staff_roles_staff ON public.staff_roles (staff_id, role_code);
CREATE INDEX idx_variants_product_active ON public.product_variants (product_id) WHERE is_active = true;
CREATE INDEX idx_units_variant_status ON public.serialized_units (variant_id, status);
CREATE INDEX idx_units_grn ON public.serialized_units (grn_id);
CREATE INDEX idx_units_bin ON public.serialized_units (bin_id);
CREATE INDEX idx_inv_movements_variant ON public.inventory_movements (variant_id, created_at DESC);
CREATE INDEX idx_orders_buyer ON public.orders (buyer_user_id, created_at DESC);
CREATE INDEX idx_orders_org ON public.orders (organization_id, created_at DESC);
CREATE INDEX idx_orders_active_holds ON public.orders (status, hold_expires_at) WHERE status IN ('awaiting_payment', 'partially_paid');
CREATE INDEX idx_order_items_order ON public.order_items (order_id);
CREATE INDEX idx_order_items_variant ON public.order_items (variant_id);
CREATE INDEX idx_shipments_order ON public.shipments (order_id);
CREATE INDEX idx_payment_subs_order ON public.payment_submissions (order_id, status);
CREATE INDEX idx_warranty_buyer ON public.warranty_claims (buyer_user_id, status);
CREATE INDEX idx_notifications_user_unread ON public.notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_audit_log_created ON public.audit_log (created_at DESC);
CREATE INDEX idx_demand_requests_status ON public.stock_demand_requests (status, created_at DESC);
