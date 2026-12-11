import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  Landmark,
  Lock,
  Megaphone,
  MessageSquare,
  PackageSearch,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { canViewCostAndSupplierData, ORDERED_ROLE_CODES, ROLE_TEMPLATES } from '../../lib/rbac.ts';
import type { StaffRoleCode } from '../../lib/database.types.ts';
import { useDeviceProfile, type DeviceKind } from '../../lib/deviceDetect.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  HotspotBadge,
  InteractiveScreenFrame,
  type GuideHotspot,
} from '../../components/guide/InteractiveScreenFrame.tsx';

type AdminModuleId = 'catalog' | 'wms' | 'finance' | 'crm' | 'marketing' | 'security';

const ADMIN_MODULES: Array<{
  id: AdminModuleId;
  label: string;
  short: string;
  route: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'catalog', label: 'Catalog, Videos & FX', short: 'Catalog', route: '/admin/catalog', Icon: PackageSearch },
  { id: 'wms', label: 'Stock Intake, QA & Dispatch', short: 'WMS', route: '/admin/wms', Icon: Boxes },
  { id: 'finance', label: 'Payments, WHT & Accounting', short: 'Finance', route: '/admin/analytics', Icon: Landmark },
  { id: 'crm', label: 'Clients, CAC, Chat & RMA', short: 'CRM', route: '/admin/crm', Icon: Users },
  { id: 'marketing', label: 'Marketing & Broadcasts', short: 'Marketing', route: '/admin/marketing', Icon: Megaphone },
  { id: 'security', label: 'Staff RBAC, Hubs & SOPs', short: 'Security', route: '/admin/security', Icon: ShieldCheck },
];

const ROLE_PRIMARY_MODULES: Record<StaffRoleCode, AdminModuleId[]> = {
  owner: ['security', 'finance', 'catalog', 'wms', 'crm', 'marketing'],
  branch_manager: ['wms', 'crm', 'finance', 'catalog'],
  ops_catalog_manager: ['catalog', 'crm', 'marketing'],
  customer_support_rep: ['crm', 'catalog'],
  finance_controller: ['finance', 'crm'],
  procurement_manager: ['wms', 'catalog'],
  warehouse_supervisor: ['wms'],
  dispatch_logistics_officer: ['wms'],
  qa_repair_tech: ['wms', 'crm'],
  marketing_growth_manager: ['marketing', 'crm', 'catalog'],
  auditor_readonly: ['security', 'finance', 'marketing'],
};

const HOTSPOTS_CATALOG: GuideHotspot[] = [
  {
    id: 'prod_sku',
    stepNumber: 1,
    title: 'Create Product + SKU Floor Price',
    summary:
      'Add the parent product first, then attach SKU variants (storage, color, SIM spec, grade). Every SKU stores a private minimum floor price hidden from buyers and locked against below-floor FX repricing.',
    mobileTip: 'Switch between "Add Product & SKU" and "Photos & Videos" using the scrollable tab bar at the top.',
    tabletTip: 'Fill Product and SKU cards side by side, then flip to Photos & Videos.',
    desktopTip: 'Create the parent model on the left and add variants on the right in one view.',
  },
  {
    id: 'media_vid',
    stepNumber: 2,
    title: 'WebP Photos + 50 MB Walkaround Videos',
    summary:
      'Photos auto-compress to crisp WebP in your browser before signing with Cloudinary. Under Product Walkaround Video, upload an MP4/MOV/WebM clip up to 50 MB or paste a YouTube link.',
    mobileTip: 'Record a 20-second tray walkaround on your phone and upload directly (up to 50 MB).',
    tabletTip: 'Pick multiple tray photos to build a clickable gallery on the buyer product page.',
    desktopTip: 'Upload studio cover + hub tray photos and attach a walkaround clip in Photos & Videos.',
  },
  {
    id: 'fx_dryrun',
    stepNumber: 3,
    title: 'Floor-Protected Master FX Dry-Run',
    summary:
      'Before updating the NGN/USD exchange rate, inspect the live Dry-Run preview showing every repriced SKU. Any shift above 15% automatically requires explicit Owner confirmation.',
    mobileTip: 'Drag the simulated FX rate below to watch floor protection clamp prices safely.',
    tabletTip: 'Review floor-clamped SKU alerts carefully before tapping Commit FX Rate.',
    desktopTip: 'Use the Dry-Run table to verify margin safety before committing a market FX update.',
  },
];

