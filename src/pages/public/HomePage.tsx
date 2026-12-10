import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Layers,
  Plus,
  ScanBarcode,
  ShieldCheck,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import { DEFAULT_VOLUME_TIERS } from '../../lib/pricing.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import type { ProductCategory } from '../../lib/database.types.ts';
import type { CatalogProduct } from './CatalogPage.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';

const CATEGORY_CARDS: Array<{
  slug: ProductCategory;
  title: string;
  subtitle: string;
  image: string;
}> = [
  {
    slug: 'smartphones',
    title: 'Smartphones',
    subtitle: 'iPhone, Samsung Galaxy & Pixel',
    image: '/store/cat-smartphones.jpg',
  },
  {
    slug: 'laptops',
    title: 'Laptops',
    subtitle: 'MacBook, Dell, ThinkPad & HP',
    image: '/store/cat-laptops.jpg',
  },
  {
    slug: 'tablets',
    title: 'Tablets',
    subtitle: 'iPad Pro, iPad Air & Galaxy Tab',
    image: '/store/cat-tablets.jpg',
  },
  {
    slug: 'accessories',
    title: 'Accessories',
    subtitle: 'Earbuds, GaN Chargers & Cables',
    image: '/store/cat-accessories.jpg',
  },
];

const GRADE_MATRIX = [
  { grade: 'Brand New Sealed', battery: '100% (0 cycles)', warranty: 'OEM + DOA' },
  { grade: 'Grade A+ (Pristine)', battery: '88%+ battery', warranty: '90 days' },
  { grade: 'Grade A (Wholesale)', battery: '85%+ battery', warranty: '60 days' },
  { grade: 'Grade B (Value)', battery: '80%+ battery', warranty: '30 days' },
  { grade: 'Grade D (As-Is)', battery: 'Stated per lot', warranty: 'No warranty' },
];

const TRADE_STEPS = [
  {
    step: '01',
    title: 'Pick Models & Quantities',
    detail: 'Mix storage capacities and colors inside the same grade and SIM spec to unlock volume pricing.',
    Icon: Layers,
  },
  {
    step: '02',
    title: 'Pay by Bank Transfer',
    detail: 'Confirming your order holds stock for 60 minutes and unlocks corporate bank accounts with zero card fees.',
    Icon: Building2,
  },
  {
    step: '03',
    title: 'Collect or Ship Nationwide',
    detail: 'Pick up at your chosen fulfillment hub with a one-time 6-digit PIN or dispatch nationwide with an itemized IMEI manifest.',
    Icon: ScanBarcode,
  },
];

const FAQ_ITEMS = [
  {
    q: 'Why are corporate bank accounts only shown after I confirm an order?',
    a: 'Keeping settlement account numbers inside your signed-in order page protects buyers from impersonation and phishing scams.',
  },
  {
    q: 'Can I split a large wholesale payment across multiple bank transfers?',
    a: 'Yes. You can pay in multiple tranches from one or more accounts and upload each transfer receipt against the same order.',
  },
  {
    q: 'How does the hardware warranty work after I resell a device?',
    a: 'Your buyer can check device authenticity anytime on /verify using the 15-digit IMEI without seeing your wholesale price. Claims are covered within the grade window when the warranty seal is intact, there is no physical or liquid damage, and Activation Lock is off.',
  },
  {
    q: 'How does Hub Pickup protect me from runner fraud?',
    a: 'Once packed, a one-time 6-digit Pickup PIN appears privately in your account. Share that PIN only with your authorized runner so our hub can verify release.',
  },
];

const CATEGORY_FALLBACK: Record<ProductCategory, string> = {
  smartphones: '/store/cat-smartphones.jpg',
  laptops: '/store/cat-laptops.jpg',
  tablets: '/store/cat-tablets.jpg',
  accessories: '/store/cat-accessories.jpg',
};

