import type { GovernanceMode, StaffRoleCode } from './database.types.ts';

export interface RoleTemplateSpec {
  code: StaffRoleCode;
  label: string;
  description: string;
  bestFor: string;
  canAccessPages: readonly string[];
  keyResponsibilities: readonly string[];
  restrictions: readonly string[];
  permissions: readonly string[];
}

export const ROLE_TEMPLATES: Record<StaffRoleCode, RoleTemplateSpec> = {
  owner: {
    code: 'owner',
    label: 'Owner / Managing Director',
    description:
      'Complete system ownership across all hubs, bank accounts, supplier contacts, FX pricing, staff permissions, and company tax settings.',
    bestFor: 'Founder or Managing Director with full business authority.',
    canAccessPages: [
      'Overview',
      'Accounting & Analytics (Full P&L, VAT, OPEX & Valuation)',
      'Marketing & Broadcasts',
      'Catalog & Pricing',
      'Procurement & Intake',
      'Warehouse & Dispatch',
      'Orders & Billing',
      'Clients & Warranty',
      'Support Inbox',
      'Staff, Warehouses & Settings',
    ],
    keyResponsibilities: [
      'Add or deactivate staff, assign roles, and open new warehouse locations',
      'Configure corporate bank settlement accounts, FX rates, and VAT/tax settings',
      'Approve sensitive governance actions, supplier vault details, and full P&L',
    ],
    restrictions: [
      'Last active Owner account is protected against accidental self-lockout',
    ],
    permissions: ['*'],
  },
  branch_manager: {
    code: 'branch_manager',
    label: 'Branch / Hub Manager',
    description:
      'Runs a city hub (such as Lagos, Abuja, or Port Harcourt) end-to-end across local inventory, picking, dispatch, CAC verification, order holds, and client support.',
    bestFor: 'Regional manager overseeing day-to-day sales desk and warehouse operations at one or more hubs.',
    canAccessPages: [
      'Overview',
      'Catalog & Pricing (Read-Only)',
      'Procurement & Intake (Barcode Scanner Only)',
      'Warehouse & Dispatch',
      'Orders & Billing (Order Hold Desk)',
      'Clients & Warranty (KYB, Clients & Restock)',
      'Support Inbox',
    ],
    keyResponsibilities: [
      'Supervise local hub bins, stock intake, IMEI picking, pickup PINs, cargo dispatch, and inter-hub transfers',
      'Verify buyer CAC business documents, adjust client hold limits, extend unpaid order holds, and answer escalations',
      'Coordinate B2B quotes and buyer restock requests for their hub',
    ],
    restrictions: [
      'Supplier contacts and landed unit purchase costs are strictly hidden at the database level',
      'Segregation of Duties: cannot confirm buyer bank transfers or approve inventory write-offs',
      'Cannot alter global product prices, Master FX rate, corporate bank accounts, or staff roles',
    ],
    permissions: [
      'wms:bin:manage',
      'wms:grn:write',
      'wms:inventory:read',
      'wms:inventory:write',
      'wms:order:pick_pack',
      'wms:dispatch:handover',
      'wms:cycle_count:execute',
      'orders:order:read',
      'orders:order:write',
      'crm:dealer:read',
      'crm:dealer:write',
      'crm:kyb:review',
      'crm:quote:read',
      'crm:quote:write',
      'crm:support:reply',
      'catalog:product:read',
    ],
  },
  ops_catalog_manager: {
    code: 'ops_catalog_manager',
    label: 'Operations & Catalog Manager',
    description:
      'Runs daily storefront merchandising, product photos, bulk pricing tiers, shipping rates, CAC/KYB verification, client accounts, stock broadcasts, and support chat.',
    bestFor: 'Storefront merchandising lead, wholesale desk manager, or e-commerce operations lead.',
    canAccessPages: [
      'Overview',
      'Marketing & Broadcasts',
      'Catalog & Pricing',
      'Orders & Billing (Order Hold Desk)',
      'Clients & Warranty (KYB, Clients & Restock)',
      'Support Inbox',
      'Accounting & Expenses (Sales & Buyers + Expense Requests Only)',
    ],
    keyResponsibilities: [
      'Create products, upload Cloudinary photos, publish/unpublish listings, and manage volume tiers and shipping rates',
      'Approve or reject buyer CAC business verification documents and manage client hold limits',
      'Extend unpaid order holds when bank alerts delay, send stock broadcasts, and reply to buyer messages',
    ],
    restrictions: [
      'Supplier contacts and landed unit costs are completely hidden at the database level',
      'Cannot confirm bank transfers or issue VAT credit notes',
      'Cannot alter Master USD/NGN FX rate, corporate bank accounts, or staff roles',
    ],
    permissions: [
      'catalog:product:read',
      'catalog:product:write',
      'catalog:pricing:write',
      'orders:order:read',
      'orders:order:write',
      'crm:dealer:read',
      'crm:dealer:write',
      'crm:kyb:review',
      'crm:quote:read',
      'crm:quote:write',
      'crm:support:reply',
      'crm:marketing:manage',
      'wms:inventory:read',
    ],
  },
  marketing_growth_manager: {
    code: 'marketing_growth_manager',
    label: 'Marketing & Growth Manager',
    description:
      'Runs stock-arrival broadcasts, manages smart buyer segments (VIP, Verified, Dormant, Waitlist), creates wholesale promo codes, and tracks campaign ROI.',
    bestFor: 'Growth lead, digital marketer, or dealer retention manager driving rapid container sell-through.',
    canAccessPages: [
      'Overview',
      'Marketing & Broadcasts',
      'Catalog & Pricing (Read-Only Stock Check)',
      'Clients & Warranty (View Clients, Scores & Restock Requests)',
      'Accounting & Expenses (Sales & Buyers + Expense Requests Only)',
    ],
    keyResponsibilities: [
      'Create and test-send branded container-arrival and price-drop broadcasts via mail.myelectrade.com and in-app alerts',
      'Target smart buyer segments (VIP high-spend, CAC-verified resellers, dormant 30+ day accounts, and restock waitlists)',
      'Manage expiring wholesale promo codes and analyze open, click, bounce, and campaign ROI metrics',
    ],
    restrictions: [
      'Supplier contacts, unit landed costs, P&L profit figures, and VAT ledgers are strictly hidden',
      'Cannot edit product prices, approve CAC documents, confirm bank transfers, or pick physical stock',
      'Cannot edit corporate settlement bank accounts or assign staff roles',
    ],
    permissions: [
      'crm:marketing:manage',
      'crm:dealer:read',
      'catalog:product:read',
      'orders:order:read',
    ],
  },
  customer_support_rep: {
    code: 'customer_support_rep',
    label: 'Customer Support & Sales Rep',
    description:
      'Front-line client representative who answers chats, sends B2B quotes, checks live stock and order statuses, and handles customer follow-ups safely.',
    bestFor: 'Customer service agent, WhatsApp/chat desk rep, or junior wholesale sales representative.',
    canAccessPages: [
      'Overview',
      'Catalog & Pricing (Read-Only Stock Check)',
      'Orders & Billing (View Order Status Only)',
      'Clients & Warranty (View Clients & Restock Requests)',
      'Support Inbox (Full Chat & Media Replies)',
    ],
    keyResponsibilities: [
      'Reply to buyer inquiries in Support Inbox with photos, videos, or PDFs and initiate proactive client outreach',
      'Look up live stock availability, order payment status, and waybill tracking to keep buyers updated',
      'Prepare B2B price quotes and monitor buyer restock requests',
    ],
    restrictions: [
      'Cannot change product prices, stock counts, or publish/unpublish listings',
      'Cannot approve/reject CAC verification documents, alter buyer hold caps, or cancel orders',
      'Cannot confirm bank transfers, pick physical stock, or view supplier contacts and purchase costs',
    ],
    permissions: [
      'crm:support:reply',
      'crm:dealer:read',
      'crm:quote:read',
      'crm:quote:write',
      'orders:order:read',
      'catalog:product:read',
    ],
  },
  finance_controller: {
    code: 'finance_controller',
    label: 'Finance Controller',
    description:
      'Verifies incoming buyer bank transfers, issues VAT invoices and credit notes, tracks supplier payments, and audits exact per-device profit.',
    bestFor: 'Accountant or finance officer verifying NIP bank alerts and handling tax compliance.',
    canAccessPages: [
      'Overview',
      'Accounting & Analytics (Full P&L, VAT, OPEX & AP)',
      'Orders & Billing',
      'Support Inbox (Payment Replies)',
      'Staff, Warehouses & Settings (Audit Log)',
    ],
    keyResponsibilities: [
      'Verify or decline buyer bank transfer receipts and unlock orders for warehouse picking',
      'Export NRS VAT registers, issue sequential VAT credit notes, and record supplier wire payments',
      'Approve inventory write-offs and second-person Maker-Checker approvals',
    ],
    restrictions: [
      'Segregation of Duties: cannot be combined with Warehouse, Branch Manager, or Dispatch roles (cannot physically release devices)',
      'Cannot edit corporate settlement bank accounts or assign staff roles',
      'Cannot access confidential supplier vault contact phone/WeChat details',
    ],
    permissions: [
      'finance:payment:confirm',
      'finance:invoice:read',
      'finance:credit_note:issue',
      'finance:ap:read',
      'finance:ap:write',
      'finance:cogs_pnl:read',
      'finance:cogs_pnl:write',
      'orders:order:read',
      'procurement:po:read',
      'catalog:fx:read',
      'wms:writeoff:approve',
      'security:approvals:decide',
      'security:audit:read',
      'crm:support:reply',
    ],
  },
  procurement_manager: {
    code: 'procurement_manager',
    label: 'Procurement Manager',
    description:
      'Manages confidential overseas/local suppliers, purchase orders, incoming container shipments, landed cost estimates, and supplier RMAs.',
    bestFor: 'Sourcing lead or purchasing manager dealing with Shenzhen, Dubai, US, or local wholesalers.',
    canAccessPages: [
      'Overview',
      'Catalog & Pricing (Read-Only)',
      'Procurement & Intake',
      'Warehouse & Dispatch (Stock View)',
      'Clients & Warranty (Restock Requests)',
    ],
    keyResponsibilities: [
      'Maintain confidential supplier contacts, WeChat/WhatsApp numbers, and wire instructions',
      'Create purchase orders, track inbound containers, and enter estimated landed costs',
      'Read buyer restock demand requests to plan upcoming container orders',
    ],
    restrictions: [
      'Cannot confirm buyer bank transfers or issue VAT credit notes',
      'Cannot edit corporate settlement bank accounts or manage staff roles',
      'Cannot publish storefront prices or release customer hub pickup PINs',
    ],
    permissions: [
      'procurement:supplier:read',
      'procurement:supplier:write',
      'procurement:vault:read',
      'procurement:vault:write',
      'procurement:po:read',
      'procurement:po:write',
      'catalog:product:read',
      'catalog:fx:read',
      'wms:inventory:read',
      'crm:dealer:read',
    ],
  },
  warehouse_supervisor: {
    code: 'warehouse_supervisor',
    label: 'Warehouse Supervisor',
    description:
      'Controls physical vault inventory across assigned hubs: scanning incoming IMEIs into bins, picking paid orders, transferring stock between hubs, and releasing pickup PINs.',
    bestFor: 'Hub storekeeper, vault custodian, or warehouse inventory supervisor.',
    canAccessPages: [
      'Overview',
      'Procurement & Intake (Barcode Scanner Only)',
      'Warehouse & Dispatch',
    ],
    keyResponsibilities: [
      'Scan incoming devices into warehouse bins and run inter-warehouse transfers and cycle counts',
      'Open split shipments for paid orders and scan exact IMEIs onto each order manifest',
      'Issue/verify 6-digit Hub Pickup PINs for runners and log interstate cargo waybills',
    ],
    restrictions: [
      'Supplier contacts and unit purchase costs are strictly hidden at the database level',
      'Segregation of Duties: cannot confirm payments or approve inventory shrinkage write-offs',
      'Cannot edit storefront prices, approve CAC documents, or view financial P&L',
    ],
    permissions: [
      'wms:bin:manage',
      'wms:grn:write',
      'wms:inventory:read',
      'wms:inventory:write',
      'wms:order:pick_pack',
      'wms:dispatch:handover',
      'wms:cycle_count:execute',
      'orders:order:read',
      'catalog:product:read',
    ],
  },
  dispatch_logistics_officer: {
    code: 'dispatch_logistics_officer',
    label: 'Dispatch & Counter Officer',
    description:
      'Front-counter pickup and cargo logistics clerk who verifies 6-digit runner pickup PINs, logs park waybills, and marks packed shipments handed over.',
    bestFor: 'Pickup desk attendant, dispatch coordinator, or interstate cargo handover clerk.',
    canAccessPages: [
      'Overview',
      'Warehouse & Dispatch (Pickup PIN & Waybill Handover Only)',
    ],
    keyResponsibilities: [
      'Issue and verify 6-digit one-time Pickup PINs when buyers or authorized runners collect at the hub counter',
      'Log carrier names and waybill numbers for local hub bonded delivery and interstate park cargo',
      'Mark dispatched shipments as delivered once cargo handover is confirmed',
    ],
    restrictions: [
      'Cannot add/edit vault bins, scan new stock in, transfer devices between hubs, or quarantine lots',
      'Segregation of Duties: cannot confirm buyer payments or alter order totals',
      'Supplier contacts, purchase costs, financial reports, and client CAC settings are completely hidden',
    ],
    permissions: [
      'wms:dispatch:handover',
      'orders:order:read',
    ],
  },
  qa_repair_tech: {
    code: 'qa_repair_tech',
    label: 'QA & Repair Technician',
    description:
      'Handles 40-point hardware diagnostics, battery/seal inspection, dealer warranty RMA reviews, and refurbishment work orders.',
    bestFor: 'Bench engineer, 3uTools/PhoneCheck tester, or warranty inspection technician.',
    canAccessPages: [
      'Overview',
      'Warehouse & Dispatch (Stock & Quarantine)',
      'Clients & Warranty (Warranty Claims Queue)',
    ],
    keyResponsibilities: [
      'Inspect incoming devices and release passing units from intake QA to sellable stock',
      'Inspect returned buyer warranty RMAs (seal intact, no liquid/physical damage, Activation Lock off)',
      'Approve warranty replacements/credits or decline tampered returns with inspection notes',
    ],
    restrictions: [
      'Supplier contacts and unit purchase costs are strictly hidden at the database level',
      'Cannot confirm buyer payments, change product prices, or release pickup PINs',
      'Cannot edit client account limits or access financial reports',
    ],
    permissions: [
      'qa:rma:review',
      'qa:repair:read',
      'qa:repair:write',
      'wms:inventory:read',
      'wms:inventory:write',
      'catalog:product:read',
    ],
  },
  auditor_readonly: {
    code: 'auditor_readonly',
    label: 'Auditor (Read-Only)',
    description:
      'Independent view-only oversight across the immutable audit log, staff role assignments, VAT invoices, credit notes, orders, and inventory valuation.',
    bestFor: 'External tax accountant, compliance reviewer, or silent co-investor.',
    canAccessPages: [
      'Overview',
      'Accounting & Analytics (Read-Only P&L, VAT & Valuation)',
      'Orders & Billing (View & CSV Export Only)',
      'Staff, Warehouses & Settings (Team Directory & Audit Log Only)',
    ],
    keyResponsibilities: [
      'Inspect immutable audit logs and export CSV registers for tax or internal compliance audits',
      'Review staff role assignments, issued VAT invoices, credit notes, and inventory records',
      'Verify Segregation of Duties and Maker-Checker approval trails without altering data',
    ],
    restrictions: [
      'Strictly read-only across the entire database: cannot create, edit, approve, or delete any record',
      'Cannot access confidential supplier vault contact details',
    ],
    permissions: [
      'security:audit:read',
      'security:rbac:read',
      'finance:invoice:read',
      'finance:ap:read',
      'finance:cogs_pnl:read',
      'orders:order:read',
      'wms:inventory:read',
      'procurement:po:read',
    ],
  },
};

