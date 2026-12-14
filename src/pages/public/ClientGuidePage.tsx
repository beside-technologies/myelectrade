import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  FileDown,
  Minus,
  Paperclip,
  PlayCircle,
  Plus,
  Printer,
  ShieldCheck,
  Upload,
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

type ChapterId = 'account' | 'catalog' | 'checkout' | 'payments' | 'support';

const CHAPTERS: Array<{ id: ChapterId; label: string }> = [
  { id: 'account', label: '1. Sign-In & Setup' },
  { id: 'catalog', label: '2. Store & Bulk Pricing' },
  { id: 'checkout', label: '3. Cart & Stock Hold' },
  { id: 'payments', label: '4. Transfers & Invoices' },
  { id: 'support', label: '5. CAC, Pickup, Chat & Warranty' },
];

const HOTSPOTS_ACCOUNT: GuideHotspot[] = [
  {
    id: 'otp',
    stepNumber: 1,
    title: 'Email + 6-Digit Sign-In Code',
    summary:
      'Enter your email address, complete the Cloudflare Turnstile check, and click Send 6-Digit Sign-In Code. Type the 6-digit code from your inbox to sign in without a password. If needed, you can resend after 60 seconds.',
    mobileTip: 'Most mobile keyboards suggest the 6-digit code from your email above the keypad.',
    tabletTip: 'Keep your email app in split view or switch back once the 6-digit code arrives.',
    desktopTip: 'Copy the 6-digit code from your email tab and paste it straight into the verification box.',
  },
  {
    id: 'type',
    stepNumber: 2,
    title: 'Choose Your Account Type',
    summary:
      'Account type starts unselected so you pick deliberately: Electronics Reseller / Dealer, Corporate / Institutional Buyer, or Individual Bulk / Sample Buyer. Only your account type and phone number are required in Step 1.',
    mobileTip: 'Tap one of the three stacked cards below to see how the setup steps adapt.',
    tabletTip: 'Reseller and Corporate accounts show 3 stages; Individual accounts only show 2.',
    desktopTip: 'Click any account type below to compare its onboarding steps and settings.',
  },
  {
    id: 'skip',
    stepNumber: 3,
    title: 'Skip Optional Steps & Edit Later',
    summary:
      'Optional personal or business fields in Steps 2 and 3 can be skipped to reach the dashboard right away. You can finish your profile or change your account type later under Account & Verification until CAC verification is approved.',
    mobileTip: 'Open the menu and tap Account & Verification whenever you are ready to finish setup.',
    tabletTip: 'Your dashboard banner shows your exact profile completion percentage until it reaches 100%.',
    desktopTip: 'Account & Verification is always available in the left sidebar of your portal.',
  },
];

const HOTSPOTS_CATALOG: GuideHotspot[] = [
  {
    id: 'media',
    stepNumber: 1,
    title: 'Photos, Device Specs & Walkaround Video',
    summary:
      'Switch between product photos, inspect the Device Technical Specifications table (Display, Processor, Camera, Battery, OS), and watch any attached walkaround video clip or YouTube link before ordering.',
    mobileTip: 'Tap any thumbnail or switch to the video player right inside the preview.',
    tabletTip: 'Photos, specs, and video sit cleanly alongside the variant matrix.',
    desktopTip: 'Review gallery angles, technical specs, and walkaround footage before choosing SKUs.',
  },
  {
    id: 'grades',
    stepNumber: 2,
    title: 'Filter by Condition Grade & SIM Spec',
    summary:
      'Each model groups its sellable SKUs by Storage, Color, Condition Grade (Brand New, A+, A, B, or D), SIM Spec (Physical + eSIM, eSIM Only, Dual Physical), Network Lock, and Packaging (Device Only, Follow-Come Box, or Factory Sealed).',
    mobileTip: 'On phones, variants stack into clean cards with minus/plus quantity controls.',
    tabletTip: 'Filter by Grade and SIM Spec first so you only see matching rows.',
    desktopTip: 'The full table lets you enter quantities across multiple storage and color rows at once.',
  },
  {
    id: 'tiers',
    stepNumber: 3,
    title: '3-Unit Minimum, Group Buy & Bulk Tiers',
    summary:
      'Direct wholesale checkout starts at 3 total units across your cart (mix any products or variants). Only need 1 or 2 units? Click Start Group Buy to join or open a 3-unit pool where nobody pays until all 3 slots fill. Volume discounts apply automatically: 3 to 9 units (-2.0%), 10 to 49 units (-4.5%), and 50+ units (-7.0%).',
    mobileTip: 'Tap + below to see bulk pricing at 3, 10, and 50 units, or open /group-buy for 1-2 units.',
    tabletTip: 'You can also download a 6-hour Pro-Forma Quote (PDF) or share your cart to WhatsApp.',
    desktopTip: 'Test the quantity controls below, then use Download Quote (PDF), Group Buy, or Review & Checkout.',
  },
];

