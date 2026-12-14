import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  canViewCostAndSupplierData,
  ORDERED_ROLE_CODES,
  ROLE_TEMPLATES,
} from '../../lib/rbac.ts';
import { calculateWht2025Kobo, type WhtCategory } from '../../lib/accounting.ts';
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
}> = [
  { id: 'catalog', label: 'Catalog, Specs, Media & FX', short: 'Catalog', route: '/admin/catalog' },
  { id: 'wms', label: 'Intake, Warehouse & Dispatch', short: 'Warehouse', route: '/admin/wms' },
  { id: 'finance', label: 'Payments, WHT & Accounting', short: 'Finance', route: '/admin/payments' },
  { id: 'crm', label: 'Clients, KYB, Chat & RMA', short: 'Clients & CRM', route: '/admin/crm' },
  { id: 'marketing', label: 'Marketing & Broadcasts', short: 'Marketing', route: '/admin/marketing' },
  { id: 'security', label: 'Staff RBAC, Hubs & Security', short: 'Security', route: '/admin/security' },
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
    id: 'specs_vs_sku',
    stepNumber: 1,
    title: 'Device Specs vs. SKU Variants',
    summary:
      'Device Specs describe the hardware model itself (Display, Processor, Camera, Battery, OS) and appear in a specifications table on the storefront. SKU Variants are each sellable combination you stock and price separately (Storage, Color, Grade, SIM Spec, Packaging).',
    mobileTip: 'Switch between Device Specs and SKU Variant below to compare what goes in each section.',
    tabletTip: 'Changing Category when creating a product auto-fills matching spec presets and tracking mode.',
    desktopTip: 'Every model is created once with its specs, then linked to as many SKU variants as you stock.',
  },
  {
    id: 'unified_media',
    stepNumber: 2,
    title: 'Add Product, Photos & 50 MB Video Together',
    summary:
      'In Catalog & Pricing -> Add / Edit Product, details, technical specs, gallery photos (auto-compressed to WebP), optional walkaround video (MP4/MOV/WebM up to 50 MB or YouTube link), and the first SKU save in one screen. Click Edit & Media on any existing product to add or delete photos anytime.',
    mobileTip: 'Select multiple phone photos and attach a walkaround clip before clicking Save once.',
    tabletTip: 'Existing gallery photos display as thumbnails with one-tap removal when editing.',
    desktopTip: 'Use Auto-fill on SKU Code to generate clean codes from Brand, Model, Storage, Color, and Grade.',
  },
  {
    id: 'fx_guard',
    stepNumber: 3,
    title: 'Floor-Protected Master FX Dry-Run',
    summary:
      'In FX & Volume Pricing, enter a proposed NGN/USD rate to preview repricing across all FX-linked SKUs before committing. Any SKU repriced below its hidden Minimum Floor is clamped safely, and shifts over 15% require an explicit confirmation checkbox.',
    mobileTip: 'Slide the sample NGN/USD rate below to watch floor clamping and the 15% guard trigger.',
    tabletTip: 'Fixed-NGN SKUs stay untouched when Master FX is updated.',
    desktopTip: 'Use Copy WhatsApp Price List in the page header after repricing to share live stock.',
  },
];

const HOTSPOTS_WMS: GuideHotspot[] = [
  {
    id: 'intake',
    stepNumber: 1,
    title: 'Barcode Scanner Device Intake (/admin/procurement)',
    summary:
      'Phones and laptops become available stock when scanned in Procurement & Stock In. Pick the SKU Variant, Warehouse, and Bin, then scan the 15-digit IMEI or serial with a USB barcode scanner (or type it) plus optional MET-SEAL-XXXXXX tamper seal and battery %. Storefront stock updates immediately.',
    mobileTip: 'You can also type IMEIs on a phone or tablet when away from a desk scanner.',
    tabletTip: 'Audio beeps confirm each valid scan or flag invalid IMEI / seal formats.',
    desktopTip: 'Focus stays in the scan box automatically after every unit for continuous USB-HID scanning.',
  },
  {
    id: 'pick',
    stepNumber: 2,
    title: 'Open Shipment & Atomic IMEI Pick (/admin/wms)',
    summary:
      'Paid orders appear in Warehouse & Dispatch. Open a shipment for your hub, select the order line, and scan each physical IMEI/serial. The database blocks wrong SKUs, wrong hubs, or already-allocated units automatically.',
    mobileTip: 'Pick the active hub at the top of Warehouse & Dispatch so only its bins and stock appear.',
    tabletTip: 'Split shipments are supported when fulfilling a large order in batches.',
    desktopTip: 'Manage Warehouse Bins, Inter-Hub Transfers, Company Assets, and Lot Quarantine in the other tabs.',
  },
  {
    id: 'handover',
    stepNumber: 3,
    title: '6-Digit Pickup PIN or Cargo Waybill Handover',
    summary:
      'For hub pickup, click Issue Pickup PIN: the private 6-digit PIN is sent to the buyer portal and email (hidden from warehouse staff). Enter the runner PIN at collection to mark delivered. For local or interstate cargo, record Carrier Name and Waybill Number before marking Dispatched.',
    mobileTip: 'Never ask a runner to leave without verifying the 6-digit PIN in Warehouse & Dispatch.',
    tabletTip: 'Buyer receives an automatic email alert as soon as the Pickup PIN is issued.',
    desktopTip: 'Segregation of Duties prevents non-owner warehouse/dispatch roles from confirming bank payments.',
  },
];

