import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.join(process.cwd(), 'supabase', 'migrations');
const allSql = [
  '202612090001_core_erp_crm_schema.sql',
  '202612090002_rls_rbac_triggers_rpcs.sql',
  '202612090003_seed_rbac_and_defaults.sql',
  '202612090004_network_and_column_security_hardening.sql',
  '202612090005_split_anon_public_select_policies.sql',
  '202612090006_support_chat_and_kyb_alerts.sql',
  '202612090007_self_service_rbac_crm_ops.sql',
  '202612090008_multi_warehouse_locations.sql',
  '202612090009_support_dispatch_branch_roles.sql',
  '202612090010_accounting_expenses_and_analytics.sql',
  '202612090011_wht_expense_approvals_assets_sops.sql',
  '202612090012_marketing_crm_scoring_and_role.sql',
  '202612090013_moq_and_group_buy_pools.sql',
]
  .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))
  .join('\n');

const hardeningSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090004_network_and_column_security_hardening.sql'),
  'utf8'
);

const chatKybSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090006_support_chat_and_kyb_alerts.sql'),
  'utf8'
);

const selfServiceSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090007_self_service_rbac_crm_ops.sql'),
  'utf8'
);

const multiWhSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090008_multi_warehouse_locations.sql'),
  'utf8'
);

const extraRolesSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090009_support_dispatch_branch_roles.sql'),
  'utf8'
);

const accountingSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090010_accounting_expenses_and_analytics.sql'),
  'utf8'
);

const whtAssetsSopSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090011_wht_expense_approvals_assets_sops.sql'),
  'utf8'
);

const marketingSql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090012_marketing_crm_scoring_and_role.sql'),
  'utf8'
);

const groupBuySql = fs.readFileSync(
  path.join(MIGRATIONS_DIR, '202612090013_moq_and_group_buy_pools.sql'),
  'utf8'
);

