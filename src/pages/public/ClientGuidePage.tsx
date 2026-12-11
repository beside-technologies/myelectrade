import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  FileText,
  KeyRound,
  MessageSquare,
  Paperclip,
  PlayCircle,
  Printer,
  ShieldCheck,
  ShoppingCart,
  Store,
  Upload,
  UserCheck,
} from 'lucide-react';
import { useDeviceProfile, type DeviceKind } from '../../lib/deviceDetect.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { DEFAULT_VOLUME_TIERS } from '../../lib/pricing.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  HotspotBadge,
  InteractiveScreenFrame,
  type GuideHotspot,
} from '../../components/guide/InteractiveScreenFrame.tsx';

type ClientChapterId = 'onboarding' | 'catalog' | 'checkout' | 'payments' | 'pickup_support';

const CLIENT_CHAPTERS: Array<{ id: ClientChapterId; num: string; title: string; short: string }> = [
  { id: 'onboarding', num: '01', title: 'Sign-In & Account Types', short: 'Account Setup' },
  { id: 'catalog', num: '02', title: 'Browsing, Grades & Bulk Pricing', short: 'Store & Bulk' },
  { id: 'checkout', num: '03', title: 'Cart, Pro-Forma & 60-Min Hold', short: 'Checkout' },
  { id: 'payments', num: '04', title: 'Bank Transfer, Split Pay & Invoices', short: 'Payments' },
  { id: 'pickup_support', num: '05', title: 'CAC, Pickup PIN, Chat & Warranty', short: 'Pickup & Help' },
];

const HOTSPOTS_ONBOARDING: GuideHotspot[] = [
  {
    id: 'otp',
    stepNumber: 1,
    title: '6-Digit Email OTP + Human Check',
    summary:
      'Enter your email, pass the quick Cloudflare Turnstile check, and type the 6-digit code sent from mail.myelectrade.com. No password to forget.',
    mobileTip: 'Switch quickly to your email app, copy the 6-digit code, and paste it directly into the first box.',
    tabletTip: 'Keep your email app in split view or copy the 6-digit code to sign in within seconds.',
    desktopTip: 'Paste the full 6-digit code directly into the code field and press Enter.',
  },
  {
    id: 'acct_type',
    stepNumber: 2,
    title: 'Choose Your Account Type',
    summary:
      'Account type starts unselected so you never pick the wrong profile by mistake. Choose Individual, Wholesale Reseller, or Corporate Buyer. You can switch later anytime in Account Settings.',
    mobileTip: 'Tap any of the 3 account cards to compare limits before tapping Continue.',
    tabletTip: 'Tap a card to preview what optional business fields appear in Stage 3.',
    desktopTip: 'Click any account card in the preview to see how onboarding stages adapt.',
  },
  {
    id: 'skip_fast',
    stepNumber: 3,
    title: 'Fast 3-Stage Onboarding',
    summary:
      'Only Account Type and Phone Number are required to enter the portal. Name, city, shop name, CAC number, and TIN can be skipped now and finished later inside Account & Verification.',
    mobileTip: 'Tap "Skip optional steps" on mobile to jump straight into shopping in under 30 seconds.',
    tabletTip: 'Fill Stage 1 and tap Continue or Skip to Portal right away.',
    desktopTip: 'Complete Stage 1 to start ordering immediately; optional profile reminders stay visible in your dashboard.',
  },
];

const HOTSPOTS_CATALOG: GuideHotspot[] = [
  {
    id: 'gallery',
    stepNumber: 1,
    title: 'Photo Gallery & Walkaround Video',
    summary:
      'Tap any photo thumbnail to inspect real hub tray photos, cover shots, and QA diagnostics. When a walkaround video is attached, play it directly on the product page.',
    mobileTip: 'Tap thumbnails below the main photo and tap Play to watch walkaround videos full-screen on your phone.',
    tabletTip: 'Tap thumbnails to switch views and play embedded walkaround clips cleanly inline.',
    desktopTip: 'Click thumbnails to swap the main showcase image or stream the embedded video player.',
  },
  {
    id: 'specs',
    stepNumber: 2,
    title: 'Clear Condition Grade & SIM Spec',
    summary:
      'Every variant lists exact storage, color, SIM type (UK/EU Physical + eSIM, US eSIM Only, HK Dual Physical), network unlock status, and warranty grade (Brand New, A+, A, B, or D clearance).',
    mobileTip: 'Use the Grade and SIM dropdown filters to narrow long variant lists cleanly on small screens.',
    tabletTip: 'Filter by Grade and SIM spec, then compare rows side by side.',
    desktopTip: 'Compare all storage and color rows at once in the desktop variant matrix.',
  },
  {
    id: 'bulk_qty',
    stepNumber: 3,
    title: 'Automatic Volume Discounts',
    summary:
      'Mix different storage sizes and colors inside the same Condition Grade and SIM spec. As total units reach 3+, 10+, or 50+, unit prices drop automatically.',
    mobileTip: 'Tap the + and - buttons to watch the discount tier and savings update immediately.',
    tabletTip: 'Adjust unit counts across variants and check the live tier badge above the cart button.',
    desktopTip: 'Click + or type quantities directly to hit 3+, 10+, or 50+ wholesale pricing tiers.',
  },
];