const HOTSPOTS_FINANCE: GuideHotspot[] = [
  {
    id: 'transfers',
    stepNumber: 1,
    title: 'Pending Transfers, Holds & Group Buy Pools (/admin/payments)',
    summary:
      'Open Orders & Finance to review buyer transfer proofs via signed private links, verify the unique Transfer Session ID against bank alerts, and Confirm or Reject (auto-emailing the buyer and issuing a Sequential VAT Invoice when paid). In All Orders, extend unpaid holds by 2 hours or cancel unpaid orders, and monitor active 3-unit Group Buy pools in the Group Buy Pools tab.',
    mobileTip: 'Always add a clear note before rejecting a receipt so the buyer knows what to re-upload.',
    tabletTip: 'Use Invoices & Credit Notes to print Tax Invoices, issue VAT Credit Notes, or export NRS VAT CSV.',
    desktopTip: 'Only Owner accounts can add, pause, or activate corporate settlement bank accounts.',
  },
  {
    id: 'wht',
    stepNumber: 2,
    title: 'Operating Expenses & NTA 2025 WHT Engine (/admin/analytics)',
    summary:
      'Accounting & Expenses tracks P&L, VAT, Operating Expenses, Inventory Aging, and Supplier AP. Nigerian WHT 2025 rates (2% Goods, 5% Professional, 10% Rent for residents) calculate automatically and double to 2x if the vendor TIN is missing.',
    mobileTip: 'Toggle Vendor TIN below to test the live 2x No-TIN WHT calculation.',
    tabletTip: 'Mark WHT remitted with the receipt reference once paid to the tax authority.',
    desktopTip: 'Period filters (30d, 90d, YTD, All) update P&L margins, charts, and CSV exports live.',
  },
  {
    id: 'requests',
    stepNumber: 3,
    title: 'Staff Hub Expense Requests',
    summary:
      'Any active staff member can submit hub expense requests (diesel, logistics, repairs) with vendor bank details or reimbursement info. Finance Controller and Owner review, approve, and record the payout reference without exposing full company P&L to other roles.',
    mobileTip: 'Branch staff can log urgent hub diesel or courier requests right from their phone.',
    tabletTip: 'Requesters see live status updates and reviewer notes on their submitted requests.',
    desktopTip: 'Approved payouts automatically flow into the Operating Expenses ledger.',
  },
];

const HOTSPOTS_CRM: GuideHotspot[] = [
  {
    id: 'kyb_dir',
    stepNumber: 1,
    title: 'CAC / KYB Review & Client Directory (/admin/crm)',
    summary:
      'Review uploaded CAC certificates, TIN certificates, or Director IDs via signed private links and Approve or Reject (notifying the buyer in-app and by email). In Client Directory, edit hold limits, apply or clear a 7-day hold cooldown, assign an account rep, revoke pickup runners, or print a Client Statement.',
    mobileTip: 'Approving CAC automatically unlocks 50-unit unpaid hold limits (5 active orders), and managers can raise trusted buyers up to 5,000 units.',
    tabletTip: 'Search clients by name, email, phone, or business legal name.',
    desktopTip: 'Every client profile also tracks immutable CRM notes (Call, WhatsApp, Hub Visit, Follow-Up, Risk Flag).',
  },
  {
    id: 'inbox',
    stepNumber: 2,
    title: 'Support Inbox & Proactive Outreach (/admin/messages)',
    summary:
      'Reply to incoming client threads or click New Message to proactively reach any buyer by name/email with an optional email alert. Both staff and buyers can exchange photos, videos up to 50 MB, PDFs, and spreadsheets.',
    mobileTip: 'The unread Open thread counter displays live beside Support Inbox in your menu.',
    tabletTip: 'Filter threads by All, Open, Awaiting Buyer, or Resolved.',
    desktopTip: 'Attachments open via time-limited signed URLs and never expose raw bucket paths.',
  },
  {
    id: 'rma',
    stepNumber: 3,
    title: 'Warranty Claims & Restock Demand (/admin/crm)',
    summary:
      'QA & Repair Techs and authorized managers inspect submitted warranty claims (verifying intact holographic seal and Activation Lock off) and record resolution notes. Check Stock Demand Waitlist for buyer restock requests.',
    mobileTip: 'Confirm both seal status and Activation Lock status before approving a swap or credit.',
    tabletTip: 'Warranty eligibility follows grade windows: A+ (90d), A (60d), B (30d), Grade D (none).',
    desktopTip: 'Restock requests help Procurement prioritize incoming lots.',
  },
];

