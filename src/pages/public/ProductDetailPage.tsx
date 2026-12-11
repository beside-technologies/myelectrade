import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BellPlus,
  FileDown,
  MessageSquareShare,
  Minus,
  PlayCircle,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import type {
  PricingTierRow,
  ProductMediaRow,
  ProductRow,
  ProductVariantRow,
} from '../../lib/database.types.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { formatTrackingMode } from '../../lib/formatLabels.ts';
import { parseProductSummary } from '../../lib/productSpecs.ts';
import {
  buildTierGroupKey,
  calculateWholesaleCartTotals,
  DEFAULT_VOLUME_TIERS,
} from '../../lib/pricing.ts';
import { buildWhatsAppCartMessage, openPrintableProFormaInvoice } from '../../lib/pfi.ts';
import { useCart } from '../../context/CartContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import { Button } from '../../components/ui/Button.tsx';

interface DetailedProduct extends ProductRow {
  product_variants: ProductVariantRow[];
  product_media: ProductMediaRow[];
  pricing_tiers: PricingTierRow[];
}

const CATEGORY_STUDIO_PHOTO: Record<string, string> = {
  smartphones: '/store/cat-smartphones.jpg',
  laptops: '/store/cat-laptops.jpg',
  tablets: '/store/cat-tablets.jpg',
  accessories: '/store/cat-accessories.jpg',
};

