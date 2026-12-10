-- =============================================================================
-- MyElectrade Migration 0003: Seed Official ERP Roles, Permissions, Default Warehouse & Settings
-- =============================================================================

-- 1. Seven Official ERP Role Templates (PRD Section 9.1)
INSERT INTO public.roles (code, name, description, is_system) VALUES
  ('owner', 'Owner / Managing Director', 'Full governance control, bank accounts, supplier vault, P&L, and role management.', true),
  ('procurement_manager', 'Procurement Manager', 'Supplier vault, purchase orders, inbound shipments, landed cost estimates, and supplier RMAs.', true),
  ('finance_controller', 'Finance Controller', 'Multi-tranche payment verification, NRS invoices, fiscal credit notes, supplier AP, and Specific-ID P&L.', true),
  ('ops_catalog_manager', 'Operations & Catalog Manager', 'Catalog publishing, Cloudinary media uploads, pricing tiers, CRM quotes, and dealer support.', true),
  ('warehouse_supervisor', 'Warehouse Supervisor', 'Lagos Hub bins, USB-HID GRN intake, atomic IMEI picking, split shipments, and blind cycle counts.', true),
  ('qa_repair_tech', 'QA & Repair Technician', '40-point intake QA, warranty RMA inspections, refurbishment work orders, and parts harvesting.', true),
  ('auditor_readonly', 'External / Internal Auditor', 'Read-only access to audit log, NRS invoices, credit notes, inventory valuation, and P&L reports.', true)
ON CONFLICT (code) DO NOTHING;

-- 2. Granular Permissions (module:resource:action)
INSERT INTO public.permissions (code, module, resource, action, description) VALUES
  ('security:rbac:read', 'security', 'rbac', 'read', 'View staff accounts and role assignments'),
  ('security:rbac:manage', 'security', 'rbac', 'manage', 'Assign roles and warehouse scopes'),
  ('security:approvals:decide', 'security', 'approvals', 'decide', 'Approve or reject Maker-Checker governance requests'),
  ('security:audit:read', 'security', 'audit', 'read', 'View immutable delta audit log and notification logs'),
  ('catalog:product:read', 'catalog', 'product', 'read', 'View unpublished catalog drafts and variants'),
  ('catalog:product:write', 'catalog', 'product', 'write', 'Create and edit products, variants, and media'),
  ('catalog:pricing:write', 'catalog', 'pricing', 'write', 'Manage step-ladder pricing tiers and shipping rates'),
  ('catalog:fx:read', 'catalog', 'fx', 'read', 'View Master USD/NGN FX configuration'),
  ('catalog:fx:write', 'catalog', 'fx', 'write', 'Update Master USD/NGN FX rate with dry-run guard'),
  ('procurement:supplier:read', 'procurement', 'supplier', 'read', 'View supplier aliases and performance'),
  ('procurement:supplier:write', 'procurement', 'supplier', 'write', 'Create and edit suppliers'),
  ('procurement:vault:read', 'procurement', 'vault', 'read', 'Access confidential supplier contact vault'),
  ('procurement:vault:write', 'procurement', 'vault', 'write', 'Edit confidential supplier contacts and wire details'),
  ('procurement:po:read', 'procurement', 'po', 'read', 'View purchase orders, inbound shipments, and FOB costs'),
  ('procurement:po:write', 'procurement', 'po', 'write', 'Create and manage purchase orders and supplier RMAs'),
  ('wms:bin:manage', 'wms', 'bin', 'manage', 'Create and edit warehouse bins and zones'),
  ('wms:grn:write', 'wms', 'grn', 'write', 'Receive GRNs via barcode scanner or CSV'),
  ('wms:inventory:read', 'wms', 'inventory', 'read', 'View serialized unit statuses, bins, and movements'),
  ('wms:inventory:write', 'wms', 'inventory', 'write', 'Update serialized unit bins, transfers, and lot quarantine'),
  ('wms:order:pick_pack', 'wms', 'order', 'pick_pack', 'Pick IMEIs, pack shipments, and verify pickup PINs'),
  ('wms:cycle_count:execute', 'wms', 'cycle_count', 'execute', 'Execute blind ABC warehouse cycle counts'),
  ('wms:writeoff:approve', 'wms', 'writeoff', 'approve', 'Approve inventory shrinkage write-offs'),
  ('qa:rma:review', 'qa', 'rma', 'review', 'Inspect dealer warranty RMAs and verify Activation Lock OFF'),
  ('qa:repair:read', 'qa', 'repair', 'read', 'View repair work orders and spare parts'),
  ('qa:repair:write', 'qa', 'repair', 'write', 'Execute refurbishment work orders and SKU re-grading'),
  ('orders:order:read', 'orders', 'order', 'read', 'View wholesale customer orders and shipments'),
  ('orders:order:write', 'orders', 'order', 'write', 'Manage customer order lifecycle'),
  ('crm:dealer:read', 'crm', 'dealer', 'read', 'View dealer organizations, waitlists, and churn radar'),
  ('crm:dealer:write', 'crm', 'dealer', 'write', 'Manage dealer organizations and demand waitlist outreach'),
  ('crm:kyb:review', 'crm', 'kyb', 'review', 'Approve or reject dealer KYB documents'),
  ('crm:quote:read', 'crm', 'quote', 'read', 'View negotiated B2B quotes'),
  ('crm:quote:write', 'crm', 'quote', 'write', 'Create and send negotiated B2B quotes'),
  ('finance:payment:confirm', 'finance', 'payment', 'confirm', 'Verify bank transfer tranches and issue receipts'),
  ('finance:invoice:read', 'finance', 'invoice', 'read', 'View NRS invoices, credit notes, and receipts'),
  ('finance:credit_note:issue', 'finance', 'credit_note', 'issue', 'Issue sequential Fiscal VAT Credit Notes and store credits'),
  ('finance:ap:read', 'finance', 'ap', 'read', 'View supplier accounts payable subledger'),
  ('finance:ap:write', 'finance', 'ap', 'write', 'Record supplier wire payments and apply credit memos'),
  ('finance:cogs_pnl:read', 'finance', 'cogs_pnl', 'read', 'View landed costs, Specific-ID COGS, and container P&L'),
  ('finance:cogs_pnl:write', 'finance', 'cogs_pnl', 'write', 'Post actual landed cost adjustments and COGS variances')