const HOTSPOTS_WMS: GuideHotspot[] = [
  {
    id: 'grn_scan',
    stepNumber: 1,
    title: 'GRN Intake & IMEI / Serial Scan',
    summary:
      'Phones and laptops enter available stock only through scanned IMEI/serial check-in (GRN). Select the target warehouse hub and bin first so every unit is tracked to its exact shelf.',
    mobileTip: 'On mobile, tap the IMEI input and type or paste 15-digit IMEIs directly during check-in.',
    tabletTip: 'Use a Bluetooth barcode scanner paired to your tablet for rapid box intake.',
    desktopTip: 'Plug in any USB-HID barcode scanner: scanning a box IMEI auto-submits straight into the intake queue.',
  },
  {
    id: 'qa_seal',
    stepNumber: 2,
    title: '40-Point QA & Holographic Tamper Seal',
    summary:
      'QA Technicians verify battery health, True Tone, FaceID/TouchID, carrier unlock, and Activation Lock OFF, then bind a sequential MET-SEAL warranty sticker before moving the unit to Available.',
    mobileTip: 'Tap Pass QA in the preview to watch the unit status unlock for buyer orders.',
    tabletTip: 'If a batch shows recurring defects, quarantine the entire GRN lot in one tap.',
    desktopTip: 'Passing QA automatically increments live storefront available_qty with zero manual edits.',
  },
  {
    id: 'transfer_handover',
    stepNumber: 3,
    title: 'Inter-Hub Transfers & 6-Digit PIN Handover',
    summary:
      'Transfer stock between regional hubs (In Transit -> Received). For paid buyer orders, pick exact IMEIs into a shipment; Dispatch Officers verify the buyer 6-digit Pickup PIN before releasing the box.',
    mobileTip: 'At the pickup counter, enter the runner 6-digit PIN on your phone or tablet to confirm handover.',
    tabletTip: 'Log interstate carrier name and waybill number right from the Warehouse & Dispatch tab.',
    desktopTip: 'Segregation of Duties guarantees the staff member who confirmed payment cannot release the counter PIN.',
  },
];

const HOTSPOTS_FINANCE: GuideHotspot[] = [
  {
    id: 'nip_confirm',
    stepNumber: 1,
    title: 'Verify Bank Receipt & Auto-Issue Tax Invoice',
    summary:
      'Match each buyer transfer receipt against your live corporate bank alert (sender name, exact Naira amount, NIP session ID). Confirming the final tranche flips the order to Paid and issues an immutable sequential Tax Invoice.',
    mobileTip: 'Open the receipt photo full-screen on mobile while checking your bank alert app.',
    tabletTip: 'Review pending transfer tranches and confirm partial or full payments cleanly.',
    desktopTip: 'Once confirmed, print the Tax Invoice, Payment Receipt, or Client Account Statement with one click.',
  },
  {
    id: 'wht_2025',
    stepNumber: 2,
    title: 'OPEX Ledger, Input VAT & Nigerian WHT 2025',
    summary:
      'Record warehouse rent, diesel, logistics, and fees in exact kobo with NTA 2025 Input VAT credits. The Nigerian WHT 2025 engine automatically doubles the WHT rate (2x penalty) whenever a vendor lacks a TIN.',
    mobileTip: 'Toggle "Vendor has TIN" in the preview to see the statutory 2x WHT rule compute live.',
    tabletTip: 'Track unremitted WHT deductions and mark them remitted with your NRS/LIRS receipt reference.',
    desktopTip: 'Operating expenses cannot be deleted (audit-proof); mistakes are safely voided with a mandatory reason.',
  },
  {
    id: 'exp_approve',
    stepNumber: 3,
    title: 'Staff Expense Request -> Approval -> Auto-OPEX',
    summary:
      'Branch Managers and staff submit diesel or repair requests with vendor bank details. When Finance clicks Mark Paid with a transfer reference, the system notifies the requester and posts the OPEX entry automatically.',
    mobileTip: 'Approve urgent hub requests in seconds from your phone with full bank details visible.',
    tabletTip: 'Filter pending, approved, and paid expense requests inside Accounting & Expenses.',
    desktopTip: 'Export monthly VAT, WHT, and Specific-ID P&L summaries cleanly for statutory filing before the 21st.',
  },
];

const HOTSPOTS_CRM: GuideHotspot[] = [
  {
    id: 'cac_review',
    stepNumber: 1,
    title: 'Review CAC Documents (Upgrade to 50-Unit Holds)',
    summary:
      'Inspect uploaded buyer CAC, TIN, or Director ID securely via short-lived signed Cloudinary links. Approving raises the buyer hold cap to 50 units and sends an automatic email + in-app alert.',
    mobileTip: 'Pinch-to-zoom the signed CAC document on mobile before tapping Approve or Reject.',
    tabletTip: 'Enter a clear rejection note if a photo is blurry so the buyer sees exactly what to re-upload.',
    desktopTip: 'Review pending submissions, adjust open-order hold limits, or clear hold suspension flags in one desk.',
  },
  {
    id: 'rep_notes',
    stepNumber: 2,
    title: 'Assign Account Rep & Log Immutable CRM Notes',
    summary:
      'Assign a dedicated staff rep to every wholesale client and record call, WhatsApp, hub visit, or risk notes. CRM notes cannot be deleted so account history survives staff turnover.',
    mobileTip: 'Log quick call or shop-visit notes right after speaking with a dealer.',
    tabletTip: 'Filter clients by KYB status and review complete call history before quoting.',
    desktopTip: 'Download any client Account Statement directly from the Client Directory card.',
  },
  {
    id: 'support_rma',
    stepNumber: 3,
    title: 'Support Inbox (50 MB Media) & Warranty RMA',
    summary:
      'Customer Support Reps reply to buyer threads and exchange up to 50 MB photos, PDFs, or unboxing videos. QA Techs inspect Warranty RMAs against the 5-criteria untampered checklist.',
    mobileTip: 'Watch buyer unboxing videos directly inside Support Inbox on your phone.',
    tabletTip: 'Use the unread badge in the sidebar to clear all open buyer threads before shift close.',
    desktopTip: 'Close resolved threads cleanly; buyers receive an email + notification alert on every staff reply.',
  },
];