function parseWalkaroundVideo(rawUrl: string | null | undefined):
  | { kind: 'youtube'; embedUrl: string }
  | { kind: 'direct'; src: string }
  | { kind: 'external'; href: string }
  | null {
  const url = (rawUrl ?? '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;

  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  if (ytMatch) {
    return { kind: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}` };
  }

  if (
    /\/video\/upload\//i.test(url) ||
    /\.(mp4|webm|mov)(\?.*)?$/i.test(url)
  ) {
    return { kind: 'direct', src: url };
  }

  return { kind: 'external', href: url };
}

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { getVariantQty, setVariantQuantity } = useCart();

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSim, setSelectedSim] = useState<string>('all');
  const [waitlistQty, setWaitlistQty] = useState(5);
  const [waitlistContact, setWaitlistContact] = useState('');
  const [waitlistStatus, setWaitlistStatus] = useState<string | null>(null);
  const [submittingWaitlist, setSubmittingWaitlist] = useState(false);

  const configured = isSupabaseConfigured();

  const { data: product, isLoading, error } = useQuery<DetailedProduct | null>({
    queryKey: ['public-product', slug],
    enabled: configured && Boolean(slug),
    staleTime: 30_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !slug) return null;
      const { data, error: err } = await supabase
        .from('products')
        .select(
          'id, slug, title, brand, category, tracking_mode, summary, diagnostic_standard, walkaround_video_url, is_published, created_at, product_variants(id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active), product_media(id, product_id, variant_id, media_role, cloudinary_public_id, cloudinary_url, sort_order), pricing_tiers(id, product_id, grade, sim_spec, tier_name, min_qty, max_qty, discount_bps, fixed_unit_price_kobo)'
        )
        .eq('slug', slug)
        .eq('is_published', true)
        .maybeSingle();
      if (err) throw new Error(err.message);
      return (data as DetailedProduct | null) ?? null;
    },
  });

  const activeVariants = useMemo(
    () => (product?.product_variants ?? []).filter((v) => v.is_active),
    [product]
  );

  const uniqueGrades = useMemo(
    () => Array.from(new Set(activeVariants.map((v) => v.grade))),
    [activeVariants]
  );
  const uniqueSims = useMemo(
    () => Array.from(new Set(activeVariants.map((v) => v.sim_spec))),
    [activeVariants]
  );

  const visibleVariants = useMemo(
    () =>
      activeVariants.filter((v) => {
        if (selectedGrade !== 'all' && v.grade !== selectedGrade) return false;
        if (selectedSim !== 'all' && v.sim_spec !== selectedSim) return false;
        return true;
      }),
    [activeVariants, selectedGrade, selectedSim]
  );

  const productSelectionSummary = useMemo(() => {
    if (!product) return null;
    const lines = activeVariants
      .map((variant) => ({
        variant,
        productTitle: product.title,
        qty: getVariantQty(variant.id),
      }))
      .filter((l) => l.qty > 0);
    return calculateWholesaleCartTotals(lines, { customTiers: product.pricing_tiers ?? [] });
  }, [product, activeVariants, getVariantQty]);

  const handleExportPfi = () => {
    if (!productSelectionSummary || productSelectionSummary.totalUnits === 0) return;
    const validUntil = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    openPrintableProFormaInvoice({
      pfiNumber: `MET-PFI-${Date.now().toString().slice(-6)}`,
      buyerName: profile?.full_name || user?.email || 'Wholesale Buyer',
      buyerPhone: profile?.phone || undefined,
      validUntilIso: validUntil,
      summary: productSelectionSummary,
    });
  };

  const handleShareWhatsApp = () => {
    if (!productSelectionSummary || productSelectionSummary.totalUnits === 0) return;
    const text = buildWhatsAppCartMessage({
      summary: productSelectionSummary,
      buyerName: profile?.full_name || undefined,
    });
    const desk = (import.meta.env.VITE_WHATSAPP_DESK_NUMBER as string | undefined)?.replace(/\D/g, '') ?? '';
    const url = desk
      ? `https://wa.me/${desk}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    const supabase = getSupabaseClient();
    if (!supabase || !user) {
      setWaitlistStatus('Sign in to your dealer account to register an automated restock request.');
      return;
    }
    setSubmittingWaitlist(true);
    setWaitlistStatus(null);
    const { error: err } = await supabase.from('stock_demand_requests').insert({
      user_id: user.id,
      product_id: product.id,
      requested_model_text: product.title,
      sim_spec: selectedSim === 'all' ? null : selectedSim,
      grade: selectedGrade === 'all' ? null : selectedGrade,
      requested_qty: Math.max(1, waitlistQty),
      contact_phone_or_email: waitlistContact.trim() || profile?.whatsapp_phone || user.email || '',
    });
    setSubmittingWaitlist(false);
    if (err) {
      setWaitlistStatus(err.message);
    } else {
      setWaitlistStatus('Demand request logged into Procurement Forecast. We will notify you once QA clears the lot.');
    }
  };

  if (!configured) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14">
        <StateBlock
          mode="empty"
          title="Supabase catalog connection required"
          description="Connect your Supabase project to browse live serialized variants and pricing tiers."
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14">
        <StateBlock mode="loading" title="Loading product details" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14">
        <StateBlock
          mode="error"
          title="Product not found"
          description={error instanceof Error ? error.message : 'This model is not currently published.'}
          action={
            <Link to="/catalog">
              <Button variant="secondary">Back to Catalog</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const totalLiveStock = activeVariants.reduce((sum, v) => sum + v.available_qty, 0);
  const mediaList = product.product_media ?? [];
  const mainPhotoUrl =
    mediaList[activePhotoIndex]?.cloudinary_url ||
    mediaList[0]?.cloudinary_url ||
    CATEGORY_STUDIO_PHOTO[product.category] ||
    '/store/cat-smartphones.jpg';
  const walkaroundVideo = parseWalkaroundVideo(product.walkaround_video_url);
  const parsedSummary = parseProductSummary(product.summary);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Link
        to="/catalog"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to Wholesale Catalog</span>
      </Link>

      {/* Product Header */}
      <div className="mt-5 grid gap-8 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <div className="overflow-hidden rounded-xl border border-line bg-surface-soft">
            <img
              src={mainPhotoUrl}
              alt={product.title}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
          {mediaList.length > 1 && (
            <div className="grid grid-cols-4 gap-2">
              {mediaList.slice(0, 8).map((media, idx) => (
                <button
                  key={media.id}
                  type="button"
                  onClick={() => setActivePhotoIndex(idx)}
                  className={`overflow-hidden rounded-md border transition-colors ${
                    activePhotoIndex === idx
                      ? 'border-accent ring-2 ring-accent/30'
                      : 'border-line hover:border-line-strong'
                  }`}
                >
                  <img
                    src={media.cloudinary_url}
                    alt={`${product.title} view ${idx + 1}`}
                    className="aspect-square w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {walkaroundVideo && (
            <div className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="flex items-center gap-2 border-b border-line bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink">
                <PlayCircle className="h-4 w-4 text-accent" />
                <span>Product Walkaround Video</span>
              </div>
              {walkaroundVideo.kind === 'youtube' ? (
                <iframe
                  src={walkaroundVideo.embedUrl}
                  title={`${product.title} walkaround video`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="aspect-video w-full border-0"
                />
              ) : walkaroundVideo.kind === 'direct' ? (
                <video
                  src={walkaroundVideo.src}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full bg-black"
                />
              ) : (
                <div className="p-3.5">
                  <a
                    href={walkaroundVideo.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
                  >
                    <PlayCircle className="h-4 w-4" />
                    <span>Open Hardware Walkaround Video</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-accent">
              {product.brand}
            </span>
            <StatusBadge tone="neutral">{formatTrackingMode(product.tracking_mode)}</StatusBadge>
            <StatusBadge tone={totalLiveStock > 0 ? 'success' : 'warning'}>
              {totalLiveStock > 0 ? `${totalLiveStock} Available` : 'Out of Stock'}
            </StatusBadge>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-ink sm:text-3xl">{product.title}</h1>
          {parsedSummary.overview && (
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">{parsedSummary.overview}</p>
          )}

          {parsedSummary.specs.length > 0 && (
            <div className="mt-5 rounded-xl border border-line bg-surface p-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Device Technical Specifications
              </h2>
              <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2">
                {parsedSummary.specs.map((spec) => (
                  <div key={spec.label} className="flex flex-col border-b border-line/70 pb-2">
                    <dt className="text-ink-muted">{spec.label}</dt>
                    <dd className="mt-0.5 font-medium text-ink">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2 rounded-brand border border-line bg-surface-soft px-3.5 py-2.5 text-xs text-ink-muted">
            <ShieldCheck className="h-4 w-4 text-accent shrink-0" />
            <span>
              Diagnostic Standard: <strong className="text-ink">{product.diagnostic_standard}</strong>.
              Volume discounts aggregate across storage and color variants sharing the same Grade and SIM Spec.
            </span>
          </div>

          {/* Step-Ladder Volume Tier Bar */}
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DEFAULT_VOLUME_TIERS.map((tier) => (
              <div key={tier.tierName} className="rounded-brand border border-line bg-surface p-3">
                <div className="text-[11px] font-semibold text-ink-muted">{tier.tierName}</div>
                <div className="mt-1 font-mono-tabular text-xs font-bold text-accent">
                  {tier.discountBps === 0 ? 'Base Price' : `-${(tier.discountBps / 100).toFixed(1)}%`}
                </div>
              </div>
            ))}
          </div>

          {/* Spec Filters */}
          <div className="mt-5 flex flex-wrap gap-3">
            <select
              aria-label="Filter matrix by grade"
              value={selectedGrade}
              onChange={(e) => setSelectedGrade(e.target.value)}
              className="rounded-brand border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
            >
              <option value="all">All Grades ({uniqueGrades.length})</option>
              {uniqueGrades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter matrix by SIM spec"
              value={selectedSim}
              onChange={(e) => setSelectedSim(e.target.value)}
              className="rounded-brand border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
            >
              <option value="all">All SIM Specs ({uniqueSims.length})</option>
              {uniqueSims.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <section className="mt-10">
        <h2 className="text-lg font-semibold text-ink">Available Variants &amp; Bulk Quantities</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Direct wholesale checkout starts at 3 total units (mix any products or variants). Need only 1 or 2 units? Select 1 or 2 below to start or join a{' '}
          <Link to="/group-buy" className="font-medium text-accent hover:underline">
            Group Buy pool
          </Link>
          .
        </p>

        {/* Desktop Table */}
        <div className="mt-4 hidden overflow-x-auto rounded-brand border border-line bg-surface md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-4 py-3">SKU / Storage &amp; Color</th>
                <th className="px-4 py-3">SIM &amp; Network</th>
                <th className="px-4 py-3">Grade &amp; Warranty</th>
                <th className="px-4 py-3 text-right">Available</th>
                <th className="px-4 py-3 text-right">Unit Price</th>
                <th className="px-4 py-3 text-right">Order Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visibleVariants.map((variant) => {
                const qty = getVariantQty(variant.id);
                const groupKey = buildTierGroupKey(variant);
                const pricedLine = productSelectionSummary?.lines.find((l) => l.variant.id === variant.id);
                return (
                  <tr key={variant.id} className={qty > 0 ? 'bg-tint/40' : ''}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink">
                        {variant.storage_label} / {variant.color_label}
                      </div>
                      <div className="font-mono-tabular text-xs text-ink-muted">{variant.sku}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-ink">{variant.sim_spec}</div>
                      <div className="text-ink-muted">{variant.network_lock}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-ink">{variant.grade}</div>
                      <div className="text-ink-muted">
                        {variant.packaging_type} / {variant.is_warranty_eligible ? 'Warranty Eligible' : 'As-Is / No Warranty'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                      {variant.available_qty}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular">
                      <div className="font-bold text-ink">
                        {formatNairaFromKobo(pricedLine?.effectiveUnitPriceKobo ?? variant.unit_price_kobo)}
                      </div>
                      {pricedLine && pricedLine.effectiveUnitPriceKobo < variant.unit_price_kobo && (
                        <div className="text-[11px] text-accent" title={groupKey}>
                          {pricedLine.tierName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${variant.sku}`}
                          onClick={() => setVariantQuantity(variant, product.title, qty - 1)}
                          disabled={qty <= 0}
                          className="rounded border border-line-strong p-1.5 text-ink disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={variant.available_qty}
                          value={qty}
                          onChange={(e) =>
                            setVariantQuantity(variant, product.title, parseInt(e.target.value || '0', 10))
                          }
                          aria-label={`Order quantity for ${variant.sku}`}
                          className="font-mono-tabular w-16 rounded border border-line-strong bg-surface px-2 py-1 text-center text-sm font-semibold"
                        />
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${variant.sku}`}
                          onClick={() => setVariantQuantity(variant, product.title, qty + 1)}
                          disabled={qty >= variant.available_qty}
                          className="rounded border border-line-strong p-1.5 text-ink disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Stacked Mobile Cards (360px+) */}
        <div className="mt-4 space-y-3 md:hidden">
          {visibleVariants.map((variant) => {
            const qty = getVariantQty(variant.id);
            const pricedLine = productSelectionSummary?.lines.find((l) => l.variant.id === variant.id);
            return (
              <div
                key={variant.id}
                className={`rounded-brand border p-4 ${qty > 0 ? 'border-accent bg-tint/30' : 'border-line bg-surface'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-ink">
                      {variant.storage_label} / {variant.color_label}
                    </div>
                    <div className="font-mono-tabular text-[11px] text-ink-muted">{variant.sku}</div>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="text-sm font-bold text-ink">
                      {formatNairaFromKobo(pricedLine?.effectiveUnitPriceKobo ?? variant.unit_price_kobo)}
                    </div>
                    <div className="text-[11px] text-ink-muted">Stock: {variant.available_qty}</div>
                  </div>
                </div>
                <div className="mt-2 text-xs text-ink-muted">
                  {variant.sim_spec} / {variant.network_lock} / {variant.grade} / {variant.packaging_type}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                  <span className="text-xs font-medium text-ink-muted">
                    {variant.is_warranty_eligible ? 'Warranty Eligible' : 'As-Is / No Warranty'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVariantQuantity(variant, product.title, qty - 1)}
                      disabled={qty <= 0}
                      className="rounded border border-line-strong p-1.5"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono-tabular w-8 text-center text-sm font-bold">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setVariantQuantity(variant, product.title, qty + 1)}
                      disabled={qty >= variant.available_qty}
                      className="rounded border border-line-strong p-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Sticky Selection Action Bar */}
        {productSelectionSummary && productSelectionSummary.totalUnits > 0 && (
          <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-brand border border-line-strong bg-surface-soft p-5 lg:flex-row lg:items-center">
            <div className="flex flex-wrap gap-6">
              <div>
                <div className="text-xs text-ink-muted">Selected Units</div>
                <div className="font-mono-tabular text-lg font-bold text-ink">
                  {productSelectionSummary.totalUnits}
                </div>
              </div>
              <div>
                <div className="text-xs text-ink-muted">Estimated Subtotal</div>
                <div className="font-mono-tabular text-lg font-bold text-ink">
                  {formatNairaFromKobo(productSelectionSummary.subtotalKobo)}
                </div>
              </div>
              <div>
                <div className="text-xs text-ink-muted">Total (incl. 7.5% VAT)</div>
                <div className="font-mono-tabular text-lg font-bold text-accent">
                  {formatNairaFromKobo(productSelectionSummary.grandTotalKobo)}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {productSelectionSummary.totalUnits < 3 && productSelectionSummary.lines.length === 1 && (
                <Button
                  size="sm"
                  variant="accent"
                  onClick={() =>
                    navigate(
                      `/group-buy?variant=${productSelectionSummary.lines[0].variant.id}&qty=${Math.min(
                        2,
                        productSelectionSummary.lines[0].qty
                      )}`
                    )
                  }
                >
                  <Users className="h-4 w-4" />
                  <span>Start Group Buy ({productSelectionSummary.totalUnits} {productSelectionSummary.totalUnits === 1 ? 'Unit' : 'Units'})</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={handleExportPfi}>
                <FileDown className="h-4 w-4" />
                <span>Download Quote (PDF)</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={handleShareWhatsApp}>
                <MessageSquareShare className="h-4 w-4" />
                <span>Share to WhatsApp</span>
              </Button>
              <Button size="sm" onClick={() => navigate('/app/cart')}>
                <ShoppingCart className="h-4 w-4" />
                <span>
                  {productSelectionSummary.totalUnits < 3
                    ? 'Cart (Mix to 3+ Units)'
                    : 'Review & Checkout'}
                </span>
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* Out-of-Stock Demand Waitlist -> Procurement Forecast */}
      <section className="mt-10 rounded-brand border border-line bg-surface-soft p-6">
        <div className="flex items-start gap-3">
          <BellPlus className="mt-0.5 h-5 w-5 text-accent shrink-0" />
          <div className="flex-1">
            <h3 className="text-base font-semibold text-ink">
              Need more units or a specific SIM or storage option?
            </h3>
            <p className="mt-1 text-sm text-ink-muted">
              Tell us what you need and our sourcing team will notify you as soon as matching stock arrives.
            </p>
            <form onSubmit={handleWaitlistSubmit} className="mt-4 grid gap-3 sm:grid-cols-3">
              <input
                type="number"
                min={1}
                value={waitlistQty}
                onChange={(e) => setWaitlistQty(parseInt(e.target.value || '1', 10))}
                placeholder="Requested quantity"
                className="font-mono-tabular rounded-brand border border-line-strong bg-surface px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={waitlistContact}
                onChange={(e) => setWaitlistContact(e.target.value)}
                placeholder="WhatsApp number or email"
                className="rounded-brand border border-line-strong bg-surface px-3 py-2 text-sm"
              />
              <Button type="submit" variant="secondary" loading={submittingWaitlist}>
                Register Stock Demand
              </Button>
            </form>
            {waitlistStatus && <p className="mt-3 text-xs font-medium text-accent">{waitlistStatus}</p>}
          </div>
        </div>
      </section>
    </div>
  );
};