ON CONFLICT (code) DO NOTHING;

-- 3. Role -> Permission Mappings (strictly respecting Incompatible Role Guard)
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'owner', code FROM public.permissions
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_code, permission_code) VALUES
  ('procurement_manager', 'procurement:supplier:read'),
  ('procurement_manager', 'procurement:supplier:write'),
  ('procurement_manager', 'procurement:vault:read'),
  ('procurement_manager', 'procurement:vault:write'),
  ('procurement_manager', 'procurement:po:read'),
  ('procurement_manager', 'procurement:po:write'),
  ('procurement_manager', 'catalog:product:read'),
  ('procurement_manager', 'catalog:fx:read'),
  ('procurement_manager', 'wms:inventory:read'),
  ('procurement_manager', 'crm:dealer:read'),

  ('finance_controller', 'finance:payment:confirm'),
  ('finance_controller', 'finance:invoice:read'),
  ('finance_controller', 'finance:credit_note:issue'),
  ('finance_controller', 'finance:ap:read'),
  ('finance_controller', 'finance:ap:write'),
  ('finance_controller', 'finance:cogs_pnl:read'),
  ('finance_controller', 'finance:cogs_pnl:write'),
  ('finance_controller', 'orders:order:read'),
  ('finance_controller', 'procurement:po:read'),
  ('finance_controller', 'catalog:fx:read'),
  ('finance_controller', 'wms:writeoff:approve'),
  ('finance_controller', 'security:approvals:decide'),
  ('finance_controller', 'security:audit:read'),

  ('ops_catalog_manager', 'catalog:product:read'),
  ('ops_catalog_manager', 'catalog:product:write'),
  ('ops_catalog_manager', 'catalog:pricing:write'),
  ('ops_catalog_manager', 'orders:order:read'),
  ('ops_catalog_manager', 'orders:order:write'),
  ('ops_catalog_manager', 'crm:dealer:read'),
  ('ops_catalog_manager', 'crm:dealer:write'),
  ('ops_catalog_manager', 'crm:kyb:review'),
  ('ops_catalog_manager', 'crm:quote:read'),
  ('ops_catalog_manager', 'crm:quote:write'),
  ('ops_catalog_manager', 'wms:inventory:read'),

  ('warehouse_supervisor', 'wms:bin:manage'),
  ('warehouse_supervisor', 'wms:grn:write'),
  ('warehouse_supervisor', 'wms:inventory:read'),
  ('warehouse_supervisor', 'wms:inventory:write'),
  ('warehouse_supervisor', 'wms:order:pick_pack'),
  ('warehouse_supervisor', 'wms:cycle_count:execute'),
  ('warehouse_supervisor', 'orders:order:read'),
  ('warehouse_supervisor', 'catalog:product:read'),

  ('qa_repair_tech', 'qa:rma:review'),
  ('qa_repair_tech', 'qa:repair:read'),
  ('qa_repair_tech', 'qa:repair:write'),
  ('qa_repair_tech', 'wms:inventory:read'),
  ('qa_repair_tech', 'wms:inventory:write'),
  ('qa_repair_tech', 'catalog:product:read'),

  ('auditor_readonly', 'security:audit:read'),
  ('auditor_readonly', 'security:rbac:read'),
  ('auditor_readonly', 'finance:invoice:read'),
  ('auditor_readonly', 'finance:ap:read'),
  ('auditor_readonly', 'finance:cogs_pnl:read'),
  ('auditor_readonly', 'orders:order:read'),
  ('auditor_readonly', 'wms:inventory:read'),
  ('auditor_readonly', 'procurement:po:read')