const HOTSPOTS_MARKETING: GuideHotspot[] = [
  {
    id: 'segments',
    stepNumber: 1,
    title: '8 Live Wholesale Buyer Segments',
    summary:
      'Target only the right buyers (VIP NGN 5M+, CAC-Verified Dealers, Dormant 30d Reactivation, Restock Waitlist, or Account Type). Bounced or unsubscribed addresses are excluded automatically.',
    mobileTip: 'Tap any segment chip to inspect exact reachable buyer counts before drafting.',
    tabletTip: 'Check live open rate, click rate, and campaign ROI cards at the top of the workspace.',
    desktopTip: 'Combine Restock Waitlist segments with newly cleared container stock for instant conversions.',
  },
  {
    id: 'test_send',
    stepNumber: 2,
    title: 'Always Send Test Email Before Live Broadcast',
    summary:
      'Draft your branded stock alert, click Send Test Email to check formatting and CTA links in your own inbox first, then click Launch Broadcast to send via mail.myelectrade.com + in-app alerts.',
    mobileTip: 'Preview the test email right in your phone mail app so you verify mobile readability.',
    tabletTip: 'Resend webhooks automatically track delivered, opened, clicked, and bounced status.',
    desktopTip: 'Every broadcast logs recipient delivery rows and writes an entry to the immutable Audit Log.',
  },
  {
    id: 'promos_score',
    stepNumber: 3,
    title: 'Floor-Safe Promo Codes & 0-100 Buyer Scoring',
    summary:
      'Create percentage or fixed-Naira wholesale promo codes with minimum order floors and max uses. Use the 0-100 Buyer Score tab (Hot 75+, Warm 50-74, Active, Cold) to prioritize follow-ups.',
    mobileTip: 'Toggle promo codes active or inactive in one tap without touching catalog prices.',
    tabletTip: 'Review Hot (75+) accounts weekly with Sales & Account Managers.',
    desktopTip: 'Marketing Managers are strictly isolated from unit landed costs, bank confirmations, and supplier vaults.',
  },
];

const HOTSPOTS_SECURITY: GuideHotspot[] = [
  {
    id: 'role_preview',
    stepNumber: 1,
    title: 'Preview All 11 Role Permissions Before Assigning',
    summary:
      'Before promoting any staff member, pick a role to inspect its exact allowed pages, responsibilities, and hard restrictions in plain English. Last-Owner protection blocks accidentally locking yourself out.',
    mobileTip: 'Scroll the Role Explorer cards to compare any of the 11 ERP roles before assigning.',
    tabletTip: 'Assign or revoke extra roles and deactivate staff instantly with mandatory audit reasons.',
    desktopTip: 'Remember Segregation of Duties: Finance payment confirmation cannot combine with Warehouse dispatch.',
  },
  {
    id: 'multi_hub',
    stepNumber: 2,
    title: 'Multi-Warehouse Locations & Staff Scoping',
    summary:
      'Open new regional fulfillment hubs (e.g., Abuja, Port Harcourt, Kano) under Warehouses. Each new hub auto-seeds 5 operational bins, and you can scope staff members to specific hubs.',
    mobileTip: 'Toggle regional warehouses active or assign hub access chips right from Staff & Settings.',
    tabletTip: 'Add new city hubs anytime; active hubs immediately appear in buyer checkout.',
    desktopTip: 'Every staff assignment, hub creation, and role change records an immutable Audit Log trail.',
  },
  {
    id: 'sops_audit',
    stepNumber: 3,
    title: 'Editable Role SOPs & Immutable Audit Log',
    summary:
      'Owners can customize the daily checklist, workflow steps, and SLA targets for every role. Staff automatically see their live Role SOP right on their Operations Overview dashboard.',
    mobileTip: 'Review Audit Log entries anytime to spot overrides, voided expenses, or access edits.',
    tabletTip: 'Edit a role SOP playbook once and every staff member holding that role sees the update live.',
    desktopTip: 'Auditors hold Read-Only access to export VAT registers, P&L packs, and Audit Logs independently.',
  },
];