const HOTSPOTS_CHECKOUT: GuideHotspot[] = [
  {
    id: 'pfi_vs_order',
    stepNumber: 1,
    title: 'Pro-Forma Invoice vs Placing an Order',
    summary:
      'Export a 6-hour Pro-Forma Invoice (PDF or WhatsApp) anytime for internal approval without locking stock. When ready to pay, click Confirm Order to reserve live stock for 60 minutes.',
    mobileTip: 'Tap "Share on WhatsApp" to send your exact cart summary straight to a partner or finance lead.',
    tabletTip: 'Use Export Pro-Forma to print or save a PDF before confirming your order.',
    desktopTip: 'Export a printable PDF Pro-Forma or click Confirm Order to lock inventory for 60 minutes.',
  },
  {
    id: 'delivery',
    stepNumber: 2,
    title: 'Pick Hub Pickup or Nationwide Delivery',
    summary:
      'Select Free Warehouse Hub Pickup (choose which active hub city you want), Local Hub Bonded Dispatch, Interstate Cargo, or Insured Interstate Cargo.',
    mobileTip: 'Tap your preferred delivery card; if choosing Hub Pickup, pick your hub from the dropdown.',
    tabletTip: 'Compare transit fees and pickup hubs directly inside the Delivery Option card.',
    desktopTip: 'Choose your hub or delivery zone; shipping fees add cleanly to the live order total.',
  },
  {
    id: 'bank_unlock',
    stepNumber: 3,
    title: '60-Minute Hold & Bank Details Unlock',
    summary:
      'Corporate settlement bank account numbers stay hidden until you place an order inside your signed-in account. This protects buyers against fake accounts and phishing.',
    mobileTip: 'Once confirmed, copy the account number and reference straight into your mobile banking app.',
    tabletTip: 'Keep the order page open while transferring so you can upload your receipt immediately.',
    desktopTip: 'Note the 60-minute hold timer: 3 expired unpaid holds in 7 days temporarily pauses hold priority.',
  },
];

const HOTSPOTS_PAYMENTS: GuideHotspot[] = [
  {
    id: 'tranches',
    stepNumber: 1,
    title: 'Split Payments Across Multiple Transfers',
    summary:
      'Buying in bulk above a single bank transfer limit? Send multiple transfers from one or more accounts and upload each transfer receipt against the same order.',
    mobileTip: 'Screenshot each bank alert on your phone and upload them one by one under the order.',
    tabletTip: 'Upload JPG, PNG, or PDF bank receipts; the remaining Naira balance updates after each tranche.',
    desktopTip: 'Attach each NIP transfer receipt with the exact Naira amount and sender name so Finance confirms fast.',
  },
  {
    id: 'finance_confirm',
    stepNumber: 2,
    title: 'Finance Verification & Automatic Invoicing',
    summary:
      'Our Finance desk verifies each transfer against corporate bank alerts. As soon as your order is fully paid, the status moves to Paid and your official Tax Invoice is issued.',
    mobileTip: 'You receive both an in-app bell alert and a branded email the moment Finance confirms payment.',
    tabletTip: 'Check Orders & Transfers anytime to track pending review vs confirmed tranches.',
    desktopTip: 'Watch the paid progress bar reach 100% and trigger warehouse IMEI picking automatically.',
  },
  {
    id: 'docs',
    stepNumber: 3,
    title: 'Print Tax Invoice, Receipt & Statement',
    summary:
      'Download or print your official VAT Tax Invoice, Payment Receipt, or full Account Statement directly from your order or account page.',
    mobileTip: 'Tap Print / Save PDF and choose "Save as PDF" from your phone print sheet.',
    tabletTip: 'Open clean printable documents in a fresh tab ready for AirPrint or PDF export.',
    desktopTip: 'Click Tax Invoice, Receipt, or Account Statement to open a print-ready A4 document.',
  },
];

const HOTSPOTS_PICKUP_SUPPORT: GuideHotspot[] = [
  {
    id: 'cac_upgrade',
    stepNumber: 1,
    title: 'Upload CAC to Unlock 50-Unit Holds',
    summary:
      'Under Account & Verification, upload your CAC Certificate, TIN, or Director ID (PDF/JPG/PNG up to 10 MB). Once verified, your soft-hold limit jumps to 50 units and Authorized Runners unlock.',
    mobileTip: 'Snap a clear photo of your CAC certificate with your phone camera and submit it directly.',
    tabletTip: 'Upload PDF or photo copies under the Business Verification tab and track reviewer notes.',
    desktopTip: 'Upload scanned CAC or TIN PDFs; status changes from Under Review to Verified with instant alert.',
  },
  {
    id: 'pickup_pin',
    stepNumber: 2,
    title: 'Private 6-Digit Pickup PIN & Runners',
    summary:
      'When your order is packed, a one-time 6-digit Pickup PIN appears privately inside your order page. Share it only with the authorized runner collecting your box at the counter.',
    mobileTip: 'Open your order page to copy the 6-digit PIN and send it to your runner only when they arrive.',
    tabletTip: 'Manage your trusted pickup reps under Account -> Authorized Runners.',
    desktopTip: 'Every packed shipment also lists exact IMEI/serial numbers and tamper seal IDs before handover.',
  },
  {
    id: 'chat_warranty',
    stepNumber: 3,
    title: '50 MB Support Chat, IMEI Check & Warranty',
    summary:
      'Message our team anytime inside Messages with photos, PDFs, or videos up to 50 MB (including continuous unboxing videos for interstate deliveries). Open warranty RMAs when the seal is intact and Activation Lock is off.',
    mobileTip: 'Record an unbroken unboxing video right on your phone and upload up to 50 MB directly in Messages.',
    tabletTip: 'Switch between Messages, Notifications, and Warranty Claims from the left menu.',
    desktopTip: 'Your resale customers can verify device authenticity anytime on /verify without seeing your buy price.',
  },
];