ON CONFLICT DO NOTHING;

-- 4. Default Governance & FX Settings (Owner updates live values before publishing)
INSERT INTO public.governance_settings (id, governance_mode, vat_mode, warranty_days_grade_a_plus, warranty_days_grade_a, warranty_days_grade_b)
VALUES (1, 'solo_owner_mode', 'standard_7_5', 90, 60, 30)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.fx_settings (id, ngn_per_usd_kobo)
VALUES (1, 160000)
ON CONFLICT (id) DO NOTHING;

-- 5. Default Lagos Central Hub Warehouse & Multi-Zone Bins
INSERT INTO public.warehouses (code, name, address, city, state, is_central_hub, is_active)
VALUES ('LAG-HUB-01', 'Lagos Central Hub', 'Configure official hub street address in Governance Settings', 'Ikeja', 'Lagos', true, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.warehouse_bins (warehouse_id, bin_code, zone_type, description)
SELECT w.id, b.bin_code, b.zone_type, b.description
FROM public.warehouses w
CROSS JOIN (VALUES
  ('LAG-VAULT-A1', 'vault', 'Primary high-value smartphone vault safe'),
  ('LAG-VAULT-L1', 'vault', 'Laptop and tablet vault shelf'),
  ('LAG-QA-BENCH', 'qa_bench', '40-point diagnostic intake bench'),
  ('LAG-REPAIR-BAY', 'repair_bay', 'Refurbishment and disassembly technician bay'),
  ('LAG-DISPATCH-HOLD', 'dispatch_hold', 'Packed shipments awaiting hub pickup or cargo handover'),
  ('LAG-RMA-QUARANTINE', 'rma_quarantine', 'Isolated lot quarantine and returned RMA units'),
  ('LAG-ACC-SHELF-01', 'accessories_shelf', 'Quantity-tracked chargers, cables, and accessories')
) AS b(bin_code, zone_type, description)
WHERE w.code = 'LAG-HUB-01'
ON CONFLICT (warehouse_id, bin_code) DO NOTHING;

-- 6. Default Delivery Modes (Founder confirms rates in Admin before launch)
INSERT INTO public.shipping_rates (zone_code, zone_name, delivery_mode, flat_fee_kobo, insurance_bps, estimated_transit_label, is_active) VALUES
  ('HUB-PICKUP', 'Lagos Central Hub Pickup (PIN Verified)', 'hub_pickup', 0, 0, 'Same-day after payment confirmation', true),
  ('LAG-BONDED', 'Lagos Bonded Dispatch Rider / Van', 'lagos_bonded_delivery', 500000, 0, 'Same-day / Next business day', true),
  ('NG-INTERSTATE-STD', 'Interstate Waybill Cargo (Buyer Transit Risk)', 'interstate_buyer_risk', 1200000, 0, '24 to 72 hours via verified park cargo', true),
  ('NG-INTERSTATE-INS', 'Interstate Insured Express Cargo', 'interstate_insured', 1500000, 150, '24 to 48 hours insured transit', true)
ON CONFLICT (zone_code) DO NOTHING;