export const AdminGuidePage: React.FC = () => {
  const { staffRoles } = useAuth();
  const device = useDeviceProfile();

  const [deviceOverride, setDeviceOverride] = useState<'auto' | DeviceKind>('auto');
  const effectiveDevice: DeviceKind =
    deviceOverride === 'auto' ? device.detectedDevice : deviceOverride;
  const isCompactFrame = effectiveDevice === 'mobile';

  const initialRole: StaffRoleCode =
    staffRoles[0] && ROLE_TEMPLATES[staffRoles[0]] ? staffRoles[0] : 'owner';
  const [selectedRole, setSelectedRole] = useState<StaffRoleCode>(initialRole);
  const [activeModule, setActiveModule] = useState<AdminModuleId>(
    ROLE_PRIMARY_MODULES[initialRole]?.[0] ?? 'catalog'
  );

  // Module 1: Catalog & FX sandbox
  const [hsCat, setHsCat] = useState('prod_sku');
  const [simFxRate, setSimFxRate] = useState(1600);

  // Module 2: WMS sandbox
  const [hsWms, setHsWms] = useState('grn_scan');
  const [simUnitStage, setSimUnitStage] = useState<0 | 1 | 2 | 3>(0);

  // Module 3: Finance & WHT sandbox
  const [hsFin, setHsFin] = useState('nip_confirm');
  const [simVendorHasTin, setSimVendorHasTin] = useState(true);
  const [simExpPaid, setSimExpPaid] = useState(false);

  // Module 4: CRM & Support sandbox
  const [hsCrm, setHsCrm] = useState('cac_review');
  const [simDealerVerified, setSimDealerVerified] = useState(false);
  const [simNoteCount, setSimNoteCount] = useState(2);

  // Module 5: Marketing sandbox
  const [hsMkt, setHsMkt] = useState('segments');
  const [simSegment, setSimSegment] = useState<'vip' | 'verified' | 'dormant' | 'waitlist'>('vip');
  const [simTestSent, setSimTestSent] = useState(false);

  // Module 6: Security & SOP sandbox
  const [hsSec, setHsSec] = useState('role_preview');
  const [simPreviewHubs, setSimPreviewHubs] = useState<string[]>(['Primary Hub']);

  const roleTemplate = ROLE_TEMPLATES[selectedRole];
  const recommendedModules = ROLE_PRIMARY_MODULES[selectedRole] ?? ['catalog'];
  const isUserOwnRole = staffRoles.includes(selectedRole);

  // Simulated FX calculation (USD 800 base, floor NGN 1,240,000)
  const simFxShiftPct = Math.round(((simFxRate - 1600) / 1600) * 100);
  const simRawPriceKobo = 800 * simFxRate * 100;
  const simFloorKobo = 124_000_000;
  const simEffectivePriceKobo = Math.max(simRawPriceKobo, simFloorKobo);
  const simFloorClamped = simRawPriceKobo < simFloorKobo;

  // Simulated WHT 2025 calculation (Professional Service NGN 500,000 -> 5% with TIN, 10% without TIN)
  const simWhtPct = simVendorHasTin ? 5 : 10;
  const simWhtKobo = Math.round((50_000_000 * simWhtPct) / 100);
  const simNetPayableKobo = 50_000_000 - simWhtKobo;

  const wmsStages = useMemo(
    () => [
      { label: '1. GRN Scanned', desc: 'IMEI 354829104482190 logged into Intake QA Bin' },
      { label: '2. QA Passed + Sealed', desc: '40-point check passed, MET-SEAL-00419 bound -> Storefront Qty +1' },
      { label: '3. Inter-Hub Transfer', desc: 'In Transit to Regional Hub -> Destination confirmed receipt' },
      { label: '4. Picked & PIN Released', desc: 'Runner 6-digit Pickup PIN verified -> Status: Dispatched' },
    ],
    []
  );

  const handleSelectRole = (code: StaffRoleCode) => {
    setSelectedRole(code);
    const firstMod = ROLE_PRIMARY_MODULES[code]?.[0];
    if (firstMod) setActiveModule(firstMod);
  };

  return (
    <div className="space-y-6">
      {/* Header + Detected Device Card */}
      <div className="rounded-2xl border border-inverse-border bg-[#0A0D12] p-5 text-white sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#10B981]">
              Interactive Staff &amp; Admin ERP Playbook
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-white sm:text-3xl">
              Role-by-Role Guide &amp; Clickable ERP Screens
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Select any of the 11 official ERP roles below to see exact boundaries, pages, and
              interactive sandbox screens you can click through safely without touching live data.
            </p>
          </div>
          <div className="w-full rounded-xl border border-white/15 bg-[#12161F] p-4 sm:w-auto sm:min-w-[270px]">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">Your Device</span>
              <span className="rounded bg-[#10B981]/15 px-2 py-0.5 font-mono-tabular font-semibold text-[#34D399]">
                {device.deviceLabel}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">{device.navHint}</p>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
              <Link to="/guide">
                <Button size="sm" variant="secondary">
                  View Client Guide
                </Button>
              </Link>
              <Link to="/admin">
                <Button size="sm" variant="accent">
                  Overview
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 1: ALL 11 ROLES SELECTOR & LIVE BOUNDARY PLAYBOOK */}
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">1. Choose an ERP Role (All 11 Roles)</h2>
            <p className="text-xs text-ink-muted">
              Your signed-in role is pre-selected. Click any role to inspect its exact duties and
              restrictions.
            </p>
          </div>
          {isUserOwnRole && <StatusBadge tone="success">Your Active Role</StatusBadge>}
        </div>

        {/* Scrollable / Wrapping Role Pills */}
        <div className="mt-4 flex gap-2 overflow-x-auto pb-2 sm:flex-wrap sm:overflow-visible">
          {ORDERED_ROLE_CODES.map((code) => {
            const tmpl = ROLE_TEMPLATES[code];
            const active = selectedRole === code;
            const mine = staffRoles.includes(code);
            return (
              <button
                key={code}
                type="button"
                onClick={() => handleSelectRole(code)}
                className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  active
                    ? 'border-accent bg-accent text-white shadow-sm'
                    : mine
                      ? 'border-accent/50 bg-tint text-accent hover:bg-tint/80'
                      : 'border-line bg-surface-soft text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                {tmpl.label}
                {mine ? ' (You)' : ''}
              </button>
            );
          })}
        </div>

        {/* Selected Role Playbook Breakdown */}
        <div className="mt-5 grid gap-4 rounded-xl border border-line bg-surface-soft p-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-ink">{roleTemplate.label}</h3>
                <span className="rounded bg-surface px-2 py-0.5 font-mono-tabular text-[11px] text-ink-muted">
                  {roleTemplate.code}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                {roleTemplate.description}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-3 text-xs">
              <div className="font-semibold text-ink">Best For</div>
              <p className="mt-0.5 text-ink-muted">{roleTemplate.bestFor}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge tone={canViewCostAndSupplierData([selectedRole]) ? 'info' : 'neutral'}>
                {canViewCostAndSupplierData([selectedRole])
                  ? 'Can View Unit Costs & P&L'
                  : 'Unit Costs Hidden'}
              </StatusBadge>
              <StatusBadge tone="neutral">
                {roleTemplate.permissions.includes('*')
                  ? 'Full System Authority'
                  : `${roleTemplate.permissions.length} Permissions`}
              </StatusBadge>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Relevant Walkthrough Modules
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {recommendedModules.map((modId) => {
                  const mod = ADMIN_MODULES.find((m) => m.id === modId);
                  if (!mod) return null;
                  return (
                    <button
                      key={modId}
                      type="button"
                      onClick={() => setActiveModule(modId)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        activeModule === modId
                          ? 'border-accent bg-tint text-accent'
                          : 'border-line bg-surface text-ink hover:border-line-strong'
                      }`}
                    >
                      <mod.Icon className="h-3.5 w-3.5" />
                      <span>{mod.short}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
                <CheckCircle2 className="h-4 w-4" />
                <span>What This Role Does</span>
              </div>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-muted">
                {roleTemplate.keyResponsibilities.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 border-t border-line pt-2.5">
                <div className="text-[11px] font-semibold text-ink">Allowed ERP Screens</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {roleTemplate.canAccessPages.map((pg) => (
                    <span
                      key={pg}
                      className="rounded border border-line bg-surface-soft px-2 py-0.5 text-[11px] text-ink-muted"
                    >
                      {pg}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-400">
                <Lock className="h-4 w-4" />
                <span>Strict Security Boundaries</span>
              </div>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-muted">
                {roleTemplate.restrictions.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500/70" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: INTERACTIVE ERP MODULE WALKTHROUGHS */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">
              2. Interactive ERP Module Walkthroughs
            </h2>
            <p className="text-xs text-ink-muted">
              Switch modules below and click controls inside each screen to practice safely.
            </p>
          </div>
          {(() => {
            const cur = ADMIN_MODULES.find((m) => m.id === activeModule);
            if (!cur) return null;
            return (
              <Link to={cur.route}>
                <Button size="sm" variant="secondary">
                  <span>Open Real {cur.short} Page</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            );
          })()}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {ADMIN_MODULES.map((m) => {
            const active = activeModule === m.id;
            const isRec = recommendedModules.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveModule(m.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-all ${
                  active
                    ? 'border-accent bg-brand text-brand-ink shadow-sm'
                    : isRec
                      ? 'border-accent/40 bg-tint/60 text-accent hover:bg-tint'
                      : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <m.Icon className="h-4 w-4" />
                <span className="sm:hidden">{m.short}</span>
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* MODULE 1: CATALOG, VIDEOS & MASTER FX */}
        {activeModule === 'catalog' && (
          <InteractiveScreenFrame
            screenTitle="Catalog, 50 MB Videos & Master FX Engine"
            routeBadge="/admin/catalog"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CATALOG}
            activeHotspotId={hsCat}
            onSelectHotspot={setHsCat}
          >
            <div className="space-y-3.5">
              <div className={`grid gap-3 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsCat === 'prod_sku' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">1. Product + Private Floor Price</div>
                    <HotspotBadge
                      stepNumber={1}
                      active={hsCat === 'prod_sku'}
                      label="Product and Floor"
                      onClick={() => setHsCat('prod_sku')}
                    />
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-ink-muted">
                    <div>SKU: <strong className="font-mono-tabular text-ink">IP15PM-256-NAT-GA</strong></div>
                    <div>USD Base: <strong className="font-mono-tabular text-ink">$800</strong></div>
                    <div>Private Min Floor: <strong className="font-mono-tabular text-accent">NGN 1,240,000</strong> (Hidden from buyers)</div>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsCat === 'media_vid' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">2. Photos &amp; 50 MB Walkaround Video</div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsCat === 'media_vid'}
                      label="Photos and Videos"
                      onClick={() => setHsCat('media_vid')}
                    />
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">
                    Photos compress to ~100 KB WebP automatically. Upload MP4/MOV/WebM clips up to
                    50 MB directly to Cloudinary or paste a YouTube URL.
                  </p>
                </div>
              </div>

              {/* Interactive FX Dry-Run Simulator */}
              <div
                className={`rounded-xl border p-4 transition-colors ${
                  hsCat === 'fx_dryrun' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HotspotBadge
                      stepNumber={3}
                      active={hsCat === 'fx_dryrun'}
                      label="FX Dry Run"
                      onClick={() => setHsCat('fx_dryrun')}
                    />
                    <span className="text-xs font-bold text-ink">
                      Master FX Dry-Run Simulator (Drag rate to test floor lock)
                    </span>
                  </div>
                  <span className="font-mono-tabular text-xs font-bold text-accent">
                    NGN {simFxRate.toLocaleString()} / USD ({simFxShiftPct >= 0 ? `+${simFxShiftPct}%` : `${simFxShiftPct}%`})
                  </span>
                </div>
                <input
                  type="range"
                  min={1300}
                  max={2000}
                  step={20}
                  value={simFxRate}
                  onChange={(e) => {
                    setSimFxRate(parseInt(e.target.value, 10));
                    setHsCat('fx_dryrun');
                  }}
                  aria-label="Simulated FX Rate"
                  className="mt-3 w-full cursor-pointer accent-[#059669]"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-soft p-3 text-xs">
                  <div>
                    <div className="text-[11px] text-ink-muted">Resulting Storefront Price</div>
                    <div className="font-mono-tabular text-sm font-bold text-ink">
                      {formatNairaFromKobo(simEffectivePriceKobo)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {simFloorClamped && <StatusBadge tone="warning">Clamped to Floor Price</StatusBadge>}
                    {Math.abs(simFxShiftPct) > 15 && (
                      <StatusBadge tone="danger">Over 15% Shift: Owner Confirm Required</StatusBadge>
                    )}
                    {!simFloorClamped && Math.abs(simFxShiftPct) <= 15 && (
                      <StatusBadge tone="success">Safe to Commit</StatusBadge>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 2: PROCUREMENT, QA & MULTI-WAREHOUSE WMS */}
        {activeModule === 'wms' && (
          <InteractiveScreenFrame
            screenTitle="Serialized Unit Lifecycle: Intake -> QA -> Hub Transfer -> PIN Handover"
            routeBadge="/admin/procurement -> /admin/wms"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_WMS}
            activeHotspotId={hsWms}
            onSelectHotspot={setHsWms}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface p-3.5">
                <div>
                  <div className="font-mono-tabular text-xs font-bold text-ink">
                    Unit IMEI: 354829104482190
                  </div>
                  <div className="text-[11px] text-ink-muted">
                    Click any lifecycle step below to see what happens in the ERP
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <HotspotBadge stepNumber={1} active={hsWms === 'grn_scan'} label="GRN Scan" onClick={() => { setHsWms('grn_scan'); setSimUnitStage(0); }} />
                  <HotspotBadge stepNumber={2} active={hsWms === 'qa_seal'} label="QA and Seal" onClick={() => { setHsWms('qa_seal'); setSimUnitStage(1); }} />
                  <HotspotBadge stepNumber={3} active={hsWms === 'transfer_handover'} label="Transfer and PIN" onClick={() => { setHsWms('transfer_handover'); setSimUnitStage(3); }} />
                </div>
              </div>

              <div className={`grid gap-2.5 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {wmsStages.map((st, idx) => {
                  const active = simUnitStage === idx;
                  const completed = simUnitStage > idx;
                  return (
                    <button
                      key={st.label}
                      type="button"
                      onClick={() => {
                        setSimUnitStage(idx as 0 | 1 | 2 | 3);
                        setHsWms(idx === 0 ? 'grn_scan' : idx === 1 ? 'qa_seal' : 'transfer_handover');
                      }}
                      className={`rounded-xl border p-3.5 text-left transition-all ${
                        active
                          ? 'border-accent bg-tint ring-2 ring-accent/25'
                          : completed
                            ? 'border-accent/40 bg-surface'
                            : 'border-line bg-surface-soft hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-ink">{st.label}</span>
                        {completed && <StatusBadge tone="success">Done</StatusBadge>}
                        {active && <StatusBadge tone="info">Active</StatusBadge>}
                      </div>
                      <p className="mt-1.5 text-xs text-ink-muted">{st.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="accent"
                  onClick={() => {
                    const next = ((simUnitStage + 1) % 4) as 0 | 1 | 2 | 3;
                    setSimUnitStage(next);
                    setHsWms(next === 0 ? 'grn_scan' : next === 1 ? 'qa_seal' : 'transfer_handover');
                  }}
                >
                  Advance Unit to Next Stage
                </Button>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 3: FINANCE, VAT INVOICES, WHT 2025 & EXPENSE APPROVALS */}
        {activeModule === 'finance' && (
          <InteractiveScreenFrame
            screenTitle="Bank Reconciliation, WHT 2025 Calculator & Expense Payouts"
            routeBadge="/admin/payments -> /admin/analytics"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_FINANCE}
            activeHotspotId={hsFin}
            onSelectHotspot={setHsFin}
          >
            <div className="space-y-3.5">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 transition-colors ${
                  hsFin === 'nip_confirm' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div>
                  <div className="text-xs font-bold text-ink">1. Pending Bank Transfer Queue</div>
                  <div className="text-[11px] text-ink-muted">
                    Match NIP Session ID + exact kobo, confirm receipt, and auto-issue a Sequential VAT Invoice
                  </div>
                </div>
                <HotspotBadge
                  stepNumber={1}
                  active={hsFin === 'nip_confirm'}
                  label="Confirm Transfer"
                  onClick={() => setHsFin('nip_confirm')}
                />
              </div>

              {/* Interactive WHT 2025 2x No-TIN Rule Demo */}
              <div
                className={`rounded-xl border p-4 transition-colors ${
                  hsFin === 'wht_2025' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HotspotBadge
                      stepNumber={2}
                      active={hsFin === 'wht_2025'}
                      label="WHT 2025 Engine"
                      onClick={() => setHsFin('wht_2025')}
                    />
                    <span className="text-xs font-bold text-ink">
                      Nigerian WHT 2025 Auto-Calculator (Sample: NGN 500,000 Professional Fee)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSimVendorHasTin((v) => !v);
                      setHsFin('wht_2025');
                    }}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                      simVendorHasTin ? 'bg-accent text-white' : 'bg-red-600 text-white'
                    }`}
                  >
                    {simVendorHasTin ? 'Vendor TIN: Provided' : 'Vendor TIN: Missing (2x Penalty)'}
                  </button>
                </div>
                <div className={`mt-3 grid gap-2 text-xs ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-3'}`}>
                  <div className="rounded-lg border border-line bg-surface-soft p-2.5">
                    <div className="text-[11px] text-ink-muted">Applied WHT Rate</div>
                    <div className="font-mono-tabular font-bold text-ink">{simWhtPct}%</div>
                  </div>
                  <div className="rounded-lg border border-line bg-surface-soft p-2.5">
                    <div className="text-[11px] text-ink-muted">WHT Withheld for NRS/LIRS</div>
                    <div className="font-mono-tabular font-bold text-accent">
                      {formatNairaFromKobo(simWhtKobo)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-line bg-surface-soft p-2.5">
                    <div className="text-[11px] text-ink-muted">Net Payable to Vendor</div>
                    <div className="font-mono-tabular font-bold text-ink">
                      {formatNairaFromKobo(simNetPayableKobo)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Staff Expense Request Payout Simulator */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                  hsFin === 'exp_approve' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center gap-2">
                  <HotspotBadge
                    stepNumber={3}
                    active={hsFin === 'exp_approve'}
                    label="Expense Approval"
                    onClick={() => setHsFin('exp_approve')}
                  />
                  <div className="text-xs">
                    <div className="font-bold text-ink">
                      Hub Diesel Request (NGN 185,000)
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      {simExpPaid
                        ? 'Paid (Ref: NIP-99210) -> Automatically posted to OPEX Ledger & requester alerted'
                        : 'Pending Finance disbursement'}
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={simExpPaid ? 'secondary' : 'accent'}
                  onClick={() => {
                    setSimExpPaid((v) => !v);
                    setHsFin('exp_approve');
                  }}
                >
                  {simExpPaid ? 'Reset Request' : 'Simulate Mark Paid'}
                </Button>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 4: CRM, CAC REVIEW, SUPPORT INBOX & WARRANTY */}
        {activeModule === 'crm' && (
          <InteractiveScreenFrame
            screenTitle="Client Directory, CAC Review, CRM Notes & Support Inbox"
            routeBadge="/admin/crm | /admin/messages"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CRM}
            activeHotspotId={hsCrm}
            onSelectHotspot={setHsCrm}
          >
            <div className="space-y-3.5">
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                  hsCrm === 'cac_review' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center gap-2">
                  <HotspotBadge
                    stepNumber={1}
                    active={hsCrm === 'cac_review'}
                    label="CAC Review"
                    onClick={() => setHsCrm('cac_review')}
                  />
                  <div className="text-xs">
                    <div className="font-bold text-ink">Apex Phones Wholesale (CAC Submission)</div>
                    <div className="text-[11px] text-ink-muted">
                      Hold Limit:{' '}
                      <strong className="text-accent">
                        {simDealerVerified ? '50 units (Verified)' : '10 units (Pending Review)'}
                      </strong>
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={simDealerVerified ? 'secondary' : 'accent'}
                  onClick={() => {
                    setSimDealerVerified((v) => !v);
                    setHsCrm('cac_review');
                  }}
                >
                  {simDealerVerified ? 'Reset' : 'Simulate Approve CAC'}
                </Button>
              </div>

              <div className={`grid gap-3 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsCrm === 'rep_notes' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">Account Rep &amp; Immutable Call Notes</div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsCrm === 'rep_notes'}
                      label="CRM Notes"
                      onClick={() => setHsCrm('rep_notes')}
                    />
                  </div>
                  <div className="mt-2 text-xs text-ink-muted">
                    Logged Timeline Notes: <strong className="font-mono-tabular text-ink">{simNoteCount}</strong>{' '}
                    (cannot be deleted)
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2.5"
                    onClick={() => {
                      setSimNoteCount((n) => n + 1);
                      setHsCrm('rep_notes');
                    }}
                  >
                    Log Sample Call Note
                  </Button>
                </div>

                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsCrm === 'support_rma' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                      <MessageSquare className="h-3.5 w-3.5 text-accent" />
                      <span>Support Inbox &amp; Warranty RMA</span>
                    </div>
                    <HotspotBadge
                      stepNumber={3}
                      active={hsCrm === 'support_rma'}
                      label="Support and RMA"
                      onClick={() => setHsCrm('support_rma')}
                    />
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">
                    Reply to buyers with up to 50 MB attachments, inspect unboxing clips, and pass
                    or reject 5-point warranty claims with instant email alerts.
                  </p>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 5: MARKETING & BROADCASTS */}
        {activeModule === 'marketing' && (
          <InteractiveScreenFrame
            screenTitle="Smart Segments, Branded Stock Broadcasts & 0-100 Scoring"
            routeBadge="/admin/marketing"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_MARKETING}
            activeHotspotId={hsMkt}
            onSelectHotspot={setHsMkt}
          >
            <div className="space-y-3.5">
              <div
                className={`rounded-xl border p-3.5 transition-colors ${
                  hsMkt === 'segments' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink">1. Select Target Wholesale Segment</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsMkt === 'segments'}
                    label="Smart Segments"
                    onClick={() => setHsMkt('segments')}
                  />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'vip', label: 'VIP Buyers (NGN 5M+)' },
                      { id: 'verified', label: 'CAC-Verified Resellers' },
                      { id: 'dormant', label: 'Dormant 30d+ Buyers' },
                      { id: 'waitlist', label: 'Restock Waitlist' },
                    ] as const
                  ).map((seg) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setSimSegment(seg.id);
                        setHsMkt('segments');
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        simSegment === seg.id
                          ? 'bg-brand text-brand-ink'
                          : 'border border-line bg-surface-soft text-ink-muted hover:text-ink'
                      }`}
                    >
                      {seg.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={`grid gap-3 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsMkt === 'test_send' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">2. Test Email to Live Resend Broadcast</div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsMkt === 'test_send'}
                      label="Test and Broadcast"
                      onClick={() => setHsMkt('test_send')}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-ink-muted">
                    Always send a preview to your own inbox before broadcasting to the selected
                    segment. Resend webhooks track delivered, opens, clicks, and auto-suppress
                    bounces.
                  </p>
                  <Button
                    size="sm"
                    variant={simTestSent ? 'secondary' : 'accent'}
                    className="mt-2.5"
                    onClick={() => {
                      setSimTestSent((v) => !v);
                      setHsMkt('test_send');
                    }}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{simTestSent ? 'Preview Checked (Ready to Broadcast)' : 'Simulate Send Test Email'}</span>
                  </Button>
                </div>

                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hsMkt === 'promos_score' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">3. Promo Codes &amp; 0-100 Scoring</div>
                    <HotspotBadge
                      stepNumber={3}
                      active={hsMkt === 'promos_score'}
                      label="Promos and Lead Scoring"
                      onClick={() => setHsMkt('promos_score')}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <StatusBadge tone="success">Hot (75-100)</StatusBadge>
                    <StatusBadge tone="info">Warm (50-74)</StatusBadge>
                    <StatusBadge tone="neutral">Active (25-49)</StatusBadge>
                  </div>
                  <p className="mt-2 text-xs text-ink-muted">
                    Scores combine lifetime spend, CAC verification, 30-day orders, waitlist demand,
                    and email clicks.
                  </p>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 6: SECURITY, 11-ROLE RBAC, WAREHOUSES & SOPS */}
        {activeModule === 'security' && (
          <InteractiveScreenFrame
            screenTitle="11-Role RBAC, Multi-Warehouse Scoping & Editable Role SOPs"
            routeBadge="/admin/security"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_SECURITY}
            activeHotspotId={hsSec}
            onSelectHotspot={setHsSec}
          >
            <div className="space-y-3.5">
              <div
                className={`rounded-xl border p-3.5 transition-colors ${
                  hsSec === 'role_preview' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-ink">
                    1. Promote Staff with Live Role Capability Preview
                  </div>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsSec === 'role_preview'}
                    label="Role Preview"
                    onClick={() => setHsSec('role_preview')}
                  />
                </div>
                <p className="mt-1.5 text-xs text-ink-muted">
                  Select a role in Staff &amp; Settings to inspect every granted permission and
                  restricted boundary BEFORE activating a staff account. Last-Owner guard prevents
                  removing the final Owner.
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 transition-colors ${
                  hsSec === 'multi_hub' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HotspotBadge
                      stepNumber={2}
                      active={hsSec === 'multi_hub'}
                      label="Multi-Warehouse Scoping"
                      onClick={() => setHsSec('multi_hub')}
                    />
                    <span className="text-xs font-bold text-ink">
                      2. Multi-Warehouse Staff Access Chips (Click to toggle hubs)
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {['Primary Hub', 'Abuja Hub', 'Port Harcourt Hub', 'Kano Hub'].map((hub) => {
                    const assigned = simPreviewHubs.includes(hub);
                    return (
                      <button
                        key={hub}
                        type="button"
                        onClick={() => {
                          setSimPreviewHubs((prev) =>
                            prev.includes(hub)
                              ? prev.length > 1
                                ? prev.filter((h) => h !== hub)
                                : prev
                              : [...prev, hub]
                          );
                          setHsSec('multi_hub');
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          assigned
                            ? 'border-accent bg-tint text-accent'
                            : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                        }`}
                      >
                        {assigned ? `Assigned: ${hub}` : `+ Assign ${hub}`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 transition-colors ${
                  hsSec === 'sops_audit' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center gap-2 text-xs">
                  <BarChart3 className="h-4 w-4 text-accent" />
                  <span>
                    <strong className="text-ink">3. Live Role SOPs &amp; Immutable Audit Log:</strong>{' '}
                    <span className="text-ink-muted">
                      Every staff role sees its daily SOP card on /admin; all changes log permanently.
                    </span>
                  </span>
                </div>
                <HotspotBadge
                  stepNumber={3}
                  active={hsSec === 'sops_audit'}
                  label="SOPs and Audit Log"
                  onClick={() => setHsSec('sops_audit')}
                />
              </div>
            </div>
          </InteractiveScreenFrame>
        )}
      </div>
    </div>
  );
};
