import React, { useEffect, useMemo, useState } from 'react';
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
import { AnimatedNaira, Reveal, SpotlightCard } from '../../components/ui/MotionPrimitives.tsx';

interface HeroSlide {
  id: 'all' | ProductCategory;
  tabLabel: string;
  title: string;
  subtitle: string;
  to: string;
  image: string;
  darkBackdrop: boolean;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'all',
    tabLabel: 'Lineup',
    title: 'Full Wholesale Lineup',
    subtitle: 'Phones, laptops, tablets, and accessories tested and ready to move.',
    to: '/catalog',
    image: '/store/hero-electronics.jpg',
    darkBackdrop: true,
  },
  {
    id: 'smartphones',
    tabLabel: 'Phones',
    title: 'Flagship Smartphones',
    subtitle: 'iPhone Pro, Samsung Galaxy S, and Pixel devices graded clearly.',
    to: '/catalog?category=smartphones',
    image: '/store/cat-smartphones.jpg',
    darkBackdrop: false,
  },
  {
    id: 'laptops',
    tabLabel: 'Laptops',
    title: 'Pro & Business Laptops',
    subtitle: 'MacBook Pro, MacBook Air, ThinkPad, and Dell XPS for resellers and teams.',
    to: '/catalog?category=laptops',
    image: '/store/cat-laptops.jpg',
    darkBackdrop: false,
  },
  {
    id: 'tablets',
    tabLabel: 'Tablets',
    title: 'iPads & Pro Tablets',
    subtitle: 'Clean screens, tested batteries, and clear Wi-Fi or cellular specs.',
    to: '/catalog?category=tablets',
    image: '/store/cat-tablets.jpg',
    darkBackdrop: false,
  },
  {
    id: 'accessories',
    tabLabel: 'Gear',
    title: 'Fast Chargers & Audio',
    subtitle: 'Wireless earbuds, GaN USB-C chargers, braided cables, and power banks.',
    to: '/catalog?category=accessories',
    image: '/store/cat-accessories.jpg',
    darkBackdrop: false,
  },
];

const MARQUEE_ITEMS = [
  'iPhone Pro Series',
  'MacBook Pro & Air',
  'Samsung Galaxy S',
  'iPad Pro & Air',
  'ThinkPad & Dell XPS',
  'Google Pixel',
  'GaN Fast Chargers',
  'Wireless Audio',
  'Factory Unlocked',
  'Direct Bank Transfer',
];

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

const GRADE_PROFILES = [
  {
    id: 'brand_new',
    shortLabel: 'Brand New',
    grade: 'Brand New Sealed',
    batteryPct: 100,
    batteryLabel: '100% battery (0 cycles)',
    warranty: 'Factory warranty',
    summary: 'Original sealed retail box with unused accessories and full manufacturer coverage.',
  },
  {
    id: 'grade_a_plus',
    shortLabel: 'Grade A+',
    grade: 'Grade A+ (Like New)',
    batteryPct: 92,
    batteryLabel: '88%+ battery health',
    warranty: '90-day warranty',
    summary: 'Clean screen and frame with barely noticeable wear. Ideal for premium retail customers.',
  },
  {
    id: 'grade_a',
    shortLabel: 'Grade A',
    grade: 'Grade A (Clean Wholesale)',
    batteryPct: 86,
    batteryLabel: '85%+ battery health',
    warranty: '60-day warranty',
    summary: 'Light handling marks only, fully tested hardware, strong resale margin for daily volume.',
  },
  {
    id: 'grade_b',
    shortLabel: 'Grade B',
    grade: 'Grade B (Value)',
    batteryPct: 81,
    batteryLabel: '80%+ battery health',
    warranty: '30-day warranty',
    summary: 'Visible light scratches with 100% working internals. Priced sharply for fast turnover.',
  },
  {
    id: 'grade_d',
    shortLabel: 'Clearance',
    grade: 'Grade D (Clearance)',
    batteryPct: 60,
    batteryLabel: 'Listed per unit',
    warranty: 'Sold as-is',
    summary: 'Discounted clearance or technician stock with exact notes disclosed before checkout.',
  },
];