describe('PostgreSQL migration security & DevTools Network-tab hardening audit', () => {
  it('enables Row-Level Security on every single public table across all migrations', () => {
    const tableMatches = Array.from(allSql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?public\.([a-z0-9_]+)/g)).map(
      (m) => m[1]
    );
    expect(tableMatches.length).toBeGreaterThanOrEqual(72);

    const missingRls = tableMatches.filter(
      (tbl) => !allSql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`)
    );
    expect(missingRls).toEqual([]);
  });

  it('never uses deprecated auth.role() in executable SQL', () => {
    const executableSql = allSql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(executableSql).not.toContain('auth.role()');
  });

  it('sets security_invoker = true on every public view', () => {
    const viewHeaders = Array.from(
      allSql.matchAll(/CREATE OR REPLACE VIEW public\.([a-z0-9_]+)[\s\S]{0,80}?AS/g)
    );
    expect(viewHeaders.length).toBeGreaterThan(0);
    for (const match of viewHeaders) {
      expect(match[0]).toContain('security_invoker = true');
    }
  });

  it('locks every SECURITY DEFINER function with SET search_path = empty string', () => {
    const executableSql = allSql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    const definerBlocks = executableSql.split('SECURITY DEFINER').slice(1);
    expect(definerBlocks.length).toBeGreaterThanOrEqual(14);
    for (const block of definerBlocks) {
      expect(block.slice(0, 80)).toContain("SET search_path = ''");
    }
  });

  it('enforces immutability on audit_log, invoices, and fiscal_credit_notes', () => {
    expect(allSql).toContain('CREATE TRIGGER trg_immutable_invoices');
    expect(allSql).toContain('CREATE TRIGGER trg_immutable_credit_notes');
    expect(allSql).toContain('CREATE TRIGGER trg_immutable_audit_log');
    expect(allSql).toContain('REVOKE UPDATE, DELETE ON public.audit_log');
  });

  it('isolates internal floor prices, pickup PIN hashes, and blocks DevTools PATCH/INSERT privilege escalation', () => {
    expect(hardeningSql).toContain('CREATE TABLE public.product_variant_internal_pricing');
    expect(hardeningSql).toContain('DROP COLUMN IF EXISTS min_floor_kobo');
    expect(hardeningSql).toContain('CREATE TABLE public.shipment_pickup_secrets');
    expect(hardeningSql).toContain('DROP COLUMN IF EXISTS pickup_pin_hash');
    expect(hardeningSql).toContain('CREATE TRIGGER trg_protect_profile_governance');
    expect(hardeningSql).toContain('CREATE TRIGGER trg_protect_org_kyb');
    expect(hardeningSql).toContain("AND status = 'pending_review'");
    expect(hardeningSql).toContain("AND status = 'submitted'");
    expect(hardeningSql).toContain("AND status = 'pending'");
  });

  it('enforces buyer vs staff sender pinning, atomic KYB review RPC, and alert triggers in Migration 0006', () => {
    expect(chatKybSql).toContain('CREATE TABLE public.support_threads');
    expect(chatKybSql).toContain('CREATE TABLE public.support_messages');
    expect(chatKybSql).toContain("AND sender_kind = 'buyer'");
    expect(chatKybSql).toContain("AND sender_kind = 'staff'");
    expect(chatKybSql).toContain('CREATE OR REPLACE FUNCTION public.review_kyb_submission');
    expect(chatKybSql).toContain('max_hold_units = GREATEST(max_hold_units, 50)');
    expect(chatKybSql).toContain('CREATE TRIGGER trg_on_support_message_inserted');
    expect(chatKybSql).toContain('CREATE TRIGGER trg_on_payment_submission_reviewed');
    expect(chatKybSql).toContain('CREATE TRIGGER trg_on_warranty_claim_reviewed');
  });

  it('provides audited self-service RBAC, client profile management, and last-owner protection in Migration 0007', () => {
    expect(selfServiceSql).toContain('CREATE POLICY profiles_update_crm_staff ON public.profiles');
    expect(selfServiceSql).toContain('CREATE OR REPLACE FUNCTION public.upsert_staff_member');
    expect(selfServiceSql).toContain('CREATE OR REPLACE FUNCTION public.manage_staff_access');
    expect(selfServiceSql).toContain('CREATE OR REPLACE FUNCTION public.admin_manage_order_exception');
    expect(selfServiceSql).toContain('LAST_OWNER_PROTECTED');
  });

  it('enforces audited multi-warehouse creation, staff scoping, and inter-hub transfers in Migration 0008', () => {
    expect(multiWhSql).toContain('CREATE POLICY warehouses_select_active_buyers ON public.warehouses');
    expect(multiWhSql).toContain('CREATE OR REPLACE FUNCTION public.create_warehouse_location');
    expect(multiWhSql).toContain('CREATE OR REPLACE FUNCTION public.manage_staff_warehouses');
    expect(multiWhSql).toContain('CREATE OR REPLACE FUNCTION public.transfer_serialized_unit');
    expect(multiWhSql).toContain('CREATE OR REPLACE FUNCTION public.receive_stock_transfer');
  });

  it('adds customer_support_rep, dispatch_logistics_officer, and branch_manager with SoD & RLS in Migration 0009', () => {
    expect(extraRolesSql).toContain("'customer_support_rep'");
    expect(extraRolesSql).toContain("'dispatch_logistics_officer'");
    expect(extraRolesSql).toContain("'branch_manager'");
    expect(extraRolesSql).toContain("'crm:support:reply'");
    expect(extraRolesSql).toContain("'wms:dispatch:handover'");
    expect(extraRolesSql).toContain('CREATE POLICY shipments_update_dispatch ON public.shipments');
  });

  it('enforces audit-proof OPEX, Input VAT, and security-invoker inventory valuation in Migration 0010', () => {
    expect(accountingSql).toContain('CREATE TABLE IF NOT EXISTS public.operating_expenses');
    expect(accountingSql).toContain('ALTER TABLE public.operating_expenses ENABLE ROW LEVEL SECURITY;');
    expect(accountingSql).toContain('REVOKE DELETE ON public.operating_expenses');
    expect(accountingSql).toContain('CREATE OR REPLACE VIEW public.v_inventory_valuation_by_hub');
    expect(accountingSql).toContain('CREATE OR REPLACE FUNCTION public.record_operating_expense');
    expect(accountingSql).toContain('CREATE OR REPLACE FUNCTION public.void_operating_expense');
    expect(accountingSql).toContain('CREATE OR REPLACE FUNCTION public.record_supplier_payment');
  });

  it('enforces WHT 2025 remittance, audited expense requests, company assets, and Role SOPs in Migration 0011', () => {
    expect(whtAssetsSopSql).toContain('CREATE OR REPLACE FUNCTION private.compute_wht_2025_bps');
    expect(whtAssetsSopSql).toContain('CREATE OR REPLACE FUNCTION public.mark_wht_remitted');
    expect(whtAssetsSopSql).toContain('CREATE TABLE IF NOT EXISTS public.expense_requests');
    expect(whtAssetsSopSql).toContain('REVOKE DELETE ON public.expense_requests');
    expect(whtAssetsSopSql).toContain('CREATE TABLE IF NOT EXISTS public.company_assets');
    expect(whtAssetsSopSql).toContain('CREATE TABLE IF NOT EXISTS public.role_sops');
    expect(whtAssetsSopSql).not.toContain('USING (true)');
  });

  it('enforces strict RLS on marketing campaigns, promo codes, CRM notes, and 11th role in Migration 0012', () => {
    expect(marketingSql).toContain("'marketing_growth_manager'");
    expect(marketingSql).toContain("'crm:marketing:manage'");
    expect(marketingSql).toContain('CREATE TABLE IF NOT EXISTS public.marketing_campaigns');
    expect(marketingSql).toContain('CREATE TABLE IF NOT EXISTS public.campaign_recipients');
    expect(marketingSql).toContain('CREATE TABLE IF NOT EXISTS public.promo_codes');
    expect(marketingSql).toContain('CREATE TABLE IF NOT EXISTS public.client_crm_notes');
    expect(marketingSql).toContain('REVOKE DELETE ON public.client_crm_notes');
    expect(marketingSql).not.toContain('USING (true)');
  });

  it('enforces 3-unit direct MOQ, RLS-locked Group Buy pools, atomic join/order RPCs, and auto-expiry in Migration 0013', () => {
    expect(groupBuySql).toContain('CREATE TABLE IF NOT EXISTS public.group_buy_pools');
    expect(groupBuySql).toContain('CREATE TABLE IF NOT EXISTS public.group_buy_members');
    expect(groupBuySql).toContain('ALTER TABLE public.group_buy_pools ENABLE ROW LEVEL SECURITY;');
    expect(groupBuySql).toContain('ALTER TABLE public.group_buy_members ENABLE ROW LEVEL SECURITY;');
    expect(groupBuySql).toContain('MINIMUM_ORDER_QTY_3');
    expect(groupBuySql).toContain('CREATE OR REPLACE FUNCTION public.start_group_buy_pool');
    expect(groupBuySql).toContain('CREATE OR REPLACE FUNCTION public.join_group_buy_pool');
    expect(groupBuySql).toContain('CREATE OR REPLACE FUNCTION public.leave_group_buy_pool');
    expect(groupBuySql).toContain('expired_group_buy_pools');
    expect(groupBuySql).not.toContain('USING (true)');
  });
});