const HOTSPOTS_CHECKOUT: GuideHotspot[] = [
  {
    id: 'quote_vs_hold',
    stepNumber: 1,
    title: '3-Unit Minimum, Group Buy & 6-Hour Quotes',
    summary:
      'Direct checkout requires at least 3 total units in your cart (mix any products). For 1 or 2 units, start or join a Group Buy pool (48-hour window; each buyer gets their own separate order, invoice, and IMEI warranty once 3/3 slots fill). Need internal approval? Export a 6-hour Pro-Forma Invoice without locking stock.',
    mobileTip: 'Use Export Pro-Forma Invoice at the top of Cart & Checkout to save or print a PDF.',
    tabletTip: 'Exporting a quote never uses up your active unpaid order quota.',
    desktopTip: 'Default unpaid stock-hold caps start at 2 active orders and 10 units (5 orders / 50 units after CAC verification, with custom limits up to 5,000 available via support).',
  },
  {
    id: 'delivery',
    stepNumber: 2,
    title: 'Select Pickup Hub or Nationwide Cargo',
    summary:
      'Choose Warehouse Hub Pickup (Free, pick from any active hub), Local Hub Bonded Dispatch (NGN 5,000), Interstate Cargo (NGN 12,000), or Insured Interstate Cargo (NGN 15,000).',
    mobileTip: 'Tap any delivery option below to see the exact fee update immediately.',
    tabletTip: 'Choosing Hub Pickup reveals the dropdown of active pickup hubs and their addresses.',
    desktopTip: 'For bonded local dispatch or interstate cargo, confirm your street address and state.',
  },
  {
    id: 'confirm',
    stepNumber: 3,
    title: 'Confirm Order & Unlock Bank Details',
    summary:
      'Tick the trade terms and untampered warranty seal checkbox, then click Confirm Order & Reserve Stock. If catalog pricing changed while you were reviewing your cart, the system shows the updated total first before creating the order.',
    mobileTip: 'Tap Confirm Order below to preview how your order opens with bank details.',
    tabletTip: 'You are redirected straight to your Order page with your 60-minute hold timestamp.',
    desktopTip: 'Corporate bank settlement details appear immediately once your order is confirmed.',
  },
];

const HOTSPOTS_PAYMENTS: GuideHotspot[] = [
  {
    id: 'split',
    stepNumber: 1,
    title: 'Single or Multi-Tranche Bank Transfers',
    summary:
      'Bank transfer limits do not block large wholesale orders. You can pay the order total in one transfer or split it across multiple bank transfers to the active corporate settlement account shown on the order page.',
    mobileTip: 'Click Simulate Tranche below to see the balance remaining recalculate live.',
    tabletTip: 'Every confirmed tranche updates Confirmed Paid and Balance Remaining on your order.',
    desktopTip: 'Keep each bank transfer receipt handy so you can submit each tranche separately.',
  },
  {
    id: 'proof',
    stepNumber: 2,
    title: 'Upload Receipt with Unique Session ID',
    summary:
      'Enter Sender Bank, Sender Account Name, Amount Transferred (NGN), and the bank Transfer Session ID, then attach your receipt (JPG, PNG, WebP, or PDF up to 10 MB). Duplicate session IDs are rejected automatically.',
    mobileTip: 'Select a screenshot or PDF receipt directly from your phone photos or downloads.',
    tabletTip: 'Upload receipts right from your tablet Files app or Photos.',
    desktopTip: 'Upload the downloaded bank PDF or screenshot from your computer.',
  },
  {
    id: 'docs',
    stepNumber: 3,
    title: 'Tax Invoice, Receipt, CSV & One-Click Reorder',
    summary:
      'Once Finance confirms payment, you receive an in-app notification and email alert. Your order page unlocks printable Tax Invoice (once issued), printable Payment Receipt, Export CSV Manifest, and a one-click Reorder button to restock past items directly into your cart.',
    mobileTip: 'Use the In Progress, Completed, and Expired/Cancelled tabs on Orders & Transfers to filter quickly.',
    tabletTip: 'Export CSV Manifest downloads a spreadsheet of your ordered SKUs and picked counts.',
    desktopTip: 'Click Reorder on any past order to reload all in-stock items straight into your cart.',
  },
];