export const HomePage: React.FC = () => {
  const { isStaff } = useAuth();
  const [calcQty, setCalcQty] = useState(10);
  const [calcUnitNaira, setCalcUnitNaira] = useState(850000);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const configured = isSupabaseConfigured();

  const { data: featuredProducts = [], isLoading: loadingProducts } = useQuery<CatalogProduct[]>({
    queryKey: ['home-featured-products'],
    enabled: configured,
    staleTime: 60_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('products')
        .select(
          'id, slug, title, brand, category, tracking_mode, summary, diagnostic_standard, walkaround_video_url, is_published, created_at, product_variants(id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active), product_media(id, product_id, variant_id, media_role, cloudinary_public_id, cloudinary_url, sort_order)'
        )
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .limit(8);
      return (data ?? []) as CatalogProduct[];
    },
  });

  const tierPreview = useMemo(() => {
    const qty = Math.max(1, calcQty);
    const baseKobo = Math.max(0, Math.round(calcUnitNaira)) * 100;
    const tier =
      [...DEFAULT_VOLUME_TIERS]
        .reverse()
        .find((t) => qty >= t.minQty && (t.maxQty === null || qty <= t.maxQty)) ??
      DEFAULT_VOLUME_TIERS[0];
    const discountedUnitKobo = Math.round((baseKobo * (10000 - tier.discountBps)) / 10000);
    const totalSavingsKobo = (baseKobo - discountedUnitKobo) * qty;
    return {
      tierName: tier.tierName,
      discountPct: (tier.discountBps / 100).toFixed(1),
      discountedUnitKobo,
      totalSavingsKobo,
    };
  }, [calcQty, calcUnitNaira]);

  return (
    <div>
      {/* 1. FLAGSHIP DARK CARBON COMMERCE HERO */}
      <section className="relative overflow-hidden bg-[#0D1015] text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="relative grid min-h-[470px] items-center gap-8 py-12 lg:min-h-[520px] lg:grid-cols-12 lg:py-16">
            {/* Background studio hero image on right */}
            <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[66%] lg:block">
              <img
                src="/store/hero-electronics.jpg"
                alt="Wholesale smartphones, laptops, and tablets"
                className="h-full w-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0D1015] via-[#0D1015]/70 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0D1015] to-transparent" />
            </div>

            <div className="relative z-10 max-w-xl lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                <span>Direct Multi-Hub Wholesale Stock</span>
              </div>

              <h1 className="mt-5 text-3xl font-bold tracking-tight text-white sm:text-5xl">
                Wholesale phones, laptops &amp; tablets. Ready to ship.
              </h1>

              <p className="mt-4 text-base leading-relaxed text-slate-300">
                Order 40-point tested devices with clear SIM specs, transparent cosmetic grading,
                step-ladder bulk pricing, and zero-fee corporate bank transfer.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link to="/catalog">
                  <Button variant="accent" size="lg">
                    <span>Shop Live Stock</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/verify">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#10B981]" />
                    <span>Verify Device IMEI</span>
                  </button>
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-5 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                  Factory Unlocked
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                  Tamper Warranty Seal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" />
                  Same-Day Hub Pickup
                </span>
              </div>
            </div>

            {/* Mobile hero image */}
            <div className="overflow-hidden rounded-xl border border-white/10 lg:hidden">
              <img
                src="/store/hero-electronics.jpg"
                alt="Wholesale smartphones, laptops, and tablets"
                className="aspect-[16/10] w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. SHOP BY CATEGORY VISUAL GRID */}
      <section className="border-b border-line bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-ink sm:text-2xl">Shop by Category</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Browse live fulfillment hub inventory across core wholesale hardware lines.
              </p>
            </div>
            <Link to="/catalog" className="hidden items-center gap-1 text-sm font-medium text-accent hover:underline sm:inline-flex">
              <span>View all stock</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {CATEGORY_CARDS.map((cat) => (
              <Link
                key={cat.slug}
                to={`/catalog?category=${cat.slug}`}
                className="group overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
              >
                <div className="aspect-[4/3] overflow-hidden bg-[#F4F6F8] dark:bg-surface-soft">
                  <img
                    src={cat.image}
                    alt={cat.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    loading="lazy"
                  />
                </div>
                <div className="flex items-center justify-between p-4">
                  <div>
                    <h3 className="text-base font-semibold text-ink group-hover:text-accent">
                      {cat.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">{cat.subtitle}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 3. LIVE STOREFRONT PRODUCT SHOWCASE RIGHT ON HOMEPAGE */}
      <section className="border-b border-line bg-surface-soft py-12 sm:py-16 dark:bg-bg">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-ink sm:text-2xl">Available Wholesale Lots</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Select any model to choose storage, color, SIM specification, and bulk quantity.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {isStaff && (
                <Link to="/admin/catalog">
                  <Button size="sm" variant="secondary">
                    <Plus className="h-4 w-4" />
                    <span>Add Product</span>
                  </Button>
                </Link>
              )}
              <Link to="/catalog">
                <Button size="sm">
                  <span>Open Full Store</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          <div className="mt-7">
            {loadingProducts ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-80 animate-pulse rounded-xl border border-line bg-surface" />
                ))}
              </div>
            ) : featuredProducts.length === 0 ? (
              <div className="flex flex-col items-center justify-between gap-6 rounded-xl border border-line bg-surface p-8 text-center shadow-card sm:flex-row sm:text-left">
                <div className="max-w-xl">
                  <h3 className="text-lg font-semibold text-ink">
                    {isStaff
                      ? 'Your storefront is ready for its first live product'
                      : 'Fresh wholesale hub inventory is being checked in'}
                  </h3>
                  <p className="mt-1.5 text-sm text-ink-muted">
                    {isStaff
                      ? 'Publish your first smartphone, laptop, tablet, or accessory in Admin Console and it will appear right here and in /catalog automatically.'
                      : 'Sign in to register your wholesale account, upload your CAC certificate, or request priority allocation from our sourcing desk.'}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-3">
                  {isStaff ? (
                    <Link to="/admin/catalog">
                      <Button variant="accent">
                        <Plus className="h-4 w-4" />
                        <span>Publish First Product</span>
                      </Button>
                    </Link>
                  ) : (
                    <Link to="/app/sign-in">
                      <Button>Sign In to Order</Button>
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {featuredProducts.map((product) => {
                  const activeVariants = (product.product_variants ?? []).filter((v) => v.is_active);
                  const totalQty = activeVariants.reduce((sum, v) => sum + v.available_qty, 0);
                  const lowestPrice =
                    activeVariants.length > 0
                      ? Math.min(...activeVariants.map((v) => v.unit_price_kobo))
                      : 0;
                  const cover =
                    product.product_media?.find((m) => m.media_role === 'studio_cover') ??
                    product.product_media?.[0];

                  return (
                    <Link
                      key={product.id}
                      to={`/catalog/${product.slug}`}
                      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#F4F6F8] dark:bg-surface-soft">
                        <img
                          src={cover?.cloudinary_url || CATEGORY_FALLBACK[product.category]}
                          alt={product.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          loading="lazy"
                        />
                        <div className="absolute left-3 top-3">
                          <StatusBadge tone={totalQty > 0 ? 'success' : 'warning'}>
                            {totalQty > 0 ? `${totalQty} in stock` : 'Waitlist'}
                          </StatusBadge>
                        </div>
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="text-xs font-medium text-ink-muted">{product.brand}</div>
                        <h3 className="mt-1 text-sm font-semibold text-ink group-hover:text-accent">
                          {product.title}
                        </h3>
                        <div className="mt-auto flex items-end justify-between pt-4">
                          <div>
                            <div className="text-[11px] text-ink-muted">From</div>
                            <div className="font-mono-tabular text-base font-bold text-ink">
                              {lowestPrice > 0 ? formatNairaFromKobo(lowestPrice) : 'Contact Desk'}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                            <span>Order</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. HOW ORDERING WORKS */}
      <section className="border-b border-line bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">How Ordering Works</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {TRADE_STEPS.map(({ step, title, detail, Icon }) => (
              <div key={step} className="rounded-xl border border-line bg-surface p-6 shadow-card">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-xs font-semibold text-accent">Step {step}</span>
                  <Icon className="h-5 w-5 text-ink-muted" />
                </div>
                <h3 className="mt-3.5 text-base font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. GRADING STANDARD & VOLUME ESTIMATOR SIDE BY SIDE */}
      <section className="border-b border-line bg-surface-soft py-12 sm:py-16 dark:bg-bg">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <h2 className="text-xl font-bold text-ink">Clear Hardware Grading</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Every device is sorted clearly by battery health and cosmetic tier.
            </p>
            <div className="mt-5 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-soft text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Grade</th>
                    <th className="px-4 py-3 font-medium">Battery</th>
                    <th className="px-4 py-3 text-right font-medium">Warranty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {GRADE_MATRIX.map((row) => (
                    <tr key={row.grade}>
                      <td className="px-4 py-3 font-semibold text-ink">{row.grade}</td>
                      <td className="px-4 py-3 text-ink-muted">{row.battery}</td>
                      <td className="px-4 py-3 text-right font-medium text-accent">{row.warranty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="flex items-center gap-2 text-xs font-medium text-accent">
              <Calculator className="h-4 w-4" />
              <span>Bulk Pricing Estimator</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-ink">See your volume discount in seconds</h2>
            <div className="mt-5 rounded-xl border border-line bg-surface p-6 shadow-card">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="calc-qty" className="block text-xs font-medium text-ink-muted">
                    Lot Quantity ({calcQty} units)
                  </label>
                  <input
                    id="calc-qty"
                    type="range"
                    min={1}
                    max={60}
                    value={calcQty}
                    onChange={(e) => setCalcQty(parseInt(e.target.value, 10))}
                    className="mt-3 w-full accent-[#059669]"
                  />
                  <div className="mt-1.5 flex justify-between text-xs text-ink-muted">
                    <span>1</span>
                    <span>3</span>
                    <span>10</span>
                    <span>50+</span>
                  </div>
                </div>
                <div>
                  <label htmlFor="calc-unit" className="block text-xs font-medium text-ink-muted">
                    Unit Price (NGN)
                  </label>
                  <input
                    id="calc-unit"
                    type="number"
                    min={10000}
                    step={10000}
                    value={calcUnitNaira}
                    onChange={(e) => setCalcUnitNaira(parseInt(e.target.value || '0', 10))}
                    className="font-mono-tabular mt-1.5 h-10 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm font-semibold text-ink"
                  />
                </div>
              </div>

              <div className="mt-5 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
                <div className="rounded-lg border border-line bg-surface-soft p-3.5">
                  <div className="text-xs text-ink-muted">Active Tier</div>
                  <div className="mt-1 text-sm font-semibold text-ink">{tierPreview.tierName}</div>
                  <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-accent">
                    -{tierPreview.discountPct}% off
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface-soft p-3.5">
                  <div className="text-xs text-ink-muted">Unit Price</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-ink">
                    {formatNairaFromKobo(tierPreview.discountedUnitKobo)}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface-soft p-3.5">
                  <div className="text-xs text-ink-muted">Lot Savings</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-accent">
                    {formatNairaFromKobo(tierPreview.totalSavingsKobo)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. COMPACT FAQ */}
      <section className="bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">Common Questions</h2>
          <div className="mt-5 divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
            {FAQ_ITEMS.map((item, idx) => {
              const open = openFaqIdx === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFaqIdx(open ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface-soft"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {open && (
                    <div className="px-5 pb-4 text-sm leading-relaxed text-ink-muted">{item.a}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