export const ORDERED_ROLE_CODES: readonly StaffRoleCode[] = [
  'owner',
  'branch_manager',
  'ops_catalog_manager',
  'marketing_growth_manager',
  'customer_support_rep',
  'finance_controller',
  'procurement_manager',
  'warehouse_supervisor',
  'dispatch_logistics_officer',
  'qa_repair_tech',
  'auditor_readonly',
];

export function resolveEffectivePermissions(roles: StaffRoleCode[]): Set<string> {
  const perms = new Set<string>();
  for (const role of roles) {
    const template = ROLE_TEMPLATES[role];
    if (!template) continue;
    for (const p of template.permissions) {
      perms.add(p);
    }
  }
  return perms;
}

export function staffHasPermission(roles: StaffRoleCode[], permission: string): boolean {
  if (roles.includes('owner')) return true;
  return resolveEffectivePermissions(roles).has(permission);
}

export function detectIncompatibleRoleAssignment(roles: StaffRoleCode[]): string | null {
  if (roles.includes('owner')) return null;
  const perms = resolveEffectivePermissions(roles);
  if (
    (perms.has('wms:order:pick_pack') || perms.has('wms:dispatch:handover')) &&
    perms.has('finance:payment:confirm')
  ) {
    return 'Segregation of Duties conflict: a non-owner cannot hold both physical pick/dispatch handover and payment confirmation permissions.';
  }
  if (perms.has('wms:cycle_count:execute') && perms.has('wms:writeoff:approve')) {
    return 'Segregation of Duties conflict: a non-owner cannot hold both blind cycle-count execution and write-off approval permissions.';
  }
  return null;
}

