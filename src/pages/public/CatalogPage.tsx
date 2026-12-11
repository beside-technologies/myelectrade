import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import type {
  DeviceGrade,
  ProductCategory,
  ProductMediaRow,
  ProductRow,
  ProductVariantRow,
  SimSpec,
} from '../../lib/database.types.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { parseProductSummary } from '../../lib/productSpecs.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { SELECT_CLASS } from '../../components/ui/FormControls.tsx';

export interface CatalogProduct extends ProductRow {
  product_variants: ProductVariantRow[];
  product_media: ProductMediaRow[];
}

const CATEGORIES: Array<{ value: ProductCategory | 'all'; label: string }> = [
  { value: 'all', label: 'All Stock' },
  { value: 'smartphones', label: 'Smartphones' },
  { value: 'laptops', label: 'Laptops' },
  { value: 'tablets', label: 'Tablets' },
  { value: 'accessories', label: 'Accessories' },
];

const GRADES: Array<DeviceGrade | 'all'> = [
  'all',
  'Brand New Sealed',
  'Grade A+ (Pristine)',
  'Grade A (Standard Wholesale)',
  'Grade B (Value Tier)',
  'Grade D (As-Is / Parts-Only)',
];

const SIM_SPECS: Array<SimSpec | 'all'> = [
  'all',
  'UK / EU Spec (Physical SIM + eSIM)',
  'US Spec (eSIM Only)',
  'HK / China Spec (Dual Physical SIM)',
  'Global Physical SIM',
];

const CATEGORY_FALLBACK_IMG: Record<ProductCategory, string> = {
  smartphones: '/store/cat-smartphones.jpg',
  laptops: '/store/cat-laptops.jpg',
  tablets: '/store/cat-tablets.jpg',
  accessories: '/store/cat-accessories.jpg',
};