const HOTSPOTS_MARKETING: GuideHotspot[] = [
  {
    id: 'segments',
    stepNumber: 1,
    title: '8 Smart Opted-In Segments (/admin/marketing)',
    summary:
      'Target campaigns to All Subscribed, Verified Resellers, VIP Buyers, Dormant (30+ days), Restock Waitlist, Dealers, Corporate Buyers, or Individual Buyers. Opted-out and bounced contacts are excluded automatically.',
    mobileTip: 'Tap any segment chip below to see how audience targeting filters automatically.',
    tabletTip: 'Create percentage or fixed-Naira promo codes linked to campaigns under Promo Codes.',
    desktopTip: 'Marketing & Growth Manager can run campaigns without seeing supplier costs or P&L.',
  },
  {
    id: 'broadcast',
    stepNumber: 2,
    title: 'Send Test Email Before Live Resend Broadcast',
    summary:
      'Save a campaign draft, send a preview email to your own inbox first, and then trigger the live Resend broadcast (optionally creating an in-app notification too). Resend webhooks track delivered, opens, clicks, and suppress bounces automatically.',
    mobileTip: 'Always verify links and formatting in your test email before clicking Send Broadcast.',
    tabletTip: 'Campaign Overview tracks delivery, open rate, click rate, and attributed paid orders.',
    desktopTip: 'Use the Buyer Scoring tab (0 to 100) to spot VIP buyers and dormant accounts needing follow-up.',
  },
];

const HOTSPOTS_SECURITY: GuideHotspot[] = [
  {
    id: 'rbac',
    stepNumber: 1,
    title: 'Promote Staff, Role Preview & Segregation of Duties',
    summary:
      'In Staff & Settings (/admin/security), promote any signed-in email to staff, preview any of the 11 roles before assigning, and attach one or more warehouse hubs. Database triggers block non-owners from combining physical pick/dispatch with payment confirmation, or cycle counts with write-off approval.',
    mobileTip: 'Use the Role Inspector above on this guide or inside Staff & Settings before assigning a role.',
    tabletTip: 'The last active Owner account is protected against accidental deactivation.',
    desktopTip: 'Deactivating a staff member revokes ERP access immediately while preserving audit history.',
  },
  {
    id: 'hubs_gov',
    stepNumber: 2,
    title: 'Multi-Hub Setup, Governance, MFA & Audit Log',
    summary:
      'Open new warehouse locations in Warehouses, configure Governance Mode (Solo Owner vs. Dual Control), VAT mode (7.5% Standard vs. Small Company Exempt), TOTP authenticator MFA, and Owner-editable Role SOPs. Admin sessions auto-lock after 30 minutes of inactivity, and all changes write to the immutable Audit Log.',
    mobileTip: 'Lock screen requires signing in again after 30 minutes idle.',
    tabletTip: 'Review Audit Log entries anytime (Read-Only Auditors also have full read access).',
    desktopTip: 'Export Audit Log records or customize each role daily checklist under Role Templates & SOPs.',
  },
];

