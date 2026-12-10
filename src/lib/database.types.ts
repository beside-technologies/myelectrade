export type AccountType = 'dealer' | 'corporate' | 'individual';
export type KybStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type GovernanceMode = 'solo_owner_mode' | 'dual_control_mode';
export type VatMode = 'standard_7_5' | 'small_company_exempt';

export type StaffRoleCode =
  | 'owner'
  | 'branch_manager'
  | 'procurement_manager'
  | 'finance_controller'
  | 'ops_catalog_manager'
  | 'marketing_growth_manager'
  | 'customer_support_rep'
  | 'warehouse_supervisor'
  | 'dispatch_logistics_officer'
  | 'qa_repair_tech'
  | 'auditor_readonly';

export type TrackingMode = 'imei_serialized' | 'serial_only' | 'quantity_only';
export type ProductCategory = 'smartphones' | 'laptops' | 'tablets' | 'accessories';

export type SimSpec =
  | 'US Spec (eSIM Only)'
  | 'UK / EU Spec (Physical SIM + eSIM)'
  | 'HK / China Spec (Dual Physical SIM)'
  | 'Global Physical SIM'
  | 'N/A';

export type NetworkLock =
  | 'Factory Unlocked (FU)'
  | 'Carrier Locked (Clearance)'
  | 'Wi-Fi Only'
  | 'N/A';

export type DeviceGrade =
  | 'Brand New Sealed'
  | 'Grade A+ (Pristine)'
  | 'Grade A (Standard Wholesale)'
  | 'Grade B (Value Tier)'
  | 'Grade D (As-Is / Parts-Only)';

export type DeliveryRiskMode =
  | 'hub_pickup'
  | 'lagos_bonded_delivery'
  | 'interstate_buyer_risk'
  | 'interstate_insured';

export type OrderStatus =
  | 'awaiting_payment'
  | 'payment_review'
  | 'partially_paid'
  | 'paid'
  | 'partially_fulfilled'
  | 'fulfilled'
  | 'expired'
  | 'cancelled'
  | 'disputed';

export type SerializedUnitStatus =
  | 'po_expected'
  | 'intake_qa'
  | 'available'
  | 'quarantine'
  | 'in_repair'
  | 'allocated'
  | 'dispatched'
  | 'rma_open'
  | 'rma_received'
  | 'warranty_swapped'
  | 'warranty_credited'
  | 'rma_rejected'
  | 'supplier_rma_claimed'
  | 'written_off'
  | 'disassembled';

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  whatsapp_phone: string | null;
  city: string | null;
  state: string | null;
  account_type: AccountType;
  max_open_unpaid_orders: number;
  max_hold_units: number;
  hold_priority_suspended_until: string | null;
  onboarding_completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationRow {
  id: string;
  owner_user_id: string;
  legal_name: string;
  trading_name: string | null;
  cac_number: string | null;
  tin: string | null;
  business_address: string | null;
  city: string | null;
  state: string | null;
  kyb_status: KybStatus;
  avg_reorder_interval_days: number | null;
  last_order_at: string | null;
  created_at: string;
}

export interface StaffRow {
  id: string;
  user_id: string;
  staff_code: string;
  job_title: string;
  is_active: boolean;
  mfa_enforced: boolean;
}

export interface ProductRow {
  id: string;
  slug: string;
  title: string;
  brand: string;
  category: ProductCategory;
  tracking_mode: TrackingMode;
  summary: string;
  diagnostic_standard: string;
  walkaround_video_url: string | null;
  is_published: boolean;
  created_at: string;
}

export interface ProductVariantRow {
  id: string;
  product_id: string;
  sku: string;
  storage_label: string;
  color_label: string;
  sim_spec: SimSpec;
  network_lock: NetworkLock;
  grade: DeviceGrade;
  packaging_type: string;
  unit_price_kobo: number;
  available_qty: number;
  is_warranty_eligible: boolean;
  is_mixed_clearance_lot: boolean;
  is_active: boolean;
}

// Isolated RLS-locked pricing metadata (never fetched on public storefront)
export interface ProductVariantInternalPricingRow {
  variant_id: string;
  pricing_mode: 'fixed_ngn' | 'fx_usd';
  base_usd_cents: number | null;
  min_floor_kobo: number;
  besidebanq_discount_kobo?: number;
}

export interface ProductMediaRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  media_role: 'studio_cover' | 'hub_tray_photo' | 'diagnostic_screenshot';
  cloudinary_public_id: string;
  cloudinary_url: string;
  sort_order: number;
}

export interface PricingTierRow {
  id: string;
  product_id: string;
  grade: string;
  sim_spec: string;
  tier_name: string;
  min_qty: number;
  max_qty: number | null;
  discount_bps: number;
  fixed_unit_price_kobo: number | null;
}

export interface OrderRow {
  id: string;
  order_number: string;
  buyer_user_id: string;
  organization_id: string | null;
  subtotal_kobo: number;
  shipping_fee_kobo: number;
  vat_kobo: number;
  store_credit_applied_kobo: number;
  total_kobo: number;
  paid_kobo: number;
  delivery_risk_mode: DeliveryRiskMode;
  delivery_address: string | null;
  status: OrderStatus;
  hold_expires_at: string | null;
  hold_priority_granted: boolean;
  paid_at: string | null;
  created_at: string;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  variant_id: string;
  sku_snapshot: string;
  title_snapshot: string;
  spec_snapshot: string;
  qty: number;
  picked_qty: number;
  unit_price_kobo: number;
  line_total_kobo: number;
  tier_applied: string;
}

export interface PaymentAccountRow {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  currency: 'NGN';
  channel_code: string;
  is_active: boolean;
  is_live_enabled: boolean;
}

export interface PaymentSubmissionRow {
  id: string;
  order_id: string;
  sender_bank: string;
  sender_name: string;
  amount_kobo: number;
  transfer_session_id: string;
  original_filename: string;
  status: 'pending_review' | 'confirmed' | 'rejected';
  review_notes: string | null;
  created_at: string;
}