const HOTSPOTS_SUPPORT: GuideHotspot[] = [
  {
    id: 'kyb',
    stepNumber: 1,
    title: 'CAC Verification & Authorized Pickup Runners',
    summary:
      'Under Account & Verification, Resellers and Corporate buyers upload a CAC Registration Certificate, TIN Certificate, or Director ID (up to 10 MB) to raise instant unpaid stock-hold caps to 50 units and 5 active orders (custom bulk limits up to 5,000 can be requested in Messages). Under Pickup Runners, authorize or revoke runners using their name, phone, and last 4 digits of NIN.',
    mobileTip: 'Photograph your CAC document clearly or upload the PDF from your phone.',
    tabletTip: 'Your submission history displays reviewer notes if a clearer scan is requested.',
    desktopTip: 'Account type locks automatically after business verification is approved.',
  },
  {
    id: 'pin',
    stepNumber: 2,
    title: 'One-Time 6-Digit Hub Pickup PIN',
    summary:
      'When your hub pickup order is packed, a private 6-digit Pickup PIN appears on your order page (hidden from warehouse staff) and you receive an alert. Share it only with your authorized runner at handover.',
    mobileTip: 'Tap Reveal PIN below to preview how it appears on your order page.',
    tabletTip: 'All picked device IMEIs, seal numbers, and battery health percentages list under your shipment.',
    desktopTip: 'Warehouse staff must verify your 6-digit PIN before marking the shipment delivered.',
  },
  {
    id: 'chat',
    stepNumber: 3,
    title: 'Direct Support Chat (Up to 50 MB Media)',
    summary:
      'Open Messages to chat directly with our wholesale desk. Attach photos, videos up to 50 MB, PDFs, or CSV/Excel files. Check Notifications for verification decisions, payment confirmations, and shipment updates.',
    mobileTip: 'Record a video clip (up to 50 MB) or attach a photo directly inside any support thread.',
    tabletTip: 'Unread notification counts appear in the top header and left menu.',
    desktopTip: 'All attachments are stored privately and opened via time-limited signed links.',
  },
  {
    id: 'warranty',
    stepNumber: 4,
    title: 'Warranty Claims & Public IMEI Check',
    summary:
      'Warranty covers Grade A+ (90 days), Grade A (60 days), and Grade B (30 days); Grade D carries no warranty. Pick your fulfilled order and device IMEI, describe the issue, and confirm both checks: intact holographic seal and Activation Lock turned off. Anyone can also check an IMEI publicly at /verify.',
    mobileTip: 'Dial *#06# on any phone to view its 15-digit IMEI for /verify or a warranty claim.',
    tabletTip: 'Your Claim History shows live QA status and technician resolution notes.',
    desktopTip: 'Both seal-intact and Activation Lock off checkboxes must be confirmed to submit.',
  },
];