const TRADE_STEPS = [
  {
    step: '01',
    title: 'Choose your devices',
    detail:
      'Pick the models, storage sizes, and colors you need. Mixing options in the same grade still unlocks lower bulk pricing.',
  },
  {
    step: '02',
    title: 'Pay by bank transfer',
    detail:
      'Placing your order holds stock for 60 minutes. Transfer directly to our verified business account with zero card charges.',
  },
  {
    step: '03',
    title: 'Pick up or deliver',
    detail:
      'Collect at our counter using your private 6-digit code, or choose nationwide delivery with every serial number logged.',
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

const QUICK_QTY_PRESETS = [3, 10, 25, 50];

export const HomePage: React.FC = () => {
  const { isStaff } = useAuth();
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [selectedGradeIdx, setSelectedGradeIdx] = useState(1);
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

  // Auto-cycle the interactive Hero hardware showcase unless user hovers over it
  useEffect(() => {
    if (heroPaused) return;
    const id = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5200);
    return () => window.clearInterval(id);
  }, [heroPaused]);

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

  const activeSlide = HERO_SLIDES[heroSlideIdx];
  const activeSlideImage =
    activeSlide.id !== 'all'
      ? liveCategoryCovers[activeSlide.id] || activeSlide.image
      : activeSlide.image;
  const activeGrade = GRADE_PROFILES[selectedGradeIdx];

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
      {/* 1. INTERACTIVE FLAGSHIP HERO STAGE */}
      <section className="relative overflow-hidden bg-[#0A0D12] text-white">
        {/* Architectural grid + breathing emerald studio light */}
        <div className="met-hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div
          className="met-glow-breathe pointer-events-none absolute -right-24 top-1/2 h-[460px] w-[460px] -translate-y-1/2 rounded-full bg-[#10B981]/20 blur-[120px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -left-32 -top-24 h-72 w-72 rounded-full bg-[#059669]/15 blur-[110px]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Kinetic Copy */}
            <div className="lg:col-span-5">
              <p className="met-hero-rise text-xs font-semibold uppercase tracking-[0.18em] text-[#10B981]">
                MyElectrade Wholesale
              </p>

              <h1 className="met-hero-rise-delay-1 mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-[3.3rem] lg:leading-[1.06]">
                Wholesale hardware.{' '}
                <span className="bg-gradient-to-r from-[#10B981] to-[#6EE7B7] bg-clip-text text-transparent">
                  Built to move fast.
                </span>
              </h1>

              <p className="met-hero-rise-delay-2 mt-5 text-base leading-relaxed text-slate-300">
                Tested phones, laptops, tablets, and accessories priced for resellers and
                businesses. Clear condition grades, automatic bulk discounts, and direct bank
                transfer with no card fees.
              </p>

              <div className="met-hero-rise-delay-3 mt-8 flex flex-wrap items-center gap-3">
                <Link to="/catalog">
                  <Button variant="accent" size="lg" className="met-sheen">
                    <span>Browse Store</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/verify">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center rounded-lg border border-white/15 bg-white/[0.04] px-5 text-sm font-medium text-white backdrop-blur-sm transition-all duration-200 hover:border-white/30 hover:bg-white/[0.09]"
                  >
                    Check Device IMEI
                  </button>
                </Link>
              </div>

              <div className="met-hero-rise-delay-3 mt-9 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-6 text-xs text-slate-400">
                <span>Factory unlocked</span>
                <span className="hidden h-3 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
                <span>Tested before dispatch</span>
                <span className="hidden h-3 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
                <span>Pickup or nationwide delivery</span>
              </div>
            </div>

            {/* Right Interactive 3D Hardware Stage */}
            <div
              className="lg:col-span-7"
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
            >
              <SpotlightCard
                tilt
                maxTiltDeg={4.5}
                className="overflow-hidden rounded-2xl border border-white/10 bg-[#12161F] shadow-2xl shadow-black/50"
              >
                <div
                  className={`relative aspect-[16/10] w-full overflow-hidden ${
                    activeSlide.darkBackdrop ? 'bg-[#0C0F14]' : 'bg-[#EAEEF2]'
                  }`}
                >
                  <div key={activeSlide.id} className="met-stage-enter h-full w-full">
                    <img
                      src={activeSlideImage}
                      alt={activeSlide.title}
                      className="met-float h-full w-full object-cover object-center"
                    />
                  </div>

                  {/* Sleek Bottom Glass Hardware Caption Overlay */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#0A0D12]/90 via-[#0A0D12]/40 to-transparent" />
                  <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-4 sm:inset-x-5 sm:bottom-5">
                    <div key={`${activeSlide.id}-copy`} className="met-stage-enter max-w-md">
                      <div className="text-sm font-semibold text-white sm:text-base">
                        {activeSlide.title}
                      </div>
                      <p className="mt-0.5 hidden text-xs text-slate-300 sm:block">
                        {activeSlide.subtitle}
                      </p>
                    </div>
                    <Link
                      to={activeSlide.to}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/20 bg-[#0A0D12]/75 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:border-[#10B981] hover:bg-[#059669]"
                    >
                      <span>Explore</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                {/* Interactive Slide Switcher Tabs + Animated Progress Bar */}
                <div className="grid grid-cols-5 border-t border-white/10 bg-[#0E121A]">
                  {HERO_SLIDES.map((slide, idx) => {
                    const isActive = idx === heroSlideIdx;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setHeroSlideIdx(idx)}
                        className={`relative px-2 py-3 text-center text-xs font-medium transition-colors sm:px-3 ${
                          isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span>{slide.tabLabel}</span>
                        {isActive && (
                          <span
                            key={`bar-${heroSlideIdx}-${heroPaused ? 'p' : 'r'}`}
                            className={`absolute inset-x-0 bottom-0 h-[2px] bg-[#10B981] ${
                              heroPaused ? '' : 'met-progress-bar'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </SpotlightCard>
            </div>
          </div>
        </div>
      </section>

      {/* 2. INFINITE HARDWARE LINEUP MARQUEE */}
      <div className="overflow-hidden border-b border-inverse-border bg-[#0F131B] py-3.5 text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
        <div className="met-marquee-track">
          {[0, 1].map((dup) => (
            <div key={dup} className="flex shrink-0 items-center">
              {MARQUEE_ITEMS.map((item) => (
                <span key={`${dup}-${item}`} className="flex items-center">
                  <span className="px-6 transition-colors hover:text-white">{item}</span>
                  <span className="text-[#10B981]/50" aria-hidden="true">
                    /
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* 3. ASYMMETRIC BENTO GRID - SHOP BY CATEGORY */}
      <section className="border-b border-line bg-bg py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                Categories
              </p>
              <h2 className="mt-2 text-2xl font-bold text-ink sm:text-3xl">Shop by Category</h2>
              <p className="mt-1.5 text-sm text-ink-muted">
                Pick a hardware line to see live models, grades, and bulk discounts.
              </p>
            </div>
            <Link
              to="/catalog"
              className="hidden items-center gap-1.5 text-sm font-semibold text-accent transition-transform hover:translate-x-0.5 sm:inline-flex"
            >
              <span>View full catalog</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>

          <div className="mt-8 grid gap-5 lg:grid-cols-12">
            {/* Large Hero Bento Card: Smartphones */}
            <Reveal delayMs={40} className="lg:col-span-6 lg:row-span-2">
              <SpotlightCard
                tilt
                maxTiltDeg={3}
                className="group h-full overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-accent/50"
              >
                <Link to="/catalog?category=smartphones" className="flex h-full flex-col">
                  <div className="relative aspect-[4/3] flex-1 overflow-hidden bg-[#EAEEF2] lg:aspect-auto lg:min-h-[380px]">
                    <img
                      src={liveCategoryCovers.smartphones || CATEGORY_CARDS[0].image}
                      alt="Smartphones"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.07]"
                      loading="lazy"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#0D1015]/85 via-[#0D1015]/35 to-transparent" />
                    <div className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-4 text-white">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#10B981]">
                          Most Ordered
                        </div>
                        <h3 className="mt-1 text-2xl font-bold">Smartphones</h3>
                        <p className="mt-0.5 text-xs text-slate-200">
                          {CATEGORY_CARDS[0].subtitle}
                        </p>
                      </div>
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 backdrop-blur-md transition-all duration-300 group-hover:translate-x-1 group-hover:border-[#10B981] group-hover:bg-[#059669]">
                        <ArrowRight className="h-4 w-4 text-white" />
                      </span>
                    </div>
                  </div>
                </Link>
              </SpotlightCard>
            </Reveal>

            {/* Wide Top-Right Bento Card: Laptops */}
            <Reveal delayMs={110} className="lg:col-span-6">
              <SpotlightCard
                tilt
                maxTiltDeg={3}
                className="group overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-accent/50"
              >
                <Link
                  to="/catalog?category=laptops"
                  className="grid items-center sm:grid-cols-12"
                >
                  <div className="aspect-[16/10] overflow-hidden bg-[#EAEEF2] sm:col-span-7 sm:aspect-[4/3]">
                    <img
                      src={liveCategoryCovers.laptops || CATEGORY_CARDS[1].image}
                      alt="Laptops"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.07]"
                      loading="lazy"
                    />
                  </div>
                  <div className="flex flex-col justify-between p-5 sm:col-span-5">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">
                        Business Ready
                      </span>
                      <h3 className="mt-1.5 text-xl font-bold text-ink group-hover:text-accent">
                        Laptops
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                        {CATEGORY_CARDS[1].subtitle}
                      </p>
                    </div>
                    <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-ink transition-colors group-hover:text-accent">
                      <span>Explore laptops</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                    </div>
                  </div>
                </Link>
              </SpotlightCard>
            </Reveal>

            {/* Bottom-Right Paired Cards: Tablets & Accessories */}
            {[CATEGORY_CARDS[2], CATEGORY_CARDS[3]].map((cat, idx) => (
              <Reveal key={cat.slug} delayMs={170 + idx * 70} className="lg:col-span-3">
                <SpotlightCard
                  tilt
                  maxTiltDeg={3.5}
                  className="group h-full overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-accent/50"
                >
                  <Link to={`/catalog?category=${cat.slug}`} className="flex h-full flex-col">
                    <div className="aspect-[4/3] overflow-hidden bg-[#EAEEF2]">
                      <img
                        src={liveCategoryCovers[cat.slug] || cat.image}
                        alt={cat.title}
                        className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.08]"
                        loading="lazy"
                      />
                    </div>
                    <div className="flex flex-1 items-center justify-between gap-2 p-4">
                      <div>
                        <h3 className="text-base font-bold text-ink group-hover:text-accent">
                          {cat.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-ink-muted">{cat.subtitle}</p>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted transition-transform duration-300 group-hover:translate-x-1 group-hover:text-accent" />
                    </div>
                  </Link>
                </SpotlightCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 4. FEATURED LIVE STOCK (OR VISUAL UPCOMING STOCK PREVIEW) */}
      <section className="border-b border-line bg-surface-soft py-16 sm:py-20 dark:bg-bg">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                {featuredProducts.length > 0 ? 'Live Inventory' : 'Arriving Soon'}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-ink sm:text-3xl">
                {featuredProducts.length > 0 ? 'In Stock Now' : 'Upcoming Stock'}
              </h2>
              <p className="mt-1.5 text-sm text-ink-muted">
                {featuredProducts.length > 0
                  ? 'Select any model to choose storage, color, condition, and bulk quantity.'
                  : 'New wholesale arrivals are being checked in. Sign in to request priority stock or publish listings in Admin.'}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {isStaff && (
                <Link to="/admin/catalog">
                  <Button size="sm" variant="accent" className="met-sheen">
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
          </Reveal>

          <div className="mt-8">
            {loadingProducts ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-80 animate-pulse rounded-2xl border border-line bg-surface"
                  />
                ))}
              </div>
            ) : featuredProducts.length === 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {CATEGORY_CARDS.map((item, idx) => (
                  <Reveal key={item.slug} delayMs={idx * 75}>
                    <SpotlightCard
                      tilt
                      maxTiltDeg={3}
                      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-accent/50"
                    >
                      <Link
                        to={isStaff ? '/admin/catalog' : '/app/sign-in'}
                        className="flex h-full flex-col"
                      >
                        <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#EAEEF2]">
                          <img
                            src={item.image}
                            alt={item.previewLine}
                            className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.07]"
                            loading="lazy"
                          />
                          <div className="absolute left-3 top-3">
                            <StatusBadge tone="neutral">Arriving soon</StatusBadge>
                          </div>
                          <div className="absolute inset-x-0 bottom-0 translate-y-full bg-[#0A0D12]/85 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-md transition-transform duration-300 ease-out group-hover:translate-y-0">
                            {isStaff ? 'Publish listing now' : 'Sign in to reserve early'}
                          </div>
                        </div>
                        <div className="flex flex-1 flex-col p-4">
                          <div className="text-xs font-medium text-ink-muted">{item.title}</div>
                          <h3 className="mt-1 text-sm font-bold text-ink group-hover:text-accent">
                            {item.previewLine}
                          </h3>
                          <p className="mt-1 text-xs text-ink-muted">{item.subtitle}</p>
                          <div className="mt-auto flex items-center justify-between pt-4 text-xs font-semibold text-accent">
                            <span>{isStaff ? 'Add listing' : 'Request stock'}</span>
                            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                          </div>
                        </div>
                      </Link>
                    </SpotlightCard>
                  </Reveal>
                ))}
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {featuredProducts.slice(0, 8).map((product, idx) => {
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
                    <Reveal key={product.id} delayMs={(idx % 4) * 75}>
                      <SpotlightCard
                        tilt
                        maxTiltDeg={3}
                        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-accent/50"
                      >
                        <Link to={`/catalog/${product.slug}`} className="flex h-full flex-col">
                          <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#EAEEF2]">
                            <img
                              src={cover?.cloudinary_url || CATEGORY_FALLBACK[product.category]}
                              alt={product.title}
                              className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.07]"
                              loading="lazy"
                            />
                            <div className="absolute left-3 top-3">
                              <StatusBadge tone={totalQty > 0 ? 'success' : 'warning'}>
                                {totalQty > 0 ? `${totalQty} in stock` : 'Waitlist'}
                              </StatusBadge>
                            </div>
                            <div className="absolute inset-x-0 bottom-0 translate-y-full bg-[#0A0D12]/85 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-md transition-transform duration-300 ease-out group-hover:translate-y-0">
                              View specs &amp; bulk prices
                            </div>
                          </div>
                          <div className="flex flex-1 flex-col p-4">
                            <div className="text-xs font-medium text-ink-muted">{product.brand}</div>
                            <h3 className="mt-1 text-sm font-bold text-ink group-hover:text-accent">
                              {product.title}
                            </h3>
                            <div className="mt-auto flex items-end justify-between pt-4">
                              <div>
                                <div className="text-[11px] text-ink-muted">From</div>
                                <div className="font-mono-tabular text-base font-bold text-ink">
                                  {lowestPrice > 0
                                    ? formatNairaFromKobo(lowestPrice)
                                    : 'Contact Desk'}
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                                <span>Order</span>
                                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                              </span>
                            </div>
                          </div>
                        </Link>
                      </SpotlightCard>
                    </Reveal>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. KINETIC 3-STEP ORDERING TIMELINE (DARK CARBON CONTRAST BAND) */}
      <section className="relative overflow-hidden border-b border-inverse-border bg-[#0A0D12] py-16 text-white sm:py-20">
        <div
          className="pointer-events-none absolute left-1/2 top-0 h-56 w-[560px] -translate-x-1/2 rounded-full bg-[#10B981]/10 blur-[110px]"
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#10B981]">
              Simple Trade Flow
            </p>
            <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">How Ordering Works</h2>
          </Reveal>

          {/* Animated horizontal signal track connecting steps on desktop */}
          <div className="relative mt-10">
            <div
              className="pointer-events-none absolute left-8 right-8 top-9 hidden h-px overflow-hidden bg-white/10 md:block"
              aria-hidden="true"
            >
              <div className="met-beam h-full w-40 bg-gradient-to-r from-transparent via-[#10B981] to-transparent" />
            </div>

            <div className="grid gap-5 md:grid-cols-3">
              {TRADE_STEPS.map(({ step, title, detail }, idx) => (
                <Reveal key={step} delayMs={idx * 110}>
                  <SpotlightCard className="h-full rounded-2xl border border-white/10 bg-[#11151E] p-6 hover:border-[#10B981]/45">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#10B981]/35 bg-[#10B981]/10 font-mono-tabular text-xs font-bold text-[#10B981]">
                        {step}
                      </span>
                      <span className="font-mono-tabular text-3xl font-bold text-white/[0.06]">
                        {step}
                      </span>
                    </div>
                    <h3 className="mt-5 text-lg font-bold text-white">{title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">{detail}</p>
                  </SpotlightCard>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 6. INTERACTIVE CONDITION INSPECTOR & ROLLING BULK PRICE ESTIMATOR */}
      <section className="border-b border-line bg-bg py-16 sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-12">
          {/* Interactive Condition Grade Switcher */}
          <Reveal direction="left" className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              Quality Control
            </p>
            <h2 className="mt-2 text-2xl font-bold text-ink">Condition Grades</h2>
            <p className="mt-1.5 text-sm text-ink-muted">
              Select a grade to inspect battery standards and warranty coverage.
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              {GRADE_PROFILES.map((item, idx) => {
                const active = idx === selectedGradeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedGradeIdx(idx)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
                      active
                        ? 'bg-brand text-brand-ink shadow-sm'
                        : 'border border-line bg-surface-soft text-ink-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>

            <SpotlightCard className="mt-4 rounded-2xl border border-line bg-surface p-6 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-ink">{activeGrade.grade}</h3>
                <StatusBadge tone={activeGrade.id === 'grade_d' ? 'warning' : 'success'}>
                  {activeGrade.warranty}
                </StatusBadge>
              </div>

              <p className="mt-3 text-sm leading-relaxed text-ink-muted">{activeGrade.summary}</p>

              <div className="mt-5 border-t border-line pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-ink-muted">Minimum Battery Health</span>
                  <span className="font-mono-tabular font-semibold text-ink">
                    {activeGrade.batteryLabel}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#10B981] transition-all duration-500 ease-out"
                    style={{ width: `${activeGrade.batteryPct}%` }}
                  />
                </div>
              </div>
            </SpotlightCard>
          </Reveal>

          {/* Animated Bulk Price Configurator */}
          <Reveal direction="right" delayMs={80} className="lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              Bulk Calculator
            </p>
            <h2 className="mt-2 text-2xl font-bold text-ink">Estimate Your Bulk Price</h2>
            <p className="mt-1.5 text-sm text-ink-muted">
              Drag the slider or tap a preset quantity to watch your savings update live.
            </p>

            <SpotlightCard className="mt-5 rounded-2xl border border-line bg-surface p-6 shadow-card">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="calc-qty" className="text-xs font-medium text-ink-muted">
                      Quantity
                    </label>
                    <span className="font-mono-tabular text-sm font-bold text-accent">
                      {calcQty} units
                    </span>
                  </div>
                  <input
                    id="calc-qty"
                    type="range"
                    min={1}
                    max={60}
                    value={calcQty}
                    onChange={(e) => setCalcQty(parseInt(e.target.value, 10))}
                    className="mt-3 w-full cursor-pointer accent-[#059669]"
                  />
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {QUICK_QTY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCalcQty(preset)}
                        className={`rounded-md px-2.5 py-1 font-mono-tabular text-xs font-semibold transition-colors ${
                          calcQty === preset
                            ? 'bg-accent text-white'
                            : 'border border-line bg-surface-soft text-ink-muted hover:text-ink'
                        }`}
                      >
                        {preset} pcs
                      </button>
                    ))}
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
                    className="font-mono-tabular mt-2 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm font-semibold text-ink"
                  />
                </div>
              </div>

              <div className="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
                <div className="rounded-xl border border-line bg-surface-soft p-4">
                  <div className="text-xs text-ink-muted">Discount tier</div>
                  <div className="mt-1 text-sm font-bold text-ink">{tierPreview.tierName}</div>
                  <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-accent">
                    {tierPreview.discountPct}% off
                  </div>
                </div>
                <div className="rounded-xl border border-line bg-surface-soft p-4">
                  <div className="text-xs text-ink-muted">Your unit price</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-ink">
                    <AnimatedNaira kobo={tierPreview.discountedUnitKobo} />
                  </div>
                </div>
                <div className="rounded-xl border border-accent/30 bg-tint p-4">
                  <div className="text-xs font-medium text-accent">Total savings</div>
                  <div className="mt-1 font-mono-tabular text-base font-bold text-accent">
                    <AnimatedNaira kobo={tierPreview.totalSavingsKobo} />
                  </div>
                </div>
              </div>
            </SpotlightCard>
          </Reveal>
        </div>
      </section>

      {/* 7. SMOOTH ACCORDION FAQ + CLOSING BANNER */}
      <section className="bg-surface-soft py-16 sm:py-20 dark:bg-bg">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <Reveal>
            <h2 className="text-2xl font-bold text-ink sm:text-3xl">Questions &amp; Answers</h2>
          </Reveal>

          <Reveal delayMs={80} className="mt-6 divide-y divide-line rounded-2xl border border-line bg-surface shadow-card">
            {FAQ_ITEMS.map((item, idx) => {
              const open = openFaqIdx === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFaqIdx(open ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface-soft"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-300 ${
                        open ? 'rotate-180 text-accent' : ''
                      }`}
                    />
                  </button>
                  <div className="met-accordion-panel" data-open={open}>
                    <div className="met-accordion-inner">
                      <div className="px-6 pb-5 text-sm leading-relaxed text-ink-muted">
                        {item.a}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </Reveal>

          {/* Closing Conversion Card */}
          <Reveal delayMs={120} direction="scale" className="mt-12">
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0A0D12] px-6 py-10 text-white sm:px-10">
              <div
                className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full bg-[#10B981]/20 blur-[90px]"
                aria-hidden="true"
              />
              <div className="relative flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
                <div className="max-w-lg">
                  <h3 className="text-2xl font-bold tracking-tight text-white">
                    Ready to place your next wholesale order?
                  </h3>
                  <p className="mt-2 text-sm text-slate-300">
                    Create your account in under a minute to check live prices, lock stock, and
                    track every device by IMEI.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link to="/catalog">
                    <Button variant="accent" size="lg" className="met-sheen">
                      <span>Browse Store</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
};
