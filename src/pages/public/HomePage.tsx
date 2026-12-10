import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, Plus } from 'lucide-react';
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
  previewLine: string;
  image: string;
}> = [
  {
    slug: 'smartphones',
    title: 'Smartphones',
    subtitle: 'iPhone, Samsung Galaxy & Pixel',
    previewLine: 'Flagship Phones',
    image: '/store/cat-smartphones.jpg',
  },
  {
    slug: 'laptops',
    title: 'Laptops',
    subtitle: 'MacBook, Dell, ThinkPad & HP',
    previewLine: 'Pro & Business Laptops',
    image: '/store/cat-laptops.jpg',
  },
  {
    slug: 'tablets',
    title: 'Tablets',
    subtitle: 'iPad Pro, iPad Air & Galaxy Tab',
    previewLine: 'iPads & Tablets',
    image: '/store/cat-tablets.jpg',
  },
  {
    slug: 'accessories',
    title: 'Accessories',
    subtitle: 'Earbuds, Fast Chargers & Power Banks',
    previewLine: 'Audio & Charging Gear',
    image: '/store/cat-accessories.jpg',
  },
];

const GRADE_MATRIX = [
  { grade: 'Brand New Sealed', battery: '100% battery', warranty: 'Factory warranty' },
  { grade: 'Grade A+', battery: '88%+ battery', warranty: '90-day warranty' },
  { grade: 'Grade A', battery: '85%+ battery', warranty: '60-day warranty' },
  { grade: 'Grade B', battery: '80%+ battery', warranty: '30-day warranty' },
  { grade: 'Grade D (Clearance)', battery: 'Listed per unit', warranty: 'Sold as-is' },
];