export function canApproveGovernanceAction(input: {
  mode: GovernanceMode;
  createdByUserId: string;
  approverUserId: string;
  approverRoles: StaffRoleCode[];
  stepUpOtpVerified: boolean;
  reason: string;
}): { allowed: boolean; soloOwnerOverride: boolean; error?: string } {
  const isApprover =
    input.approverRoles.includes('owner') ||
    staffHasPermission(input.approverRoles, 'security:approvals:decide');

  if (!isApprover) {
    return { allowed: false, soloOwnerOverride: false, error: 'Missing security:approvals:decide permission.' };
  }

  if (input.createdByUserId !== input.approverUserId) {
    return { allowed: true, soloOwnerOverride: false };
  }

  if (input.mode === 'dual_control_mode') {
    return {
      allowed: false,
      soloOwnerOverride: false,
      error: 'Dual Control Mode is active: a second qualified approver must approve this request.',
    };
  }

  if (!input.approverRoles.includes('owner')) {
    return {
      allowed: false,
      soloOwnerOverride: false,
      error: 'Only the Owner can execute a solo_owner_mode self-approval override.',
    };
  }

  if (!input.stepUpOtpVerified || input.reason.trim().length < 8) {
    return {
      allowed: false,
      soloOwnerOverride: false,
      error: 'Solo owner override requires fresh 6-digit step-up verification and a reason (minimum 8 characters).',
    };
  }

  return { allowed: true, soloOwnerOverride: true };
}

export function canViewCostAndSupplierData(roles: StaffRoleCode[]): boolean {
  return (
    staffHasPermission(roles, 'finance:cogs_pnl:read') ||
    staffHasPermission(roles, 'procurement:po:read')
  );
}