export const ClientGuidePage: React.FC = () => {
  const { user, isStaff } = useAuth();
  const device = useDeviceProfile();

  const [deviceOverride, setDeviceOverride] = useState<'auto' | DeviceKind>('auto');
  const effectiveDevice: DeviceKind =
    deviceOverride === 'auto' ? device.detectedDevice : deviceOverride;

  const [chapter, setChapter] = useState<ClientChapterId>('onboarding');

  // Chapter 1 sandbox state
  const [hs1, setHs1] = useState('otp');
  const [simAcctType, setSimAcctType] = useState<'individual' | 'dealer' | 'corporate'>('dealer');

  // Chapter 2 sandbox state
  const [hs2, setHs2] = useState('gallery');
  const [simMediaMode, setSimMediaMode] = useState<'photo1' | 'photo2' | 'video'>('photo1');
  const [simGrade, setSimGrade] = useState<'Brand New' | 'Grade A+' | 'Grade A'>('Grade A');
  const [simQty, setSimQty] = useState(10);

  // Chapter 3 sandbox state
  const [hs3, setHs3] = useState('pfi_vs_order');
  const [simDelivery, setSimDelivery] = useState<'hub_pickup' | 'local_courier' | 'interstate'>('hub_pickup');
  const [simHub, setSimHub] = useState('Primary Fulfillment Hub');
  const [simOrderLocked, setSimOrderLocked] = useState(false);

  // Chapter 4 sandbox state
  const [hs4, setHs4] = useState('tranches');
  const [simTranches, setSimTranches] = useState<number>(1);
  const [simDocPreview, setSimDocPreview] = useState<'invoice' | 'receipt' | 'statement' | null>(null);

  // Chapter 5 sandbox state
  const [hs5, setHs5] = useState('cac_upgrade');
  const [simPortalTab, setSimPortalTab] = useState<'cac' | 'pin' | 'chat'>('cac');
  const [simCacApproved, setSimCacApproved] = useState(false);
  const [simPinVisible, setSimPinVisible] = useState(false);
  const [simChatSent, setSimChatSent] = useState(false);

  const simBaseUnitKobo =
    simGrade === 'Brand New' ? 148_000_000 : simGrade === 'Grade A+' ? 128_000_000 : 115_000_000;
  const activeTier =
    [...DEFAULT_VOLUME_TIERS]
      .reverse()
      .find((t) => simQty >= t.minQty && (t.maxQty === null || simQty <= t.maxQty)) ??
    DEFAULT_VOLUME_TIERS[0];
  const simUnitAfterDiscount = Math.round(
    (simBaseUnitKobo * (10000 - activeTier.discountBps)) / 10000
  );
  const simTotalKobo = simUnitAfterDiscount * simQty;

  const isCompactFrame = effectiveDevice === 'mobile';

  return (
    <div className="bg-bg">
      {/* Guide Hero */}
      <section className="border-b border-inverse-border bg-[#0A0D12] text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#10B981]">
                Interactive Buyer &amp; Reseller Guide
              </p>
              <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-white sm:text-4xl">
                Learn MyElectrade by clicking through live screens.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
                Every workflow below includes an interactive sandbox screen you can tap and click
                around safely without placing a real order. The guide automatically adapts to your
                device.
              </p>
            </div>

            <div className="w-full rounded-xl border border-white/15 bg-[#12161F] p-4 sm:w-auto sm:min-w-[290px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-400">Your Detected Device</span>
                <span className="rounded-md bg-[#10B981]/15 px-2.5 py-0.5 font-mono-tabular text-xs font-semibold text-[#34D399]">
                  {device.deviceLabel}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{device.navHint}</p>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                <Link to={user ? '/app' : '/app/sign-in'}>
                  <Button variant="accent" size="sm">
                    <span>{user ? 'Open My Account' : 'Sign In / Join'}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
                {isStaff && (
                  <Link to="/admin/guide">
                    <Button variant="secondary" size="sm">
                      Admin Role Guide
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* Responsive Chapter Selector Strip */}
          <div className="mt-8 flex gap-2 overflow-x-auto pb-1">
            {CLIENT_CHAPTERS.map((c) => {
              const active = chapter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChapter(c.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-xl border px-4 py-2.5 text-left text-xs font-semibold transition-all ${
                    active
                      ? 'border-[#10B981] bg-[#059669] text-white shadow-sm'
                      : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="font-mono-tabular opacity-80">{c.num}</span>
                  <span className="sm:hidden">{c.short}</span>
                  <span className="hidden sm:inline">{c.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Guide Content */}
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:py-12">
        {/* CHAPTER 1: SIGN-IN & ACCOUNT TYPES */}
        {chapter === 'onboarding' && (
          <div className="space-y-6">
            <InteractiveScreenFrame
              screenTitle="Sign-In & 3-Stage Onboarding Preview"
              routeBadge="/app/sign-in -> /app/onboarding"
              effectiveDevice={effectiveDevice}
              detectedDevice={device.detectedDevice}
              deviceOverride={deviceOverride}
              onDeviceOverrideChange={setDeviceOverride}
              hotspots={HOTSPOTS_ONBOARDING}
              activeHotspotId={hs1}
              onSelectHotspot={setHs1}
            >
              <div className="space-y-4">
                {/* Simulated OTP Header */}
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs1 === 'otp' ? 'border-accent bg-tint/40' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">Step A: Passwordless 6-Digit Sign-In</div>
                    <HotspotBadge stepNumber={1} active={hs1 === 'otp'} label="6-Digit OTP" onClick={() => setHs1('otp')} />
                  </div>
                  <div className={`mt-2.5 grid gap-2 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    <div className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-xs text-ink-muted">
                      buyer@yourshop.com
                    </div>
                    <div className="rounded-lg border border-accent/35 bg-tint px-3 py-2 text-xs font-medium text-accent">
                      Turnstile Verified
                    </div>
                    <div className="rounded-lg border border-line bg-surface-soft px-3 py-2 font-mono-tabular text-xs font-bold tracking-[0.25em] text-ink">
                      482916
                    </div>
                  </div>
                </div>

                {/* Simulated Interactive Account Type Selector */}
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs1 === 'acct_type' ? 'border-accent bg-tint/40' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-ink">
                      Step B: Pick Your Account Type (Click to compare)
                    </div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hs1 === 'acct_type'}
                      label="Account Type"
                      onClick={() => setHs1('acct_type')}
                    />
                  </div>
                  <div className={`mt-3 grid gap-2.5 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    {(
                      [
                        {
                          id: 'individual',
                          title: 'Individual Buyer',
                          cap: '2-step quick setup',
                          note: 'Direct personal or single-unit orders. No CAC needed.',
                        },
                        {
                          id: 'dealer',
                          title: 'Wholesale Reseller',
                          cap: 'Up to 50-unit hold (CAC)',
                          note: 'Unlock bulk tiers, CAC verification, and pickup runners.',
                        },
                        {
                          id: 'corporate',
                          title: 'Corporate Buyer',
                          cap: 'VAT / TIN invoicing',
                          note: 'Company billing name, RC/TIN on Tax Invoices & statements.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = simAcctType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSimAcctType(opt.id);
                            setHs1('acct_type');
                          }}
                          className={`rounded-lg border p-3 text-left transition-all ${
                            active
                              ? 'border-accent bg-tint ring-2 ring-accent/25'
                              : 'border-line bg-surface-soft hover:border-line-strong'
                          }`}
                        >
                          <div className="text-xs font-bold text-ink">{opt.title}</div>
                          <div className="mt-0.5 text-[11px] font-semibold text-accent">{opt.cap}</div>
                          <p className="mt-1 text-[11px] text-ink-muted">{opt.note}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Simulated Fast Skip Footer */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                    hs1 === 'skip_fast' ? 'border-accent bg-tint/40' : 'border-line bg-surface'
                  }`}
                >
                  <div className="text-xs text-ink-muted">
                    Selected:{' '}
                    <strong className="text-ink">
                      {simAcctType === 'individual'
                        ? 'Individual (2 stages max)'
                        : simAcctType === 'dealer'
                          ? 'Wholesale Reseller (Shop & CAC optional in Stage 3)'
                          : 'Corporate Buyer (Company RC & TIN optional in Stage 3)'}
                    </strong>
                  </div>
                  <div className="flex items-center gap-2">
                    <HotspotBadge
                      stepNumber={3}
                      active={hs1 === 'skip_fast'}
                      label="Fast Onboarding"
                      onClick={() => setHs1('skip_fast')}
                    />
                    <span className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink">
                      Skip Optional &amp; Enter Store
                    </span>
                  </div>
                </div>
              </div>
            </InteractiveScreenFrame>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-sm font-bold text-ink">No Passwords to Lose</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  Every login uses a fresh 6-digit code sent from mail.myelectrade.com plus
                  Cloudflare Turnstile bot protection so unauthorized scripts cannot lock your
                  account.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-sm font-bold text-ink">Switch Account Type Anytime</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  Started as an Individual Buyer and later registered a phone shop or company? Open
                  Account &amp; Verification to switch to Wholesale Reseller or Corporate Buyer
                  without losing your order history.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-sm font-bold text-ink">Device Tip ({device.deviceLabel})</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{device.uploadHint}</p>
              </div>
            </div>
          </div>
        )}

        {/* CHAPTER 2: BROWSING, GRADES, VIDEOS & BULK PRICING */}
        {chapter === 'catalog' && (
          <div className="space-y-6">
            <InteractiveScreenFrame
              screenTitle="Live Product Page, Video & Bulk Pricing Preview"
              routeBadge="/catalog -> /catalog/:slug"
              effectiveDevice={effectiveDevice}
              detectedDevice={device.detectedDevice}
              deviceOverride={deviceOverride}
              onDeviceOverrideChange={setDeviceOverride}
              hotspots={HOTSPOTS_CATALOG}
              activeHotspotId={hs2}
              onSelectHotspot={setHs2}
            >
              <div className={`grid gap-4 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-12'}`}>
                {/* Left Gallery + Video Switcher */}
                <div
                  className={`space-y-2.5 rounded-xl border p-3 transition-colors ${
                    isCompactFrame ? '' : 'col-span-5'
                  } ${hs2 === 'gallery' ? 'border-accent bg-tint/30' : 'border-line bg-surface'}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-ink-muted">Photos &amp; Video</span>
                    <HotspotBadge
                      stepNumber={1}
                      active={hs2 === 'gallery'}
                      label="Gallery and Video"
                      onClick={() => setHs2('gallery')}
                    />
                  </div>
                  <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-[#EAEEF2]">
                    {simMediaMode === 'video' ? (
                      <div className="flex h-full flex-col items-center justify-center bg-[#0D1015] p-4 text-center text-white">
                        <PlayCircle className="h-10 w-10 text-[#10B981]" />
                        <div className="mt-2 text-xs font-semibold">Walkaround Video Player</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          Streams 50 MB hub clips or YouTube embeds inline
                        </div>
                      </div>
                    ) : (
                      <img
                        src={
                          simMediaMode === 'photo1'
                            ? '/store/cat-smartphones.jpg'
                            : '/store/hero-electronics.jpg'
                        }
                        alt="Sample product preview"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'photo1', label: 'Cover' },
                        { id: 'photo2', label: 'Lineup' },
                        { id: 'video', label: 'Video' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSimMediaMode(m.id);
                          setHs2('gallery');
                        }}
                        className={`rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                          simMediaMode === m.id
                            ? 'border-accent bg-tint text-accent'
                            : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Right Variant & Bulk Tier Controls */}
                <div className={`space-y-3 ${isCompactFrame ? '' : 'col-span-7'}`}>
                  <div
                    className={`rounded-xl border p-3.5 transition-colors ${
                      hs2 === 'specs' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase text-accent">Sample Model</div>
                        <div className="text-sm font-bold text-ink">Flagship Pro 256GB (UK/EU Physical + eSIM)</div>
                      </div>
                      <HotspotBadge
                        stepNumber={2}
                        active={hs2 === 'specs'}
                        label="Grade and SIM Spec"
                        onClick={() => setHs2('specs')}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(['Brand New', 'Grade A+', 'Grade A'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            setSimGrade(g);
                            setHs2('specs');
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                            simGrade === g
                              ? 'bg-brand text-brand-ink'
                              : 'border border-line bg-surface-soft text-ink-muted hover:text-ink'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className={`rounded-xl border p-3.5 transition-colors ${
                      hs2 === 'bulk_qty' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-ink">Interactive Bulk Quantity</div>
                      <HotspotBadge
                        stepNumber={3}
                        active={hs2 === 'bulk_qty'}
                        label="Bulk Discount"
                        onClick={() => setHs2('bulk_qty')}
                      />
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex items-center rounded-lg border border-line-strong bg-surface-soft">
                        <button
                          type="button"
                          onClick={() => {
                            setSimQty((q) => Math.max(1, q - 1));
                            setHs2('bulk_qty');
                          }}
                          className="px-3 py-1.5 text-sm font-bold text-ink hover:bg-surface-subtle"
                        >
                          -
                        </button>
                        <span className="min-w-[54px] text-center font-mono-tabular text-xs font-bold text-ink">
                          {simQty} pcs
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSimQty((q) => Math.min(60, q + 1));
                            setHs2('bulk_qty');
                          }}
                          className="px-3 py-1.5 text-sm font-bold text-ink hover:bg-surface-subtle"
                        >
                          +
                        </button>
                      </div>

                      <div className="flex gap-1">
                        {[1, 3, 10, 50].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setSimQty(preset);
                              setHs2('bulk_qty');
                            }}
                            className={`rounded px-2 py-1 font-mono-tabular text-[11px] font-semibold ${
                              simQty === preset
                                ? 'bg-accent text-white'
                                : 'border border-line bg-surface-soft text-ink-muted'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs">
                      <div>
                        <div className="text-[11px] text-ink-muted">
                          Active Tier ({(activeTier.discountBps / 100).toFixed(1)}% off)
                        </div>
                        <div className="font-mono-tabular font-bold text-accent">
                          {formatNairaFromKobo(simUnitAfterDiscount)} / unit
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-ink-muted">Cart Line Total</div>
                        <div className="font-mono-tabular font-bold text-ink">
                          {formatNairaFromKobo(simTotalKobo)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </InteractiveScreenFrame>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-sm font-bold text-ink">How Mixing Works for Bulk Tiers</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  Need 4 black 128GB units and 6 silver 256GB units of the same model, Grade A, and
                  UK/EU SIM spec? MyElectrade combines all 10 units automatically so every unit gets
                  the 10+ bulk tier price.
                </p>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <h3 className="text-sm font-bold text-ink">Out of Stock? Join the Waitlist</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                  When a variant shows 0 in stock, submit a Restock Request right on the product
                  page. Our procurement desk sees live demand counts and alerts you first when new
                  shipments pass QA.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* CHAPTER 3: CART, PRO-FORMA & 60-MIN HOLD CHECKOUT */}
        {chapter === 'checkout' && (
          <div className="space-y-6">
            <InteractiveScreenFrame
              screenTitle="Cart, Delivery Selection & 60-Minute Hold Checkout"
              routeBadge="/app/cart"
              effectiveDevice={effectiveDevice}
              detectedDevice={device.detectedDevice}
              deviceOverride={deviceOverride}
              onDeviceOverrideChange={setDeviceOverride}
              hotspots={HOTSPOTS_CHECKOUT}
              activeHotspotId={hs3}
              onSelectHotspot={setHs3}
            >
              <div className="space-y-3.5">
                {/* Action Row */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 transition-colors ${
                    hs3 === 'pfi_vs_order' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-ink">
                    <ShoppingCart className="h-4 w-4 text-accent" />
                    <span>Sample Cart: 10 Units</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <HotspotBadge
                      stepNumber={1}
                      active={hs3 === 'pfi_vs_order'}
                      label="Pro-Forma vs Order"
                      onClick={() => setHs3('pfi_vs_order')}
                    />
                    <span className="rounded-md border border-line bg-surface-soft px-2.5 py-1 text-[11px] font-semibold text-ink">
                      Export 6-Hr Pro-Forma PDF
                    </span>
                  </div>
                </div>

                {/* Delivery Picker */}
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs3 === 'delivery' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-ink">Select Delivery Method</span>
                    <HotspotBadge
                      stepNumber={2}
                      active={hs3 === 'delivery'}
                      label="Delivery Mode"
                      onClick={() => setHs3('delivery')}
                    />
                  </div>
                  <div className={`mt-2.5 grid gap-2 ${isCompactFrame ? 'grid-cols-1' : 'grid-cols-3'}`}>
                    {(
                      [
                        { id: 'hub_pickup', title: 'Hub Pickup', fee: 'Free' },
                        { id: 'local_courier', title: 'Local Courier', fee: 'NGN 5,000' },
                        { id: 'interstate', title: 'Insured Interstate', fee: 'NGN 15,000' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setSimDelivery(d.id);
                          setHs3('delivery');
                        }}
                        className={`rounded-lg border p-2.5 text-left text-xs transition-colors ${
                          simDelivery === d.id
                            ? 'border-accent bg-tint font-semibold text-ink'
                            : 'border-line bg-surface-soft text-ink-muted'
                        }`}
                      >
                        <div>{d.title}</div>
                        <div className="mt-0.5 font-mono-tabular text-[11px] text-accent">{d.fee}</div>
                      </button>
                    ))}
                  </div>
                  {simDelivery === 'hub_pickup' && (
                    <div className="mt-2.5">
                      <select
                        value={simHub}
                        onChange={(e) => setSimHub(e.target.value)}
                        aria-label="Sample pickup hub"
                        className="w-full rounded-lg border border-line-strong bg-surface-soft px-3 py-1.5 text-xs text-ink"
                      >
                        <option value="Primary Fulfillment Hub">Primary Fulfillment Hub</option>
                        <option value="Abuja Regional Hub">Abuja Regional Hub (when added)</option>
                        <option value="Port Harcourt Hub">Port Harcourt Hub (when added)</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Confirm & Bank Account Unlock */}
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs3 === 'bank_unlock' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <HotspotBadge
                        stepNumber={3}
                        active={hs3 === 'bank_unlock'}
                        label="Confirm and Unlock Bank Details"
                        onClick={() => setHs3('bank_unlock')}
                      />
                      <span className="text-xs font-bold text-ink">
                        {simOrderLocked ? 'Order Reserved (59:42 Hold Remaining)' : 'Ready to Confirm Order'}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant={simOrderLocked ? 'secondary' : 'accent'}
                      onClick={() => {
                        setSimOrderLocked((v) => !v);
                        setHs3('bank_unlock');
                      }}
                    >
                      {simOrderLocked ? 'Reset Preview' : 'Simulate Confirm Order'}
                    </Button>
                  </div>

                  {simOrderLocked ? (
                    <div className="mt-3 rounded-lg border border-accent/35 bg-[#111318] p-3 text-xs text-white">
                      <div className="text-[11px] font-semibold text-[#10B981]">
                        Verified Corporate Settlement Account Unlocked
                      </div>
                      <div className="mt-1 font-mono-tabular">
                        Bank: Configured Corporate Bank | Ref: MET-ORD-2026-000142
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        Transfer from your banking app within 60 minutes, then upload your receipt
                        below.
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-ink-muted">
                      Click "Simulate Confirm Order" to see how the 60-minute timer and corporate
                      bank account unlock securely after checkout.
                    </p>
                  )}
                </div>
              </div>
            </InteractiveScreenFrame>
          </div>
        )}

        {/* CHAPTER 4: SPLIT BANK TRANSFERS & PRINTABLE DOCS */}
        {chapter === 'payments' && (
          <div className="space-y-6">
            <InteractiveScreenFrame
              screenTitle="Multi-Tranche Bank Transfer & Printable Documents"
              routeBadge="/app/orders/:orderId"
              effectiveDevice={effectiveDevice}
              detectedDevice={device.detectedDevice}
              deviceOverride={deviceOverride}
              onDeviceOverrideChange={setDeviceOverride}
              hotspots={HOTSPOTS_PAYMENTS}
              activeHotspotId={hs4}
              onSelectHotspot={setHs4}
            >
              <div className="space-y-3.5">
                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs4 === 'tranches' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono-tabular text-xs font-bold text-ink">
                        MET-ORD-2026-000142
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        Order Total: NGN 10,000,000 | Paid:{' '}
                        <strong className="text-accent">
                          {simTranches >= 2 ? 'NGN 10,000,000 (100%)' : 'NGN 6,000,000 (60%)'}
                        </strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <HotspotBadge
                        stepNumber={1}
                        active={hs4 === 'tranches'}
                        label="Split Tranches"
                        onClick={() => setHs4('tranches')}
                      />
                      <StatusBadge tone={simTranches >= 2 ? 'success' : 'warning'}>
                        {simTranches >= 2 ? 'Paid' : 'Partially Paid'}
                      </StatusBadge>
                    </div>
                  </div>

                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-subtle">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-500"
                      style={{ width: simTranches >= 2 ? '100%' : '60%' }}
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => {
                        setSimTranches((n) => (n >= 2 ? 1 : 2));
                        setHs4('tranches');
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {simTranches >= 2
                          ? 'Reset to Tranche 1 (60%)'
                          : 'Simulate Upload Tranche 2 (NGN 4,000,000)'}
                      </span>
                    </Button>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs4 === 'finance_confirm' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-ink">
                      <CheckCircle2 className="h-4 w-4 text-accent" />
                      <span>Finance Confirmation Timeline</span>
                    </div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hs4 === 'finance_confirm'}
                      label="Finance Confirmation"
                      onClick={() => setHs4('finance_confirm')}
                    />
                  </div>
                  <div className="mt-2 space-y-1.5 text-xs text-ink-muted">
                    <div>Tranche 1: NGN 6,000,000 (NIP Ref verified by Finance)</div>
                    {simTranches >= 2 ? (
                      <div className="font-medium text-accent">
                        Tranche 2: NGN 4,000,000 verified. Sequential Tax Invoice issued and sent to
                        Warehouse for IMEI picking.
                      </div>
                    ) : (
                      <div>Remaining balance: NGN 4,000,000 awaiting second transfer receipt.</div>
                    )}
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3.5 transition-colors ${
                    hs4 === 'docs' ? 'border-accent bg-tint/30' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-ink">
                      <Printer className="h-4 w-4 text-accent" />
                      <span>Official Printable Documents</span>
                    </div>
                    <HotspotBadge
                      stepNumber={3}
                      active={hs4 === 'docs'}
                      label="Printable Documents"
                      onClick={() => setHs4('docs')}
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'invoice', label: 'Tax Invoice' },
                        { id: 'receipt', label: 'Payment Receipt' },
                        { id: 'statement', label: 'Account Statement' },
                      ] as const
                    ).map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setSimDocPreview(doc.id);
                          setHs4('docs');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          simDocPreview === doc.id
                            ? 'border-accent bg-tint text-accent'
                            : 'border-line bg-surface-soft text-ink hover:border-line-strong'
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{doc.label}</span>
                      </button>
                    ))}
                  </div>
                  {simDocPreview && (
                    <div className="mt-2.5 rounded-lg border border-line bg-surface-soft p-2.5 text-xs text-ink-muted">
                      Previewing printable <strong className="text-ink">{simDocPreview}</strong>:
                      includes sequential MyElectrade reference number, company CAC/TIN, exact Naira
                      breakdown, and VAT details ready for A4 print or Save as PDF.
                    </div>
                  )}
                </div>
              </div>
            </InteractiveScreenFrame>
          </div>
        )}

        {/* CHAPTER 5: CAC, PICKUP PIN, CHAT & WARRANTY */}
        {chapter === 'pickup_support' && (
          <div className="space-y-6">
            <InteractiveScreenFrame
              screenTitle="CAC Verification, Pickup PIN, Support Chat & Warranty"
              routeBadge="/app/account | /app/messages | /app/warranty"
              effectiveDevice={effectiveDevice}
              detectedDevice={device.detectedDevice}
              deviceOverride={deviceOverride}
              onDeviceOverrideChange={setDeviceOverride}
              hotspots={HOTSPOTS_PICKUP_SUPPORT}
              activeHotspotId={hs5}
              onSelectHotspot={setHs5}
            >
              <div className="space-y-3.5">
                {/* Interactive Mini Portal Tabs */}
                <div className="flex flex-wrap gap-1.5 border-b border-line pb-2.5">
                  {(
                    [
                      { id: 'cac', label: '1. CAC & Runners', hs: 'cac_upgrade', Icon: Building2 },
                      { id: 'pin', label: '2. Pickup PIN', hs: 'pickup_pin', Icon: KeyRound },
                      { id: 'chat', label: '3. Chat & Warranty', hs: 'chat_warranty', Icon: MessageSquare },
                    ] as const
                  ).map(({ id, label, hs, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSimPortalTab(id);
                        setHs5(hs);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        simPortalTab === id
                          ? 'bg-brand text-brand-ink'
                          : 'border border-line bg-surface-soft text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {simPortalTab === 'cac' && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-ink">Business Verification (CAC / TIN)</div>
                      <HotspotBadge
                        stepNumber={1}
                        active={hs5 === 'cac_upgrade'}
                        label="CAC Verification"
                        onClick={() => setHs5('cac_upgrade')}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-soft p-3 text-xs">
                      <div>
                        <div className="font-semibold text-ink">Current Hold Limit</div>
                        <div className="font-mono-tabular text-accent">
                          {simCacApproved ? '50 units per order (CAC Verified)' : '10 units (Standard)'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={simCacApproved ? 'secondary' : 'accent'}
                        onClick={() => {
                          setSimCacApproved((v) => !v);
                          setHs5('cac_upgrade');
                        }}
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>{simCacApproved ? 'Reset Status' : 'Simulate CAC Approved'}</span>
                      </Button>
                    </div>
                    <p className="text-xs text-ink-muted">
                      Approved Wholesale Resellers and Corporate Buyers can also list Authorized
                      Pickup Runners (Name + Phone + ID last 4 digits).
                    </p>
                  </div>
                )}

                {simPortalTab === 'pin' && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-ink">One-Time Hub Pickup PIN</div>
                      <HotspotBadge
                        stepNumber={2}
                        active={hs5 === 'pickup_pin'}
                        label="Pickup PIN"
                        onClick={() => setHs5('pickup_pin')}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/35 bg-tint p-3.5">
                      <div>
                        <div className="text-[11px] font-semibold text-accent">
                          Share ONLY with your authorized runner
                        </div>
                        <div className="mt-1 font-mono-tabular text-2xl font-bold tracking-[0.25em] text-ink">
                          {simPinVisible ? '739402' : '******'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => {
                          setSimPinVisible((v) => !v);
                          setHs5('pickup_pin');
                        }}
                      >
                        {simPinVisible ? 'Hide PIN' : 'Reveal Sample PIN'}
                      </Button>
                    </div>
                    <p className="text-xs text-ink-muted">
                      Every unit inside the shipment displays its exact 15-digit IMEI, tamper seal
                      ID (MET-SEAL), and battery health percentage.
                    </p>
                  </div>
                )}

                {simPortalTab === 'chat' && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-ink">Support Chat (50 MB Media) &amp; RMA</div>
                      <HotspotBadge
                        stepNumber={3}
                        active={hs5 === 'chat_warranty'}
                        label="Support Chat and Warranty"
                        onClick={() => setHs5('chat_warranty')}
                      />
                    </div>
                    <div className="space-y-2 rounded-lg border border-line bg-surface-soft p-3 text-xs">
                      <div className="flex items-center gap-2 text-ink">
                        <Paperclip className="h-3.5 w-3.5 text-accent" />
                        <span>Supports JPG, PNG, WebP, PDF, Excel/CSV, and MP4/MOV/WebM up to 50 MB</span>
                      </div>
                      {simChatSent && (
                        <div className="rounded-md bg-tint px-3 py-2 font-medium text-accent">
                          Sample unboxing clip attached. Support rep notified with instant alert.
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="accent"
                          onClick={() => {
                            setSimChatSent((v) => !v);
                            setHs5('chat_warranty');
                          }}
                        >
                          {simChatSent ? 'Clear Sample' : 'Simulate Attach 50 MB Clip'}
                        </Button>
                        <Link to="/verify">
                          <Button size="sm" variant="secondary">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Open /verify IMEI Check</span>
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </InteractiveScreenFrame>

            {/* 5-Criteria Warranty Quick Card */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-ink">
                  <ShieldCheck className="h-4 w-4 text-accent" />
                  <span>5-Point Warranty Approval Checklist</span>
                </div>
                <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-xs text-ink-muted">
                  <li>Claim opened inside the grade warranty window (90 / 60 / 30 days).</li>
                  <li>MyElectrade tamper seal (MET-SEAL) is completely intact.</li>
                  <li>Zero cracked screen, bent frame, impact, or liquid damage.</li>
                  <li>IMEI or serial number matches your order dispatch manifest.</li>
                  <li>Find My iPhone / iCloud / Google FRP / MDM is turned completely off.</li>
                </ol>
              </div>
              <div className="rounded-xl border border-line bg-surface p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-ink">
                  <Bell className="h-4 w-4 text-accent" />
                  <span>Stay Updated Automatically</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                  Every major milestone (CAC approval, bank transfer confirmation, Pickup PIN
                  release, support reply, and warranty inspection) appears inside your in-app
                  Notifications bell AND arrives by branded email.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link to="/catalog">
                    <Button size="sm">
                      <Store className="h-3.5 w-3.5" />
                      <span>Browse Store</span>
                    </Button>
                  </Link>
                  <Link to="/warranty-policy">
                    <Button size="sm" variant="secondary">
                      Full Warranty Policy
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Chapter Pager */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
          <div className="text-xs text-ink-muted">
            Chapter{' '}
            <strong className="text-ink">
              {CLIENT_CHAPTERS.findIndex((c) => c.id === chapter) + 1} of {CLIENT_CHAPTERS.length}
            </strong>
          </div>
          <div className="flex gap-2">
            {(() => {
              const idx = CLIENT_CHAPTERS.findIndex((c) => c.id === chapter);
              return (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={idx <= 0}
                    onClick={() => idx > 0 && setChapter(CLIENT_CHAPTERS[idx - 1].id)}
                  >
                    Previous Chapter
                  </Button>
                  <Button
                    size="sm"
                    disabled={idx >= CLIENT_CHAPTERS.length - 1}
                    onClick={() =>
                      idx < CLIENT_CHAPTERS.length - 1 && setChapter(CLIENT_CHAPTERS[idx + 1].id)
                    }
                  >
                    <span>Next Chapter</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