export const AdminGuidePage: React.FC = () => {
  const { staffRoles, staffMember } = useAuth();
  const device = useDeviceProfile();
  const [deviceOverride, setDeviceOverride] = useState<'auto' | DeviceKind>('auto');
  const effectiveDevice: DeviceKind =
    deviceOverride === 'auto' ? device.detectedDevice : deviceOverride;
  const isCompact = effectiveDevice === 'mobile';

  const primaryRole: StaffRoleCode = staffRoles[0] ?? 'owner';
  const [selectedRole, setSelectedRole] = useState<StaffRoleCode>(primaryRole);
  const [activeModule, setActiveModule] = useState<AdminModuleId>(
    ROLE_PRIMARY_MODULES[primaryRole]?.[0] ?? 'catalog'
  );

  // Module 1: Catalog & FX sandbox state
  const [hsCatalog, setHsCatalog] = useState('specs_vs_sku');
  const [demoSpecView, setDemoSpecView] = useState<'specs' | 'sku'>('specs');
  const [demoFxNaira, setDemoFxNaira] = useState(1600);

  // Module 2: WMS sandbox state
  const [hsWms, setHsWms] = useState('intake');
  const [demoWmsStage, setDemoWmsStage] = useState<'intake' | 'pick' | 'pin'>('intake');

  // Module 3: Finance & WHT 2025 sandbox state
  const [hsFin, setHsFin] = useState('transfers');
  const [demoWhtCat, setDemoWhtCat] = useState<WhtCategory>('professional');
  const [demoHasTin, setDemoHasTin] = useState(true);

  // Module 4: CRM sandbox state
  const [hsCrm, setHsCrm] = useState('kyb_dir');

  // Module 5: Marketing sandbox state
  const [hsMkt, setHsMkt] = useState('segments');
  const [demoSegment, setDemoSegment] = useState('verified_resellers');

  // Module 6: Security sandbox state
  const [hsSec, setHsSec] = useState('rbac');

  const roleTemplate = ROLE_TEMPLATES[selectedRole];
  const recommendedModules = ROLE_PRIMARY_MODULES[selectedRole] ?? ['catalog'];
  const roleCanViewCosts = canViewCostAndSupplierData([selectedRole]);

  // Real FX math preview (base $780, floor NGN 1,150,000, current rate NGN 1,600)
  const fxSim = useMemo(() => {
    const baseUsd = 780;
    const oldRate = 1600;
    const floorNaira = 1_150_000;
    const rawNaira = Math.round(baseUsd * demoFxNaira);
    const clamped = rawNaira < floorNaira;
    const finalNaira = Math.max(floorNaira, rawNaira);
    const pctShift = Math.abs(((demoFxNaira - oldRate) / oldRate) * 100);
    return {
      finalKobo: finalNaira * 100,
      clamped,
      pctShift: pctShift.toFixed(1),
      requiresConfirm: pctShift > 15,
    };
  }, [demoFxNaira]);

  // Real NTA 2025 WHT calculation using production accounting engine
  const whtSim = useMemo(
    () =>
      calculateWht2025Kobo({
        netAmountKobo: 500_000_00,
        inputVatKobo: 0,
        whtCategory: demoWhtCat,
        hasVendorTin: demoHasTin,
        isResident: true,
      }),
    [demoWhtCat, demoHasTin]
  );

  const activeModuleMeta =
    ADMIN_MODULES.find((m) => m.id === activeModule) ?? ADMIN_MODULES[0];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      {/* Clean Light Editorial Header (No unnecessary black hero box) */}
      <div className="flex flex-col justify-between gap-4 border-b border-line pb-6 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-medium text-accent">Staff &amp; Role Guide</span>
            <span>/</span>
            <span>Your role: {ROLE_TEMPLATES[primaryRole]?.label ?? primaryRole}</span>
            {staffMember?.staff_code && (
              <>
                <span>/</span>
                <span className="font-mono-tabular">{staffMember.staff_code}</span>
              </>
            )}
            <span>/</span>
            <span>Device: {device.deviceLabel}</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            ERP Operations &amp; 11-Role Handbook
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Inspect what each of the 11 staff roles can and cannot access, then click through the
            interactive module previews below to practice every workflow safely.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to={activeModuleMeta.route}>
            <Button size="sm">
              <span>Open {activeModuleMeta.short}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Link to="/guide">
            <Button size="sm" variant="secondary">
              Buyer Guide
            </Button>
          </Link>
        </div>
      </div>

      {/* SECTION 1: 11-ROLE INSPECTOR (Direct from ROLE_TEMPLATES) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">1. Role Permissions &amp; Boundaries</h2>
            <p className="text-xs text-ink-muted">
              Select any of the 11 ERP roles to see its exact pages, duties, and security limits.
            </p>
          </div>
          {selectedRole !== primaryRole && (
            <button
              type="button"
              onClick={() => {
                setSelectedRole(primaryRole);
                setActiveModule(ROLE_PRIMARY_MODULES[primaryRole]?.[0] ?? 'catalog');
              }}
              className="text-xs font-medium text-accent hover:underline"
            >
              Reset to my role ({ROLE_TEMPLATES[primaryRole]?.label})
            </button>
          )}
        </div>

        {/* Clean Role Switcher Strip */}
        <div className="flex flex-wrap gap-1.5">
          {ORDERED_ROLE_CODES.map((code) => {
            const tpl = ROLE_TEMPLATES[code];
            const isSelected = selectedRole === code;
            const isMine = staffRoles.includes(code);
            return (
              <button
                key={code}
                type="button"
                onClick={() => {
                  setSelectedRole(code);
                  const rec = ROLE_PRIMARY_MODULES[code];
                  if (rec && !rec.includes(activeModule)) {
                    setActiveModule(rec[0]);
                  }
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'border-brand bg-brand text-brand-ink'
                    : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <span>{tpl.label}</span>
                {isMine && (
                  <span className={`ml-1.5 text-[10px] ${isSelected ? 'opacity-80' : 'text-accent'}`}>
                    (You)
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Role Details Card */}
        <div className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-ink">{roleTemplate.label}</h3>
                <span className="rounded bg-surface-soft px-2 py-0.5 font-mono-tabular text-[11px] text-ink-muted">
                  {roleTemplate.code}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">{roleTemplate.description}</p>
              <div className="rounded-lg bg-surface-soft p-3 text-xs">
                <span className="font-semibold text-ink">Best for: </span>
                <span className="text-ink-muted">{roleTemplate.bestFor}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge tone={roleCanViewCosts ? 'info' : 'neutral'}>
                  {roleCanViewCosts ? 'Can view unit costs & P&L' : 'Unit costs & supplier vault hidden'}
                </StatusBadge>
                <StatusBadge tone="neutral">
                  {roleTemplate.permissions.includes('*')
                    ? 'Full authority'
                    : `${roleTemplate.permissions.length} permissions`}
                </StatusBadge>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Allowed ERP Pages
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {roleTemplate.canAccessPages.map((page) => (
                    <span
                      key={page}
                      className="rounded-md border border-line bg-surface-soft px-2 py-0.5 text-[11px] text-ink"
                    >
                      {page}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              <div className="rounded-lg border border-line bg-surface-soft/50 p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Key Responsibilities</span>
                </div>
                <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-muted">
                  {roleTemplate.keyResponsibilities.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-line bg-surface-soft/50 p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Lock className="h-4 w-4 text-amber-600" />
                  <span>Built-In Restrictions</span>
                </div>
                <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-ink-muted">
                  {roleTemplate.restrictions.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: INTERACTIVE ERP MODULE WALKTHROUGHS */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-ink">2. Interactive ERP Module Walkthroughs</h2>
          <p className="text-xs text-ink-muted">
            Modules relevant to {roleTemplate.label} are marked with a dot. Click around safely; nothing changes live data.
          </p>
        </div>

        <nav
          aria-label="ERP guide modules"
          className="flex gap-1.5 overflow-x-auto border-b border-line pb-3"
        >
          {ADMIN_MODULES.map((mod) => {
            const active = activeModule === mod.id;
            const relevant = recommendedModules.includes(mod.id);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveModule(mod.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-brand text-brand-ink'
                    : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
                }`}
              >
                {relevant && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-300' : 'bg-accent'}`}
                    aria-hidden="true"
                  />
                )}
                <span>{mod.label}</span>
              </button>
            );
          })}
        </nav>

        {/* MODULE 1: UNIFIED CATALOG, SPECS, MEDIA & FX */}
        {activeModule === 'catalog' && (
          <InteractiveScreenFrame
            screenTitle="Unified Product Studio (Specs, Photos/Video, SKUs) & Master FX"
            routeBadge="myelectrade.com/admin/catalog"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CATALOG}
            activeHotspotId={hsCatalog}
            onSelectHotspot={setHsCatalog}
          >
            <div className="space-y-4">
              {/* 1. Specs vs SKU Interactive Switcher */}
              <div
                className={`space-y-3 rounded-lg border p-3.5 transition-colors ${
                  hsCatalog === 'specs_vs_sku' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-line bg-surface-soft p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setDemoSpecView('specs');
                        setHsCatalog('specs_vs_sku');
                      }}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        demoSpecView === 'specs' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted'
                      }`}
                    >
                      Device Specs (Model)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDemoSpecView('sku');
                        setHsCatalog('specs_vs_sku');
                      }}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        demoSpecView === 'sku' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted'
                      }`}
                    >
                      SKU Variants (Sellable Options)
                    </button>
                  </div>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsCatalog === 'specs_vs_sku'}
                    label="Device specs vs SKU variants"
                    onClick={() => setHsCatalog('specs_vs_sku')}
                  />
                </div>

                {demoSpecView === 'specs' ? (
                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <div className="rounded-lg bg-surface-soft px-3 py-2">
                      <span className="text-ink-muted">Display: </span>
                      <span className="font-medium text-ink">6.7-inch OLED 120Hz</span>
                    </div>
                    <div className="rounded-lg bg-surface-soft px-3 py-2">
                      <span className="text-ink-muted">Processor: </span>
                      <span className="font-medium text-ink">Apple A17 Pro</span>
                    </div>
                    <div className="rounded-lg bg-surface-soft px-3 py-2">
                      <span className="text-ink-muted">Camera: </span>
                      <span className="font-medium text-ink">48MP Main + 5x Telephoto</span>
                    </div>
                    <div className="rounded-lg bg-surface-soft px-3 py-2">
                      <span className="text-ink-muted">Battery: </span>
                      <span className="font-medium text-ink">4422 mAh (85%+ QA health)</span>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-line rounded-lg border border-line bg-surface-soft text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-mono-tabular font-semibold text-ink">APL-IP15PM-256GB-NAT-GA</span>
                        <span className="ml-2 text-ink-muted">256GB / Natural Titanium / Grade A / Device Only</span>
                      </div>
                      <span className="font-mono-tabular font-semibold text-ink">NGN 1,248,000</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <span className="font-mono-tabular font-semibold text-ink">APL-IP15PM-512GB-BLK-BN</span>
                        <span className="ml-2 text-ink-muted">512GB / Black Titanium / Brand New / Factory Sealed</span>
                      </div>
                      <span className="font-mono-tabular font-semibold text-ink">NGN 1,560,000</span>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Unified Photos + 50 MB Video */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsCatalog === 'unified_media' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div>
                  <div className="font-semibold text-ink">
                    Photos &amp; Walkaround Video (Inside the Same Add / Edit Product Screen)
                  </div>
                  <p className="mt-0.5 text-ink-muted">
                    Select multiple photos (auto-WebP) and upload an MP4/MOV/WebM clip (up to 50 MB) or YouTube link before clicking Save once.
                  </p>
                </div>
                <HotspotBadge
                  stepNumber={2}
                  active={hsCatalog === 'unified_media'}
                  label="Unified photos and video upload"
                  onClick={() => setHsCatalog('unified_media')}
                />
              </div>

              {/* 3. Live FX Dry-Run Slider */}
              <div
                className={`space-y-2.5 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsCatalog === 'fx_guard' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    Master FX Dry-Run Preview (Base USD 780 / Hidden Floor NGN 1,150,000)
                  </span>
                  <HotspotBadge
                    stepNumber={3}
                    active={hsCatalog === 'fx_guard'}
                    label="Master FX dry-run and floor guard"
                    onClick={() => setHsCatalog('fx_guard')}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="range"
                    min={1200}
                    max={2100}
                    step={25}
                    value={demoFxNaira}
                    onChange={(e) => {
                      setDemoFxNaira(Number(e.target.value));
                      setHsCatalog('fx_guard');
                    }}
                    aria-label="Simulated NGN per USD rate"
                    className="flex-1 accent-emerald-600"
                  />
                  <span className="font-mono-tabular font-bold text-ink">
                    NGN {demoFxNaira.toLocaleString('en-NG')} / USD
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-soft px-3 py-2">
                  <div>
                    <span className="text-ink-muted">Proposed SKU Price: </span>
                    <span className="font-mono-tabular font-bold text-ink">
                      {formatNairaFromKobo(fxSim.finalKobo)}
                    </span>
                    <span className="ml-2 text-ink-muted">({fxSim.pctShift}% shift)</span>
                  </div>
                  <div className="flex gap-1.5">
                    {fxSim.clamped && <StatusBadge tone="warning">Clamped to Floor</StatusBadge>}
                    {fxSim.requiresConfirm && (
                      <StatusBadge tone="danger">Over 15%: Confirmation Required</StatusBadge>
                    )}
                    {!fxSim.clamped && !fxSim.requiresConfirm && (
                      <StatusBadge tone="success">Safe to Commit</StatusBadge>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 2: PROCUREMENT INTAKE & WMS DISPATCH */}
        {activeModule === 'wms' && (
          <InteractiveScreenFrame
            screenTitle="Serialized Barcode Intake, Picking & Hub Handover"
            routeBadge="myelectrade.com/admin/procurement & /admin/wms"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_WMS}
            activeHotspotId={hsWms}
            onSelectHotspot={setHsWms}
          >
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    { id: 'intake', hs: 'intake', step: 1, title: '1. GRN Barcode Scan', sub: '/admin/procurement' },
                    { id: 'pick', hs: 'pick', step: 2, title: '2. Atomic Order Pick', sub: '/admin/wms' },
                    { id: 'pin', hs: 'handover', step: 3, title: '3. PIN / Waybill Release', sub: '/admin/wms' },
                  ] as const
                ).map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => {
                      setDemoWmsStage(stage.id);
                      setHsWms(stage.hs);
                    }}
                    className={`flex items-center justify-between rounded-lg border p-3 text-left text-xs transition-colors ${
                      demoWmsStage === stage.id
                        ? 'border-accent bg-tint/40 text-ink'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-ink">{stage.title}</div>
                      <div className="font-mono-tabular text-[11px] text-ink-muted">{stage.sub}</div>
                    </div>
                    <HotspotBadge
                      stepNumber={stage.step}
                      active={hsWms === stage.hs}
                      label={stage.title}
                      onClick={() => {
                        setDemoWmsStage(stage.id);
                        setHsWms(stage.hs);
                      }}
                    />
                  </button>
                ))}
              </div>

              <div className="rounded-lg border border-line bg-surface p-4 text-xs">
                {demoWmsStage === 'intake' && (
                  <div className="space-y-2">
                    <div className="font-semibold text-ink">USB-HID Barcode Scanner Device Intake</div>
                    <p className="text-ink-muted">
                      Select Product Variant + Warehouse + Bin, scan 15-digit IMEI or laptop serial, optionally scan tamper seal (<span className="font-mono-tabular">MET-SEAL-XXXXXX</span>) and battery %. Valid scans beep high and increment live storefront stock automatically.
                    </p>
                  </div>
                )}
                {demoWmsStage === 'pick' && (
                  <div className="space-y-2">
                    <div className="font-semibold text-ink">Paid Order Fulfillment &amp; Atomic IMEI Allocation</div>
                    <p className="text-ink-muted">
                      Open a shipment for any paid order, pick the order line, and scan each physical device. The database rejects wrong SKUs, wrong hubs, or duplicate scans before packing.
                    </p>
                  </div>
                )}
                {demoWmsStage === 'pin' && (
                  <div className="space-y-2">
                    <div className="font-semibold text-ink">One-Time 6-Digit Pickup PIN or Waybill Dispatch</div>
                    <p className="text-ink-muted">
                      Hub pickup orders issue a private 6-digit PIN directly to the buyer portal and email (never visible to warehouse staff). Enter the runner PIN at collection to mark delivered, or record Carrier Name + Waybill Number for cargo dispatch.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 3: PAYMENTS, ACCOUNTING & WHT 2025 */}
        {activeModule === 'finance' && (
          <InteractiveScreenFrame
            screenTitle="Bank Transfers, VAT Invoices, Accounting & NTA 2025 WHT"
            routeBadge="myelectrade.com/admin/payments & /admin/analytics"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_FINANCE}
            activeHotspotId={hsFin}
            onSelectHotspot={setHsFin}
          >
            <div className="space-y-4">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsFin === 'transfers' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div>
                  <div className="font-semibold text-ink">Pending Bank Transfers &amp; Sequential VAT Invoices</div>
                  <p className="mt-0.5 text-ink-muted">
                    Verify NIP Session ID + amount via private signed receipt link. Confirming full payment auto-issues a Sequential VAT Invoice and alerts the buyer.
                  </p>
                </div>
                <HotspotBadge
                  stepNumber={1}
                  active={hsFin === 'transfers'}
                  label="Confirm transfers and manage holds"
                  onClick={() => setHsFin('transfers')}
                />
              </div>

              {/* Live Production NTA 2025 WHT Calculator */}
              <div
                className={`space-y-3 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsFin === 'wht' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    Live NTA 2025 WHT Engine (Sample NGN 500,000 Resident Vendor Bill)
                  </span>
                  <HotspotBadge
                    stepNumber={2}
                    active={hsFin === 'wht'}
                    label="NTA 2025 WHT calculator"
                    onClick={() => setHsFin('wht')}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'goods', label: 'Goods (2%)' },
                      { id: 'professional', label: 'Services (5%)' },
                      { id: 'rent', label: 'Rent (10%)' },
                    ] as const
                  ).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setDemoWhtCat(c.id);
                        setHsFin('wht');
                      }}
                      className={`rounded-lg border px-2.5 py-1 font-medium ${
                        demoWhtCat === c.id
                          ? 'border-accent bg-tint text-ink'
                          : 'border-line bg-surface-soft text-ink-muted'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                  <label className="ml-auto flex cursor-pointer items-center gap-2 font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={demoHasTin}
                      onChange={(e) => {
                        setDemoHasTin(e.target.checked);
                        setHsFin('wht');
                      }}
                    />
                    <span>Vendor has valid TIN</span>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface-soft p-3 font-mono-tabular">
                  <div>
                    <div className="text-[11px] text-ink-muted">Applied Rate</div>
                    <div className="font-bold text-ink">
                      {whtSim.ratePct}% {whtSim.noTinPenaltyApplied ? '(2x No-TIN)' : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-muted">WHT Withheld</div>
                    <div className="font-bold text-amber-700 dark:text-amber-300">
                      {formatNairaFromKobo(whtSim.whtAmountKobo)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-muted">Net to Vendor</div>
                    <div className="font-bold text-accent">
                      {formatNairaFromKobo(whtSim.netPayableToVendorKobo)}
                    </div>
                  </div>
                </div>
              </div>

              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsFin === 'requests' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div>
                  <div className="font-semibold text-ink">Staff Hub Expense Requests</div>
                  <p className="mt-0.5 text-ink-muted">
                    Any active staff member can submit hub expense requests; Finance Controller or Owner approves and logs payout reference.
                  </p>
                </div>
                <HotspotBadge
                  stepNumber={3}
                  active={hsFin === 'requests'}
                  label="Staff expense requests"
                  onClick={() => setHsFin('requests')}
                />
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 4: CLIENTS, KYB, SUPPORT CHAT & WARRANTY */}
        {activeModule === 'crm' && (
          <InteractiveScreenFrame
            screenTitle="Clients, CAC Verification, Support Inbox & Warranty"
            routeBadge="myelectrade.com/admin/crm & /admin/messages"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CRM}
            activeHotspotId={hsCrm}
            onSelectHotspot={setHsCrm}
          >
            <div className={`grid gap-3.5 ${isCompact ? 'grid-cols-1' : 'grid-cols-3'}`}>
              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsCrm === 'kyb_dir' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">CAC Review &amp; Directory</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsCrm === 'kyb_dir'}
                    label="CAC review and client directory"
                    onClick={() => setHsCrm('kyb_dir')}
                  />
                </div>
                <p className="text-ink-muted">
                  Approve/reject CAC docs, adjust hold limits, set 7-day cooldowns, print Client Statements, and log immutable call/visit notes.
                </p>
              </div>

              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsCrm === 'inbox' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">Support Inbox &amp; Outreach</span>
                  <HotspotBadge
                    stepNumber={2}
                    active={hsCrm === 'inbox'}
                    label="Support chat and proactive outreach"
                    onClick={() => setHsCrm('inbox')}
                  />
                </div>
                <p className="text-ink-muted">
                  Reply to buyer threads or start proactive conversations with optional email alerts and media attachments up to 50 MB.
                </p>
              </div>

              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsCrm === 'rma' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">Warranty RMA &amp; Waitlist</span>
                  <HotspotBadge
                    stepNumber={3}
                    active={hsCrm === 'rma'}
                    label="Warranty claims and restock demand"
                    onClick={() => setHsCrm('rma')}
                  />
                </div>
                <p className="text-ink-muted">
                  Inspect claims (A+ 90d, A 60d, B 30d; seal intact + Activation Lock off) and review buyer restock demand requests.
                </p>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 5: MARKETING & BROADCASTS */}
        {activeModule === 'marketing' && (
          <InteractiveScreenFrame
            screenTitle="Marketing Segments, Resend Broadcasts & Buyer Scoring"
            routeBadge="myelectrade.com/admin/marketing"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_MARKETING}
            activeHotspotId={hsMkt}
            onSelectHotspot={setHsMkt}
          >
            <div className="space-y-4">
              <div
                className={`space-y-2.5 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsMkt === 'segments' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Smart Audience Segments (Opt-In Only)</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsMkt === 'segments'}
                    label="8 smart audience segments"
                    onClick={() => setHsMkt('segments')}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all_subscribed', label: 'All Subscribed' },
                    { id: 'verified_resellers', label: 'Verified Resellers' },
                    { id: 'vip_buyers', label: 'VIP Buyers' },
                    { id: 'dormant_30d', label: 'Dormant 30d+' },
                    { id: 'restock_waitlist', label: 'Restock Waitlist' },
                    { id: 'account_corporate', label: 'Corporate Buyers' },
                  ].map((seg) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setDemoSegment(seg.id);
                        setHsMkt('segments');
                      }}
                      className={`rounded-md border px-2.5 py-1 font-medium ${
                        demoSegment === seg.id
                          ? 'border-accent bg-tint text-ink'
                          : 'border-line bg-surface-soft text-ink-muted'
                      }`}
                    >
                      {seg.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsMkt === 'broadcast' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div>
                  <div className="font-semibold text-ink">Test Email Preview, Live Broadcast &amp; Promo Codes</div>
                  <p className="mt-0.5 text-ink-muted">
                    Send a test email to yourself first, then dispatch via Resend with webhook tracking (delivered, opens, clicks, bounces), optional in-app alerts, and 0-100 buyer engagement scores.
                  </p>
                </div>
                <HotspotBadge
                  stepNumber={2}
                  active={hsMkt === 'broadcast'}
                  label="Test email and live broadcast"
                  onClick={() => setHsMkt('broadcast')}
                />
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* MODULE 6: STAFF RBAC, MULTI-HUB & SECURITY */}
        {activeModule === 'security' && (
          <InteractiveScreenFrame
            screenTitle="Staff Roles, Warehouse Scoping, Governance & Audit Log"
            routeBadge="myelectrade.com/admin/security"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_SECURITY}
            activeHotspotId={hsSec}
            onSelectHotspot={setHsSec}
          >
            <div className={`grid gap-3.5 ${isCompact ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSec === 'rbac' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">11-Role RBAC &amp; Segregation of Duties</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsSec === 'rbac'}
                    label="Staff RBAC and Segregation of Duties"
                    onClick={() => setHsSec('rbac')}
                  />
                </div>
                <p className="text-ink-muted">
                  Promote signed-in emails to staff, scope them to specific warehouse hubs, and preview permissions first. Non-owners are blocked from holding both Pick/Dispatch and Payment Confirmation.
                </p>
              </div>

              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSec === 'hubs_gov' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-ink">Hubs, Governance, MFA &amp; Audit Trail</span>
                  <HotspotBadge
                    stepNumber={2}
                    active={hsSec === 'hubs_gov'}
                    label="Hubs, governance, MFA and audit trail"
                    onClick={() => setHsSec('hubs_gov')}
                  />
                </div>
                <p className="text-ink-muted">
                  Add hubs, toggle Solo Owner vs. Dual Control governance, configure VAT mode, enroll TOTP MFA, edit Role SOPs, and inspect the immutable Audit Log. Admin sessions lock after 30 minutes idle.
                </p>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}
      </section>

      {/* Bottom Device & Security Quick Reference */}
      <div className="grid gap-4 border-t border-line pt-6 text-xs sm:grid-cols-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-accent" />
            <span>Working on Your {device.deviceLabel}</span>
          </div>
          <p className="leading-relaxed text-ink-muted">{device.navHint}</p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-ink">Need to Edit Role Checklists?</div>
          <p className="leading-relaxed text-ink-muted">
            Owners can update each role&apos;s daily checklist, SLA targets, and reporting cadence under{' '}
            <Link to="/admin/security" className="font-medium text-accent hover:underline">
              Staff &amp; Settings
            </Link>
            .
          </p>
        </div>
      </div>
    </div>
  );
};