const TRADE_STEPS = [
  {
    step: '01',
    title: 'Choose your devices',
    detail:
      'Pick the models, storage sizes, and colors you need. Mixing options in the same condition grade still counts toward bulk discounts.',
  },
  {
    step: '02',
    title: 'Pay by bank transfer',
    detail:
      'Confirming your order holds your stock for 60 minutes. Transfer directly to our business bank account with zero card charges.',
  },
  {
    step: '03',
    title: 'Pick up or deliver',
    detail:
      'Collect in person using your private 6-digit pickup code, or choose nationwide delivery with every IMEI and serial number logged.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Why do bank details only appear after I place an order?',
    a: 'Keeping our business bank account details inside your signed-in order page protects buyers from fake accounts and transfer scams.',
  },
  {
    q: 'Can I split a large payment across more than one transfer?',
    a: 'Yes. You can send partial transfers from one or more bank accounts and upload each receipt on the same order.',
  },
  {
    q: 'How does warranty work after I sell a device to my customer?',
    a: 'Anyone can check a device on our IMEI Check page using its 15-digit IMEI without seeing your wholesale price. Devices are covered within their warranty period as long as the seal is intact, there is no screen or water damage, and iCloud or Google lock is turned off.',
  },
  {
    q: 'How does pickup stay secure if I send someone to collect my order?',
    a: 'When your order is packed, a one-time 6-digit pickup code appears privately in your account. Only the person with that code can collect your items.',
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
        .limit(12);
      return (data ?? []) as CatalogProduct[];
    },
  });

  // Use live product photo for a category card when one is published, otherwise use studio photo
  const liveCategoryCovers = useMemo(() => {
    const map: Partial<Record<ProductCategory, string>> = {};
    for (const p of featuredProducts) {
      if (map[p.category]) continue;
      const cover =
        p.product_media?.find((m) => m.media_role === 'studio_cover') ?? p.product_media?.[0];
      if (cover?.cloudinary_url) {
        map[p.category] = cover.cloudinary_url;
      }
    }
    return map;
  }, [featuredProducts]);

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
      {/* 1. CLEAN DARK CARBON HERO */}
      <section className="relative overflow-hidden bg-[#0D1015] text-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="relative grid min-h-[470px] items-center gap-8 py-12 lg:min-h-[520px] lg:grid-cols-12 lg:py-16">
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
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#10B981]">
                MyElectrade Wholesale
              </p>

              <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-5xl">
                Wholesale phones, laptops, and tablets. Ready to ship.
              </h1>

              <p className="mt-4 text-base leading-relaxed text-slate-300">
                Tested devices priced for resellers and businesses. Clear condition grades,
                automatic bulk discounts, and direct bank transfer with no card fees.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link to="/catalog">
                  <Button variant="accent" size="lg">
                    <span>Browse Store</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/verify">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center rounded-lg border border-white/20 bg-white/5 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10"
                  >
                    Check Device IMEI
                  </button>
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-5 text-xs text-slate-400">
                <span>Factory unlocked</span>
                <span className="hidden h-3 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
                <span>Tested before dispatch</span>
                <span className="hidden h-3 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
                <span>Pickup or nationwide delivery</span>
              </div>
            </div>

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

      {/* 2. SHOP BY CATEGORY */}
      <section className="border-b border-line bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-ink sm:text-2xl">Shop by Category</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Pick a category to see live models, grades, and bulk pricing.
              </p>
            </div>
            <Link
              to="/catalog"
              className="hidden items-center gap-1 text-sm font-medium text-accent hover:underline sm:inline-flex"
            >
              <span>View all</span>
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
                <div className="aspect-[4/3] overflow-hidden bg-[#EEF1F4] dark:bg-surface-soft">
                  <img
                    src={liveCategoryCovers[cat.slug] || cat.image}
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

      {/* 3. FEATURED LIVE STOCK (WITH VISUAL PREVIEW CARDS BEFORE FIRST LISTING) */}
      <section className="border-b border-line bg-surface-soft py-12 sm:py-16 dark:bg-bg">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-ink sm:text-2xl">
                {featuredProducts.length > 0 ? 'In Stock Now' : 'Upcoming Stock'}
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                {featuredProducts.length > 0
                  ? 'Select any device to choose storage, color, condition, and quantity.'
                  : 'New wholesale arrivals are being checked in. Sign in to request priority stock or add listings in Admin.'}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {isStaff && (
                <Link to="/admin/catalog">
                  <Button size="sm" variant="accent">
                    <Plus className="h-4 w-4" />
                    <span>Add Product</span>
                  </Button>
                </Link>
              )}
              <Link to="/catalog">
                <Button size="sm" variant="secondary">
                  <span>Open Store</span>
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
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {CATEGORY_CARDS.map((item) => (
                  <Link
                    key={item.slug}
                    to={isStaff ? '/admin/catalog' : '/app/sign-in'}
                    className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#EEF1F4] dark:bg-surface-soft">
                      <img
                        src={item.image}
                        alt={item.previewLine}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        loading="lazy"
                      />
                      <div className="absolute left-3 top-3">
                        <StatusBadge tone="neutral">Arriving soon</StatusBadge>
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <div className="text-xs font-medium text-ink-muted">{item.title}</div>
                      <h3 className="mt-1 text-sm font-semibold text-ink group-hover:text-accent">
                        {item.previewLine}
                      </h3>
                      <p className="mt-1 text-xs text-ink-muted">{item.subtitle}</p>
                      <div className="mt-auto flex items-center justify-between pt-4 text-xs font-semibold text-accent">
                        <span>{isStaff ? 'Add listing' : 'Request stock'}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {featuredProducts.slice(0, 8).map((product) => {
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
                      <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#EEF1F4] dark:bg-surface-soft">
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

      {/* 4. HOW IT WORKS */}
      <section className="border-b border-line bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">How Ordering Works</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {TRADE_STEPS.map(({ step, title, detail }) => (
              <div key={step} className="rounded-xl border border-line bg-surface p-6 shadow-card">
                <span className="font-mono-tabular text-xs font-semibold text-accent">
                  Step {step}
                </span>
                <h3 className="mt-3 text-base font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. CONDITION GRADES & BULK PRICE ESTIMATOR */}
      <section className="border-b border-line bg-surface-soft py-12 sm:py-16 dark:bg-bg">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <h2 className="text-xl font-bold text-ink">Condition Grades</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Every device is tested for battery health and physical condition before dispatch.
            </p>
            <div className="mt-5 overflow-hidden rounded-xl border border-line bg-surface shadow-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-soft text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Grade</th>
                    <th className="px-4 py-3 font-medium">Battery</th>
                    <th className="px-4 py-3 text-right font-medium">Coverage</th>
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
            <h2 className="text-xl font-bold text-ink">Estimate Your Bulk Price</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Move the slider to see how much you save on larger orders.
            </p>
            <div className="mt-5 rounded-xl border border-line bg-surface p-6 shadow-card">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="calc-qty" className="block text-xs font-medium text-ink-muted">
                    Quantity ({calcQty} units)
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
                    Price per unit (NGN)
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
                  <div className="text-xs text-ink-muted">Discount tier</div>
                  <div className="mt-1 text-sm font-semibold text-ink">{tierPreview.tierName}</div>
                  <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-accent">
                    {tierPreview.discountPct}% off
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface-soft p-3.5">
                  <div className="text-xs text-ink-muted">Your unit price</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-ink">
                    {formatNairaFromKobo(tierPreview.discountedUnitKobo)}
                  </div>
                </div>
                <div className="rounded-lg border border-line bg-surface-soft p-3.5">
                  <div className="text-xs text-ink-muted">Total savings</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-accent">
                    {formatNairaFromKobo(tierPreview.totalSavingsKobo)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. QUESTIONS & ANSWERS */}
      <section className="bg-bg py-12 sm:py-14">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <h2 className="text-xl font-bold text-ink sm:text-2xl">Questions &amp; Answers</h2>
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