export const ClientGuidePage: React.FC = () => {
  const { user, isStaff } = useAuth();
  const device = useDeviceProfile();
  const [deviceOverride, setDeviceOverride] = useState<'auto' | DeviceKind>('auto');
  const effectiveDevice: DeviceKind =
    deviceOverride === 'auto' ? device.detectedDevice : deviceOverride;
  const isCompact = effectiveDevice === 'mobile';

  const [chapter, setChapter] = useState<ChapterId>('account');

  // Chapter 1 state
  const [hsAccount, setHsAccount] = useState('otp');
  const [demoAccountType, setDemoAccountType] = useState<'dealer' | 'corporate' | 'individual' | null>(null);

  // Chapter 2 state
  const [hsCatalog, setHsCatalog] = useState('media');
  const [demoMedia, setDemoMedia] = useState<'photo' | 'specs' | 'video'>('photo');
  const [demoQty, setDemoQty] = useState(3);

  // Chapter 3 state
  const [hsCheckout, setHsCheckout] = useState('quote_vs_hold');
  const [demoDelivery, setDemoDelivery] = useState<
    'hub_pickup' | 'lagos_bonded_delivery' | 'interstate_buyer_risk' | 'interstate_insured'
  >('hub_pickup');
  const [demoTerms, setDemoTerms] = useState(true);
  const [demoOrderConfirmed, setDemoOrderConfirmed] = useState(false);

  // Chapter 4 state
  const [hsPayments, setHsPayments] = useState('split');
  const [demoTranches, setDemoTranches] = useState<Array<{ ref: string; amountKobo: number }>>([
    { ref: 'NIP-0000142612098841', amountKobo: 1_500_000_00 },
  ]);

  // Chapter 5 state
  const [hsSupport, setHsSupport] = useState('kyb');
  const [demoKybApproved, setDemoKybApproved] = useState(false);
  const [demoPinShown, setDemoPinShown] = useState(false);
  const [demoSealChecked, setDemoSealChecked] = useState(true);
  const [demoLockChecked, setDemoLockChecked] = useState(true);

  const demoPricing = useMemo(() => {
    const baseKobo = 1_180_000_00;
    const tier =
      [...DEFAULT_VOLUME_TIERS]
        .reverse()
        .find((t) => demoQty >= t.minQty && (t.maxQty === null || demoQty <= t.maxQty)) ??
      DEFAULT_VOLUME_TIERS[0];
    const unitKobo = Math.round((baseKobo * (10000 - tier.discountBps)) / 10000);
    return {
      tierName: tier.tierName,
      discountPct: tier.discountBps / 100,
      unitKobo,
      totalKobo: unitKobo * demoQty,
    };
  }, [demoQty]);

  const demoDeliveryFee =
    demoDelivery === 'hub_pickup'
      ? 0
      : demoDelivery === 'lagos_bonded_delivery'
        ? 500_000
        : demoDelivery === 'interstate_buyer_risk'
          ? 1_200_000
          : 1_500_000;

  const demoOrderTotalKobo = 3_469_200_00;
  const demoPaidKobo = demoTranches.reduce((sum, t) => sum + t.amountKobo, 0);
  const demoRemainingKobo = Math.max(0, demoOrderTotalKobo - demoPaidKobo);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      {/* Clean Editorial Header (No heavy dark banner) */}
      <div className="flex flex-col justify-between gap-4 border-b border-line pb-6 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-medium text-accent">Buyer Guide</span>
            <span>/</span>
            <span>Detected device: {device.deviceLabel}</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            How to Buy on MyElectrade
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Click through each interactive preview below to see how sign-in, bulk pricing, stock
            holds, bank transfers, pickup PINs, support chat, and warranty claims work. Previews
            adapt automatically to your {device.deviceLabel.toLowerCase()}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/catalog">
            <Button size="sm">
              <span>Open Store</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Link to={user ? '/app' : '/app/sign-in'}>
            <Button size="sm" variant="secondary">
              {user ? 'Open My Portal' : 'Sign In'}
            </Button>
          </Link>
          {isStaff && (
            <Link to="/admin/guide">
              <Button size="sm" variant="ghost">
                Staff Role Guide
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Chapter Navigation */}
      <nav
        aria-label="Buyer guide chapters"
        className="mt-6 flex gap-1.5 overflow-x-auto border-b border-line pb-3"
      >
        {CHAPTERS.map((item) => {
          const active = chapter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setChapter(item.id)}
              className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-brand text-brand-ink'
                  : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Active Chapter Content */}
      <div className="mt-6 space-y-6">
        {/* CHAPTER 1: SIGN-IN & ONBOARDING */}
        {chapter === 'account' && (
          <InteractiveScreenFrame
            screenTitle="Sign-In & Quick Account Setup"
            routeBadge="myelectrade.com/app/sign-in"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_ACCOUNT}
            activeHotspotId={hsAccount}
            onSelectHotspot={setHsAccount}
          >
            <div className={`grid gap-4 ${isCompact ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {/* Left: Sign-In OTP */}
              <div
                className={`space-y-3 rounded-lg border p-4 transition-colors ${
                  hsAccount === 'otp' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">Sign in to MyElectrade</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsAccount === 'otp'}
                    label="Email and 6-digit code"
                    onClick={() => setHsAccount('otp')}
                  />
                </div>
                <div className="space-y-2 text-xs">
                  <div className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-ink-muted">
                    buyer@company.com
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-line bg-surface-soft px-3 py-2">
                    <span className="text-ink-muted">Cloudflare Turnstile</span>
                    <span className="font-medium text-accent">Verified</span>
                  </div>
                  <div className="rounded-lg bg-brand px-3 py-2 text-center font-medium text-brand-ink">
                    Send 6-Digit Sign-In Code
                  </div>
                  <div className="pt-1 text-center font-mono-tabular text-base font-bold tracking-[0.3em] text-ink">
                    4 8 2 9 1 5
                  </div>
                  <p className="text-center text-[11px] text-ink-muted">
                    6-digit email code (resend unlocks after 60s)
                  </p>
                </div>
              </div>

              {/* Right: Account Type Selection */}
              <div
                className={`space-y-3 rounded-lg border p-4 transition-colors ${
                  hsAccount === 'type' || hsAccount === 'skip'
                    ? 'border-accent bg-tint/20'
                    : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    Step 1 of {demoAccountType === 'individual' ? 2 : 3} (Starts Unselected)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <HotspotBadge
                      stepNumber={2}
                      active={hsAccount === 'type'}
                      label="Choose account type"
                      onClick={() => setHsAccount('type')}
                    />
                    <HotspotBadge
                      stepNumber={3}
                      active={hsAccount === 'skip'}
                      label="Skip optional steps"
                      onClick={() => setHsAccount('skip')}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  {(
                    [
                      {
                        id: 'dealer',
                        title: 'Electronics Reseller / Dealer',
                        note: '3 steps (Steps 2 & 3 optional)',
                      },
                      {
                        id: 'corporate',
                        title: 'Corporate / Institutional Buyer',
                        note: '3 steps (VAT invoice & TIN fields)',
                      },
                      {
                        id: 'individual',
                        title: 'Individual Bulk / Sample Buyer',
                        note: '2 steps (No business step)',
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = demoAccountType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setDemoAccountType(opt.id);
                          setHsAccount('type');
                        }}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'border-accent bg-tint/50 text-ink'
                            : 'border-line bg-surface-soft text-ink hover:border-line-strong'
                        }`}
                      >
                        <div>
                          <div className="font-semibold">{opt.title}</div>
                          <div className="text-[11px] text-ink-muted">{opt.note}</div>
                        </div>
                        {selected && <Check className="h-4 w-4 shrink-0 text-accent" />}
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-lg bg-surface-soft px-3 py-2 text-[11px] text-ink-muted">
                  {demoAccountType
                    ? `Selected: ${demoAccountType}. Only your phone number is required next; you can skip optional steps and finish later.`
                    : 'Click an account type above to test how onboarding adapts.'}
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* CHAPTER 2: STORE, SPECS, MEDIA & BULK PRICING */}
        {chapter === 'catalog' && (
          <InteractiveScreenFrame
            screenTitle="Product Specs, Gallery & Volume Pricing"
            routeBadge="myelectrade.com/catalog/apple-iphone-15-pro-max"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CATALOG}
            activeHotspotId={hsCatalog}
            onSelectHotspot={setHsCatalog}
          >
            <div className={`grid gap-4 ${isCompact ? 'grid-cols-1' : 'grid-cols-12'}`}>
              {/* Left: Photo / Specs / Video Switcher */}
              <div
                className={`space-y-3 rounded-lg border p-3.5 transition-colors ${
                  isCompact ? '' : 'col-span-5'
                } ${hsCatalog === 'media' ? 'border-accent bg-tint/20' : 'border-line bg-surface'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1 text-[11px]">
                    {(
                      [
                        { id: 'photo', label: 'Photos' },
                        { id: 'specs', label: 'Specs' },
                        { id: 'video', label: 'Video' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setDemoMedia(m.id);
                          setHsCatalog('media');
                        }}
                        className={`rounded-md px-2 py-1 font-medium transition-colors ${
                          demoMedia === m.id
                            ? 'bg-brand text-brand-ink'
                            : 'bg-surface-soft text-ink-muted hover:text-ink'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsCatalog === 'media'}
                    label="Photos, specs and video"
                    onClick={() => setHsCatalog('media')}
                  />
                </div>

                {demoMedia === 'photo' && (
                  <img
                    src="/store/cat-smartphones.jpg"
                    alt="Smartphone wholesale gallery preview"
                    className="aspect-[4/3] w-full rounded-lg border border-line object-cover"
                  />
                )}
                {demoMedia === 'specs' && (
                  <dl className="space-y-1.5 rounded-lg border border-line bg-surface-soft p-3 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Display</dt>
                      <dd className="font-medium text-ink">6.7-inch OLED 120Hz</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Processor</dt>
                      <dd className="font-medium text-ink">Apple A17 Pro</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Camera</dt>
                      <dd className="font-medium text-ink">48MP + 5x Telephoto</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">Connectivity</dt>
                      <dd className="font-medium text-ink">5G, Wi-Fi 6E, USB-C</dd>
                    </div>
                  </dl>
                )}
                {demoMedia === 'video' && (
                  <div className="flex aspect-[4/3] flex-col items-center justify-center rounded-lg border border-line bg-surface-soft p-4 text-center">
                    <PlayCircle className="h-8 w-8 text-accent" />
                    <div className="mt-2 text-xs font-semibold text-ink">
                      Product Walkaround Video
                    </div>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Direct HTML5 MP4/MOV playback or privacy-enhanced YouTube embed.
                    </p>
                  </div>
                )}
              </div>

              {/* Right: Grade & Interactive Step-Ladder Calculator */}
              <div className={`space-y-3 ${isCompact ? '' : 'col-span-7'}`}>
                <div
                  className={`rounded-lg border p-3.5 transition-colors ${
                    hsCatalog === 'grades' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-ink">iPhone 15 Pro Max</div>
                      <div className="text-xs text-ink-muted">
                        256GB / Natural Titanium / Grade A / UK Physical + eSIM / Device Only
                      </div>
                    </div>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsCatalog === 'grades'}
                      label="Grade and SIM options"
                      onClick={() => setHsCatalog('grades')}
                    />
                  </div>
                </div>

                <div
                  className={`space-y-3 rounded-lg border p-3.5 transition-colors ${
                    hsCatalog === 'tiers' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      Try Step-Ladder Bulk Quantities
                    </span>
                    <HotspotBadge
                      stepNumber={3}
                      active={hsCatalog === 'tiers'}
                      label="Step-ladder bulk discounts"
                      onClick={() => setHsCatalog('tiers')}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {DEFAULT_VOLUME_TIERS.map((t) => {
                      const active = demoPricing.tierName === t.tierName;
                      return (
                        <button
                          key={t.tierName}
                          type="button"
                          onClick={() => {
                            setDemoQty(t.minQty);
                            setHsCatalog('tiers');
                          }}
                          className={`rounded-lg border p-2 text-left text-[11px] transition-colors ${
                            active
                              ? 'border-accent bg-tint text-ink'
                              : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                          }`}
                        >
                          <div className="font-medium">
                            {t.maxQty ? `${t.minQty}-${t.maxQty}` : `${t.minQty}+`} units
                          </div>
                          <div className="font-mono-tabular font-bold text-accent">
                            {t.discountBps === 0 ? 'Base' : `-${(t.discountBps / 100).toFixed(1)}%`}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDemoQty((q) => Math.max(1, q - 1));
                          setHsCatalog('tiers');
                        }}
                        aria-label="Decrease sample quantity"
                        className="rounded-lg border border-line-strong p-1.5 text-ink hover:bg-surface-soft"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono-tabular w-10 text-center text-sm font-bold text-ink">
                        {demoQty}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDemoQty((q) => Math.min(60, q + 1));
                          setHsCatalog('tiers');
                        }}
                        aria-label="Increase sample quantity"
                        className="rounded-lg border border-line-strong p-1.5 text-ink hover:bg-surface-soft"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <div className="text-xs font-semibold text-ink">
                        {formatNairaFromKobo(demoPricing.unitKobo)} / unit
                      </div>
                      <div className="text-[11px] text-accent">
                        {demoPricing.discountPct > 0
                          ? `${demoPricing.discountPct.toFixed(1)}% off applied`
                          : 'Base sample tier'}
                        {' | '}Total {formatNairaFromKobo(demoPricing.totalKobo)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* CHAPTER 3: CART, QUOTES & 60-MIN STOCK HOLD */}
        {chapter === 'checkout' && (
          <InteractiveScreenFrame
            screenTitle="Cart, Pro-Forma Quote & Stock Hold Checkout"
            routeBadge="myelectrade.com/app/cart"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_CHECKOUT}
            activeHotspotId={hsCheckout}
            onSelectHotspot={setHsCheckout}
          >
            <div className="space-y-4">
              {/* Top Quote Bar */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 transition-colors ${
                  hsCheckout === 'quote_vs_hold' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center gap-2 text-xs">
                  <FileDown className="h-4 w-4 text-accent" />
                  <span className="font-medium text-ink">
                    Need approval before paying? Export a 6-hour Pro-Forma Invoice (no stock locked).
                  </span>
                </div>
                <HotspotBadge
                  stepNumber={1}
                  active={hsCheckout === 'quote_vs_hold'}
                  label="Quote vs stock hold"
                  onClick={() => setHsCheckout('quote_vs_hold')}
                />
              </div>

              <div className={`grid gap-4 ${isCompact ? 'grid-cols-1' : 'grid-cols-12'}`}>
                {/* Delivery Picker */}
                <div
                  className={`space-y-2 rounded-lg border p-3.5 transition-colors ${
                    isCompact ? '' : 'col-span-7'
                  } ${hsCheckout === 'delivery' ? 'border-accent bg-tint/20' : 'border-line bg-surface'}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">Delivery Option</span>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsCheckout === 'delivery'}
                      label="Choose delivery mode"
                      onClick={() => setHsCheckout('delivery')}
                    />
                  </div>
                  {(
                    [
                      { id: 'hub_pickup', label: 'Warehouse Hub Pickup', fee: 'Free' },
                      { id: 'lagos_bonded_delivery', label: 'Local Hub Bonded Dispatch', fee: 'NGN 5,000' },
                      { id: 'interstate_buyer_risk', label: 'Interstate Cargo', fee: 'NGN 12,000' },
                      { id: 'interstate_insured', label: 'Insured Interstate Cargo', fee: 'NGN 15,000' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setDemoDelivery(opt.id);
                        setDemoOrderConfirmed(false);
                        setHsCheckout('delivery');
                      }}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        demoDelivery === opt.id
                          ? 'border-accent bg-tint/40 font-semibold text-ink'
                          : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="font-mono-tabular">{opt.fee}</span>
                    </button>
                  ))}
                </div>

                {/* Order Summary & Confirm */}
                <div
                  className={`space-y-3 rounded-lg border p-3.5 transition-colors ${
                    isCompact ? '' : 'col-span-5'
                  } ${hsCheckout === 'confirm' ? 'border-accent bg-tint/20' : 'border-line bg-surface'}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">Order Summary</span>
                    <HotspotBadge
                      stepNumber={3}
                      active={hsCheckout === 'confirm'}
                      label="Confirm and reserve stock"
                      onClick={() => setHsCheckout('confirm')}
                    />
                  </div>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">3 units subtotal</dt>
                      <dd className="font-mono-tabular text-ink">{formatNairaFromKobo(3_469_200_00)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">VAT (7.5%)</dt>
                      <dd className="font-mono-tabular text-ink">{formatNairaFromKobo(260_190_00)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Delivery</dt>
                      <dd className="font-mono-tabular text-ink">{formatNairaFromKobo(demoDeliveryFee)}</dd>
                    </div>
                    <div className="flex justify-between border-t border-line pt-2 font-semibold text-ink">
                      <dt>Total Due</dt>
                      <dd className="font-mono-tabular">
                        {formatNairaFromKobo(3_469_200_00 + 260_190_00 + demoDeliveryFee)}
                      </dd>
                    </div>
                  </dl>

                  <label className="flex items-start gap-2 text-[11px] text-ink-muted">
                    <input
                      type="checkbox"
                      checked={demoTerms}
                      onChange={(e) => setDemoTerms(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Accept wholesale trade terms and warranty seal policy</span>
                  </label>

                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!demoTerms}
                    onClick={() => {
                      setDemoOrderConfirmed(true);
                      setHsCheckout('confirm');
                    }}
                  >
                    Confirm Order &amp; Reserve Stock
                  </Button>

                  {demoOrderConfirmed && (
                    <div className="rounded-lg border border-accent/30 bg-tint p-2.5 text-[11px] text-ink">
                      <div className="font-semibold text-accent">
                        Stock reserved for 60 minutes
                      </div>
                      <p className="mt-0.5 text-ink-muted">
                        Corporate bank transfer details are now unlocked on your order page.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* CHAPTER 4: SPLIT BANK TRANSFERS & DOCUMENTS */}
        {chapter === 'payments' && (
          <InteractiveScreenFrame
            screenTitle="Bank Transfers, Receipt Upload & Official Documents"
            routeBadge="myelectrade.com/app/orders/MET-ORD-2026-000142"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_PAYMENTS}
            activeHotspotId={hsPayments}
            onSelectHotspot={setHsPayments}
          >
            <div className="space-y-4">
              {/* Balances + Split Transfer Simulator */}
              <div
                className={`space-y-3 rounded-lg border p-4 transition-colors ${
                  hsPayments === 'split' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    Order Payment Ledger (Supports Split Transfers)
                  </span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsPayments === 'split'}
                    label="Split bank transfers"
                    onClick={() => setHsPayments('split')}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface-soft p-3 text-xs">
                  <div>
                    <div className="text-[11px] text-ink-muted">Order Total</div>
                    <div className="font-mono-tabular font-semibold text-ink">
                      {formatNairaFromKobo(demoOrderTotalKobo)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-muted">Paid</div>
                    <div className="font-mono-tabular font-semibold text-accent">
                      {formatNairaFromKobo(demoPaidKobo)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-ink-muted">Remaining</div>
                    <div className="font-mono-tabular font-semibold text-ink">
                      {formatNairaFromKobo(demoRemainingKobo)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {demoRemainingKobo > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setDemoTranches((prev) => [
                          ...prev,
                          {
                            ref: `NIP-000014261209${9100 + prev.length}`,
                            amountKobo: demoRemainingKobo,
                          },
                        ]);
                        setHsPayments('split');
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Simulate Final Tranche ({formatNairaFromKobo(demoRemainingKobo)})</span>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setDemoTranches([{ ref: 'NIP-0000142612098841', amountKobo: 1_500_000_00 }])
                      }
                    >
                      Reset Demo Balance
                    </Button>
                  )}
                </div>
              </div>

              <div className={`grid gap-4 ${isCompact ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {/* Receipt Submission Fields */}
                <div
                  className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                    hsPayments === 'proof' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">Submitted Tranches ({demoTranches.length})</span>
                    <HotspotBadge
                      stepNumber={2}
                      active={hsPayments === 'proof'}
                      label="Upload receipt with session ID"
                      onClick={() => setHsPayments('proof')}
                    />
                  </div>
                  <div className="divide-y divide-line rounded-lg border border-line bg-surface-soft">
                    {demoTranches.map((t) => (
                      <div key={t.ref} className="flex items-center justify-between px-3 py-2">
                        <span className="font-mono-tabular text-[11px] text-ink-muted">{t.ref}</span>
                        <span className="font-mono-tabular font-semibold text-ink">
                          {formatNairaFromKobo(t.amountKobo)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Receipt uploads accept JPG, PNG, WebP, or PDF up to 10 MB.
                  </p>
                </div>

                {/* Printable Official Documents */}
                <div
                  className={`space-y-2.5 rounded-lg border p-3.5 text-xs transition-colors ${
                    hsPayments === 'docs' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">Order Documents</span>
                    <HotspotBadge
                      stepNumber={3}
                      active={hsPayments === 'docs'}
                      label="Tax Invoice, Receipt and CSV"
                      onClick={() => setHsPayments('docs')}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-soft px-2.5 py-1.5 font-medium text-ink">
                      <Printer className="h-3.5 w-3.5 text-accent" />
                      Tax Invoice
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-soft px-2.5 py-1.5 font-medium text-ink">
                      <Printer className="h-3.5 w-3.5 text-accent" />
                      Receipt
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-soft px-2.5 py-1.5 font-medium text-ink">
                      <FileDown className="h-3.5 w-3.5 text-accent" />
                      Export CSV Manifest
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Tax Invoice and Receipt appear automatically once Finance confirms your transfer.
                  </p>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}

        {/* CHAPTER 5: CAC, PICKUP PIN, CHAT & WARRANTY */}
        {chapter === 'support' && (
          <InteractiveScreenFrame
            screenTitle="CAC Verification, Pickup PIN, Support Chat & Warranty"
            routeBadge="myelectrade.com/app/account"
            effectiveDevice={effectiveDevice}
            detectedDevice={device.detectedDevice}
            deviceOverride={deviceOverride}
            onDeviceOverrideChange={setDeviceOverride}
            hotspots={HOTSPOTS_SUPPORT}
            activeHotspotId={hsSupport}
            onSelectHotspot={setHsSupport}
          >
            <div className={`grid gap-3.5 ${isCompact ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {/* 1. CAC & Runners */}
              <div
                className={`space-y-2.5 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSupport === 'kyb' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">CAC Verification</span>
                  <HotspotBadge
                    stepNumber={1}
                    active={hsSupport === 'kyb'}
                    label="CAC verification and pickup runners"
                    onClick={() => setHsSupport('kyb')}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <StatusBadge tone={demoKybApproved ? 'success' : 'warning'}>
                    {demoKybApproved ? 'Verified Business' : 'Pending Review'}
                  </StatusBadge>
                  <span className="font-mono-tabular text-[11px] text-ink-muted">
                    Hold Cap: {demoKybApproved ? '50+ units / 5 orders' : '10 units / 2 orders'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDemoKybApproved((v) => !v);
                    setHsSupport('kyb');
                  }}
                  className="rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-[11px] font-medium text-ink hover:border-accent"
                >
                  {demoKybApproved ? 'Preview Unverified State' : 'Preview Approved Limit'}
                </button>
              </div>

              {/* 2. Pickup PIN */}
              <div
                className={`space-y-2.5 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSupport === 'pin' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">One-Time Hub Pickup PIN</span>
                  <HotspotBadge
                    stepNumber={2}
                    active={hsSupport === 'pin'}
                    label="One-time pickup PIN"
                    onClick={() => setHsSupport('pin')}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-line bg-surface-soft px-3 py-2">
                  <span className="font-mono-tabular text-base font-bold tracking-[0.25em] text-ink">
                    {demoPinShown ? '739412' : '******'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDemoPinShown((v) => !v);
                      setHsSupport('pin');
                    }}
                    className="text-[11px] font-semibold text-accent hover:underline"
                  >
                    {demoPinShown ? 'Hide' : 'Reveal'}
                  </button>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Hidden from warehouse staff; share only with your authorized runner.
                </p>
              </div>

              {/* 3. Support Chat */}
              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSupport === 'chat' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Support Messages</span>
                  <HotspotBadge
                    stepNumber={3}
                    active={hsSupport === 'chat'}
                    label="Support chat with 50 MB media"
                    onClick={() => setHsSupport('chat')}
                  />
                </div>
                <div className="rounded-lg bg-surface-soft p-2.5 text-[11px] text-ink-muted">
                  Attach photos, videos (up to 50 MB), PDFs, or CSV/Excel spreadsheets directly inside any conversation.
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-accent">
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>Private signed links on every attachment</span>
                </div>
              </div>

              {/* 4. Warranty & IMEI Check */}
              <div
                className={`space-y-2 rounded-lg border p-3.5 text-xs transition-colors ${
                  hsSupport === 'warranty' ? 'border-accent bg-tint/20' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Warranty Claim (2 Required Checks)</span>
                  <HotspotBadge
                    stepNumber={4}
                    active={hsSupport === 'warranty'}
                    label="Warranty claims and IMEI check"
                    onClick={() => setHsSupport('warranty')}
                  />
                </div>
                <label className="flex items-center gap-2 text-[11px] text-ink-muted">
                  <input
                    type="checkbox"
                    checked={demoSealChecked}
                    onChange={(e) => {
                      setDemoSealChecked(e.target.checked);
                      setHsSupport('warranty');
                    }}
                  />
                  <span>Holographic warranty seal is intact</span>
                </label>
                <label className="flex items-center gap-2 text-[11px] text-ink-muted">
                  <input
                    type="checkbox"
                    checked={demoLockChecked}
                    onChange={(e) => {
                      setDemoLockChecked(e.target.checked);
                      setHsSupport('warranty');
                    }}
                  />
                  <span>Activation Lock (iCloud / FRP / MDM) turned off</span>
                </label>
                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-ink-muted">A+ 90d / A 60d / B 30d</span>
                  <Link to="/verify" className="font-semibold text-accent hover:underline">
                    Open IMEI Check
                  </Link>
                </div>
              </div>
            </div>
          </InteractiveScreenFrame>
        )}
      </div>

      {/* Quick Factual Reference Strip */}
      <div className="mt-10 grid gap-4 border-t border-line pt-8 sm:grid-cols-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <CheckCircle2 className="h-4 w-4 text-accent" />
            <span>Your Device Tip ({device.deviceLabel})</span>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{device.navHint}</p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Upload className="h-4 w-4 text-accent" />
            <span>Uploading Files</span>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">{device.uploadHint}</p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <ShieldCheck className="h-4 w-4 text-accent" />
            <span>Public IMEI Authenticity</span>
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">
            Verify any dispatched 15-digit IMEI or serial number at{' '}
            <Link to="/verify" className="font-medium text-accent hover:underline">
              /verify
            </Link>{' '}
            without exposing buyer identity or pricing.
          </p>
        </div>
      </div>
    </div>
  );
};