export const CatalogPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { isStaff } = useAuth();

  const urlCategory = (searchParams.get('category') as ProductCategory | null) ?? 'all';
  const urlQuery = searchParams.get('q') ?? '';

  const [search, setSearch] = useState(urlQuery);
  const [category, setCategory] = useState<ProductCategory | 'all'>(
    ['smartphones', 'laptops', 'tablets', 'accessories'].includes(urlCategory) ? urlCategory : 'all'
  );
  const [grade, setGrade] = useState<DeviceGrade | 'all'>('all');
  const [simSpec, setSimSpec] = useState<SimSpec | 'all'>('all');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc' | 'stock_desc'>('newest');

  useEffect(() => {
    setSearch(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const nextCat = ['smartphones', 'laptops', 'tablets', 'accessories'].includes(urlCategory)
      ? urlCategory
      : 'all';
    setCategory(nextCat);
  }, [urlCategory]);

  const configured = isSupabaseConfigured();

  const { data: products = [], isLoading, error, refetch } = useQuery<CatalogProduct[]>({
    queryKey: ['public-catalog'],
    enabled: configured,
    staleTime: 60_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data, error: err } = await supabase
        .from('products')
        .select(
          'id, slug, title, brand, category, tracking_mode, summary, diagnostic_standard, walkaround_video_url, is_published, created_at, product_variants(id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active), product_media(id, product_id, variant_id, media_role, cloudinary_public_id, cloudinary_url, sort_order)'
        )
        .eq('is_published', true)
        .order('created_at', { ascending: false });
      if (err) throw new Error(err.message);
      return (data ?? []) as CatalogProduct[];
    },
  });

  const handleCategorySelect = (next: ProductCategory | 'all') => {
    setCategory(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'all') nextParams.delete('category');
    else nextParams.set('category', next);
    setSearchParams(nextParams, { replace: true });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (q && !`${p.title} ${p.brand} ${p.summary}`.toLowerCase().includes(q)) return false;
      const activeVariants = (p.product_variants ?? []).filter((v) => v.is_active);
      if (grade !== 'all' && !activeVariants.some((v) => v.grade === grade)) return false;
      if (simSpec !== 'all' && !activeVariants.some((v) => v.sim_spec === simSpec)) return false;
      if (inStockOnly && !activeVariants.some((v) => v.available_qty > 0)) return false;
      return true;
    });

    const getMinPrice = (p: CatalogProduct) => {
      const act = (p.product_variants ?? []).filter((v) => v.is_active);
      return act.length > 0 ? Math.min(...act.map((v) => v.unit_price_kobo)) : Number.MAX_SAFE_INTEGER;
    };
    const getTotalStock = (p: CatalogProduct) =>
      (p.product_variants ?? []).filter((v) => v.is_active).reduce((s, v) => s + v.available_qty, 0);

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return getMinPrice(a) - getMinPrice(b);
      if (sortBy === 'price_desc') return getMinPrice(b) - getMinPrice(a);
      if (sortBy === 'stock_desc') return getTotalStock(b) - getTotalStock(a);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [products, search, category, grade, simSpec, inStockOnly, sortBy]);

  return (
    <div className="min-h-[70vh] bg-surface-soft/50 pb-16 pt-8 dark:bg-bg">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* Store Page Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {category === 'all'
                ? 'Wholesale Electronics Store'
                : CATEGORIES.find((c) => c.value === category)?.label || 'Store'}
            </h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              Live wholesale hub inventory. Select any model to choose storage, color, grade, and bulk quantity.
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
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink"
            >
              <option value="newest">Sort: Newest Arrivals</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="stock_desc">Most Units in Stock</option>
            </select>
          </div>
        </div>

        {/* Category Pill Bar */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {CATEGORIES.map((c) => {
            const active = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => handleCategorySelect(c.value)}
                className={`rounded-full px-4 py-2 text-xs font-medium transition-all ${
                  active
                    ? 'bg-brand text-brand-ink shadow-sm'
                    : 'border border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {/* Store Layout: Filter Sidebar + Visual Product Grid */}
        <div className="mt-7 grid gap-7 lg:grid-cols-12">
          {/* Left Filters Panel */}
          <aside className="lg:col-span-3">
            <div className="sticky top-28 space-y-5 rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <SlidersHorizontal className="h-4 w-4 text-accent" />
                <span>Filter Inventory</span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Search Models</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="iPhone 15, MacBook..."
                    className="h-10 w-full rounded-lg border border-line-strong bg-surface-soft pl-9 pr-3 text-sm text-ink"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">Cosmetic Grade</label>
                <select
                  aria-label="Filter by grade"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value as DeviceGrade | 'all')}
                  className={SELECT_CLASS}
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g === 'all' ? 'All Grades' : g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-muted">SIM Specification</label>
                <select
                  aria-label="Filter by SIM specification"
                  value={simSpec}
                  onChange={(e) => setSimSpec(e.target.value as SimSpec | 'all')}
                  className={SELECT_CLASS}
                >
                  {SIM_SPECS.map((s) => (
                    <option key={s} value={s}>
                      {s === 'all' ? 'All SIM Specs' : s}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 border-t border-line pt-4 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-line-strong"
                />
                <span>In stock right now</span>
              </label>

              {(search || category !== 'all' || grade !== 'all' || simSpec !== 'all' || inStockOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    handleCategorySelect('all');
                    setGrade('all');
                    setSimSpec('all');
                    setInStockOnly(false);
                  }}
                  className="w-full text-center text-xs font-medium text-accent hover:underline"
                >
                  Reset all filters
                </button>
              )}
            </div>
          </aside>

          {/* Right Product Grid */}
          <div className="lg:col-span-9">
            {!configured ? (
              <StateBlock
                mode="empty"
                title="Store inventory is loading soon"
                description="Fresh wholesale stock is published directly from our fulfillment hub inventory desk."
              />
            ) : isLoading ? (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div
                    key={n}
                    className="h-80 animate-pulse rounded-xl border border-line bg-surface"
                  />
                ))}
              </div>
            ) : error ? (
              <StateBlock
                mode="error"
                title="Unable to load store inventory"
                description={error instanceof Error ? error.message : 'Please try again.'}
                action={
                  <Button variant="secondary" onClick={() => void refetch()}>
                    Retry
                  </Button>
                }
              />
            ) : filtered.length === 0 ? (
              <StateBlock
                mode="empty"
                title={
                  products.length === 0
                    ? 'No live products published yet'
                    : 'No models match your filters'
                }
                description={
                  products.length === 0
                    ? isStaff
                      ? 'Add your first smartphone, laptop, tablet, or accessory in Admin Console to make it live in the store immediately.'
                      : 'Our next wholesale container lot is being checked in at our fulfillment hub. Sign in to message our desk for priority allocation.'
                    : 'Try clearing one of your filters to see more available wholesale lots.'
                }
                action={
                  products.length === 0 && isStaff ? (
                    <Link to="/admin/catalog">
                      <Button>
                        <Plus className="h-4 w-4" />
                        <span>Add First Product</span>
                      </Button>
                    </Link>
                  ) : (
                    <Link to="/app/messages">
                      <Button variant="secondary">Request Stock Allocation</Button>
                    </Link>
                  )
                }
              />
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {filtered.map((product) => {
                  const activeVariants = (product.product_variants ?? []).filter((v) => v.is_active);
                  const totalQty = activeVariants.reduce((sum, v) => sum + v.available_qty, 0);
                  const lowestPrice =
                    activeVariants.length > 0
                      ? Math.min(...activeVariants.map((v) => v.unit_price_kobo))
                      : 0;
                  const cover =
                    product.product_media?.find((m) => m.media_role === 'studio_cover') ??
                    product.product_media?.[0];
                  const gradesPresent = Array.from(new Set(activeVariants.map((v) => v.grade)));
                  const fallbackImg = CATEGORY_FALLBACK_IMG[product.category];
                  const parsedSummary = parseProductSummary(product.summary);

                  return (
                    <Link
                      key={product.id}
                      to={`/catalog/${product.slug}`}
                      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:border-line-strong"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden border-b border-line bg-[#F4F6F8] dark:bg-surface-soft">
                        <img
                          src={cover?.cloudinary_url || fallbackImg}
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

                      <div className="flex flex-1 flex-col p-5">
                        <div className="text-xs font-medium text-ink-muted">{product.brand}</div>
                        <h2 className="mt-1 text-base font-semibold text-ink group-hover:text-accent">
                          {product.title}
                        </h2>
                        {parsedSummary.overview && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                            {parsedSummary.overview}
                          </p>
                        )}
                        {!parsedSummary.overview && parsedSummary.specs.length > 0 && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                            {parsedSummary.specs
                              .slice(0, 2)
                              .map((s) => `${s.label}: ${s.value}`)
                              .join(' | ')}
                          </p>
                        )}

                        {gradesPresent.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {gradesPresent.slice(0, 2).map((g) => (
                              <span
                                key={g}
                                className="rounded-md border border-line bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-muted"
                              >
                                {g.replace(' (Standard Wholesale)', '').replace(' (Pristine)', '')}
                              </span>
                            ))}
                            {activeVariants.length > 1 && (
                              <span className="rounded-md border border-line bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                                {activeVariants.length} options
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mt-auto flex items-end justify-between border-t border-line pt-4">
                          <div>
                            <div className="text-[11px] text-ink-muted">From</div>
                            <div className="font-mono-tabular text-lg font-bold text-ink">
                              {lowestPrice > 0 ? formatNairaFromKobo(lowestPrice) : 'Contact Desk'}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                            <span>Order</span>
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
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
      </div>
    </div>
  );
};
