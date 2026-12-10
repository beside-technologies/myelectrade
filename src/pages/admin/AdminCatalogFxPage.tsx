import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Layers, Plus, Save, Trash2, TrendingUp, Truck, Upload } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type {
  DeviceGrade,
  NetworkLock,
  ProductCategory,
  ProductRow,
  ProductVariantInternalPricingRow,
  ProductVariantRow,
  SimSpec,
  TrackingMode,
} from '../../lib/database.types.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../../lib/money.ts';
import { simulateMasterFxUpdate } from '../../lib/pricing.ts';
import { buildAdminWhatsAppBroadcast } from '../../lib/pfi.ts';
import { uploadSignedCloudinaryAsset } from '../../lib/cloudinaryClient.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  FileUploadField,
  INPUT_CLASS,
  LABEL_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TabBar,
} from '../../components/ui/FormControls.tsx';
import { formatTrackingMode } from '../../lib/formatLabels.ts';

interface AdminVariantJoined extends ProductVariantRow {
  products?: { title: string; slug: string; tracking_mode?: TrackingMode } | null;
  product_variant_internal_pricing?:
    | ProductVariantInternalPricingRow
    | ProductVariantInternalPricingRow[]
    | null;
}

interface PricingTierRow {
  id: string;
  product_id: string;
  grade: string;
  sim_spec: string;
  tier_name: string;
  min_qty: number;
  max_qty: number | null;
  discount_bps: number;
  products?: { title: string } | Array<{ title: string }> | null;
}

interface ShippingRateAdminRow {
  id: string;
  zone_code: string;
  zone_name: string;
  delivery_mode: string;
  flat_fee_kobo: number;
  insurance_bps: number;
  estimated_transit_label: string;
  is_active: boolean;
}

export const AdminCatalogFxPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();

  // Product Form State
  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('Apple');
  const [category, setCategory] = useState<ProductCategory>('smartphones');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('imei_serialized');
  const [summary, setSummary] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Variant Form State
  const [selectedProductId, setSelectedProductId] = useState('');
  const [sku, setSku] = useState('');
  const [storageLabel, setStorageLabel] = useState('256GB');
  const [colorLabel, setColorLabel] = useState('Natural Titanium');
  const [simSpec, setSimSpec] = useState<SimSpec>('UK / EU Spec (Physical SIM + eSIM)');
  const [networkLock, setNetworkLock] = useState<NetworkLock>('Factory Unlocked (FU)');
  const [grade, setGrade] = useState<DeviceGrade>('Grade A (Standard Wholesale)');
  const [pricingMode, setPricingMode] = useState<'fixed_ngn' | 'fx_usd'>('fx_usd');
  const [baseUsd, setBaseUsd] = useState('800');
  const [unitPriceNaira, setUnitPriceNaira] = useState('1280000');
  const [floorPriceNaira, setFloorPriceNaira] = useState('1180000');
  const [savingVariant, setSavingVariant] = useState(false);

  // Media Upload State
  const [mediaProductId, setMediaProductId] = useState('');
  const [mediaRole, setMediaRole] = useState<'studio_cover' | 'hub_tray_photo' | 'diagnostic_screenshot'>('studio_cover');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [videoProductId, setVideoProductId] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [editVideoUrl, setEditVideoUrl] = useState('');
  const [savingVideo, setSavingVideo] = useState(false);

  // Master FX State
  const [newFxNaira, setNewFxNaira] = useState('1600');
  const [fxReason, setFxReason] = useState('Daily market FX refresh');
  const [ownerConfirmShift, setOwnerConfirmShift] = useState(false);
  const [committingFx, setCommittingFx] = useState(false);

  // Step-Ladder Pricing Tier Form
  const [tierProductId, setTierProductId] = useState('');
  const [tierGrade, setTierGrade] = useState<DeviceGrade>('Grade A (Standard Wholesale)');
  const [tierSimSpec, setTierSimSpec] = useState<SimSpec>('UK / EU Spec (Physical SIM + eSIM)');
  const [tierName, setTierName] = useState('Wholesale 10+ Units');
  const [tierMinQty, setTierMinQty] = useState('10');
  const [tierDiscountPct, setTierDiscountPct] = useState('4');

  // Inline Variant & Shipping Rate Edit Maps
  const [variantPriceEdit, setVariantPriceEdit] = useState<Record<string, string>>({});
  const [variantQtyEdit, setVariantQtyEdit] = useState<Record<string, string>>({});
  const [rateFeeEdit, setRateFeeEdit] = useState<Record<string, string>>({});
  const [rateInsEdit, setRateInsEdit] = useState<Record<string, string>>({});
  const [rateLabelEdit, setRateLabelEdit] = useState<Record<string, string>>({});

  const [activeTab, setActiveTab] = useState<'inventory' | 'create' | 'media' | 'fx' | 'shipping'>('inventory');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [broadcastCopied, setBroadcastCopied] = useState(false);

  const { data } = useQuery({
    queryKey: ['admin-catalog-fx'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return {
          fxKobo: 160000,
          products: [] as ProductRow[],
          variants: [] as AdminVariantJoined[],
          tiers: [] as PricingTierRow[],
          shippingRates: [] as ShippingRateAdminRow[],
        };
      }

      const [fxRes, prodRes, varRes, tierRes, shipRes] = await Promise.all([
        supabase.from('fx_settings').select('ngn_per_usd_kobo').eq('id', 1).maybeSingle(),
        supabase
          .from('products')
          .select('id, slug, title, brand, category, tracking_mode, summary, diagnostic_standard, walkaround_video_url, is_published, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('product_variants')
          .select(
            'id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active, products(title, slug, tracking_mode), product_variant_internal_pricing(variant_id, pricing_mode, base_usd_cents, min_floor_kobo)'
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('pricing_tiers')
          .select('id, product_id, grade, sim_spec, tier_name, min_qty, max_qty, discount_bps, products(title)')
          .order('min_qty', { ascending: true }),
        supabase
          .from('shipping_rates')
          .select('id, zone_code, zone_name, delivery_mode, flat_fee_kobo, insurance_bps, estimated_transit_label, is_active')
          .order('zone_code', { ascending: true }),
      ]);

      return {
        fxKobo: fxRes.data?.ngn_per_usd_kobo ?? 160000,
        products: (prodRes.data ?? []) as ProductRow[],
        variants: (varRes.data ?? []) as unknown as AdminVariantJoined[],
        tiers: (tierRes.data ?? []) as unknown as PricingTierRow[],
        shippingRates: (shipRes.data ?? []) as ShippingRateAdminRow[],
      };
    },
  });

  const dryRun = useMemo(() => {
    const proposedKobo = nairaInputToKobo(newFxNaira);
    if (!data || proposedKobo <= 0) return null;
    try {
      return simulateMasterFxUpdate({
        oldNgnPerUsdKobo: data.fxKobo,
        newNgnPerUsdKobo: proposedKobo,
        variants: data.variants.map((v) => {
          const ip = Array.isArray(v.product_variant_internal_pricing)
            ? v.product_variant_internal_pricing[0] ?? null
            : v.product_variant_internal_pricing ?? null;
          return {
            id: v.id,
            sku: v.sku,
            unit_price_kobo: v.unit_price_kobo,
            internal_pricing: ip,
          };
        }),
      });
    } catch {
      return null;
    }
  }, [data, newFxNaira]);

  const handleToggleProductPublish = async (productId: string, currentlyPublished: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    const { error } = await supabase
      .from('products')
      .update({ is_published: !currentlyPublished, updated_at: new Date().toISOString() })
      .eq('id', productId);
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(!currentlyPublished ? 'Product published live to storefront.' : 'Product unpublished (hidden from buyers).');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleSaveVariantInline = async (v: AdminVariantJoined) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    const priceInput = variantPriceEdit[v.id];
    const nextPriceKobo = priceInput !== undefined ? nairaInputToKobo(priceInput) : v.unit_price_kobo;
    const isQtyOnly = v.products?.tracking_mode === 'quantity_only';
    const qtyInput = variantQtyEdit[v.id];
    const nextQty =
      isQtyOnly && qtyInput !== undefined
        ? Math.max(0, parseInt(qtyInput || '0', 10) || 0)
        : undefined;

    const patch: Record<string, number | string> = {
      unit_price_kobo: nextPriceKobo,
      updated_at: new Date().toISOString(),
    };
    if (nextQty !== undefined) patch.available_qty = nextQty;

    const { error } = await supabase.from('product_variants').update(patch).eq('id', v.id);
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(`Updated ${v.sku} (${formatNairaFromKobo(nextPriceKobo)}${nextQty !== undefined ? `, Qty: ${nextQty}` : ''}).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleToggleVariantActive = async (v: AdminVariantJoined) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    const { error } = await supabase
      .from('product_variants')
      .update({ is_active: !v.is_active, updated_at: new Date().toISOString() })
      .eq('id', v.id);
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(`${v.sku} ${!v.is_active ? 'activated' : 'hidden from storefront'}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleAddPricingTier = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !tierProductId) return;
    setFeedback(null);
    const minQty = Math.max(1, parseInt(tierMinQty || '5', 10) || 5);
    const bps = Math.max(0, Math.min(5000, Math.round((parseFloat(tierDiscountPct || '0') || 0) * 100)));
    const { error } = await supabase.from('pricing_tiers').insert({
      product_id: tierProductId,
      grade: tierGrade,
      sim_spec: tierSimSpec,
      tier_name: tierName.trim() || `${minQty}+ Units`,
      min_qty: minQty,
      discount_bps: bps,
    });
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(`Added wholesale tier "${tierName.trim()}" (${(bps / 100).toFixed(1)}% off at ${minQty}+ units).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleDeleteTier = async (tierId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { error } = await supabase.from('pricing_tiers').delete().eq('id', tierId);
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback('Removed volume pricing tier.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleSaveShippingRate = async (r: ShippingRateAdminRow, toggleActive?: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    const feeKobo =
      rateFeeEdit[r.id] !== undefined ? nairaInputToKobo(rateFeeEdit[r.id]) : r.flat_fee_kobo;
    const insBps =
      rateInsEdit[r.id] !== undefined
        ? Math.max(0, Math.min(1000, Math.round((parseFloat(rateInsEdit[r.id] || '0') || 0) * 100)))
        : r.insurance_bps;
    const transit = (rateLabelEdit[r.id] ?? r.estimated_transit_label).trim() || r.estimated_transit_label;
    const nextActive = toggleActive ? !r.is_active : r.is_active;

    const { error } = await supabase
      .from('shipping_rates')
      .update({
        flat_fee_kobo: feeKobo,
        insurance_bps: insBps,
        estimated_transit_label: transit,
        is_active: nextActive,
        updated_at: new Date().toISOString(),
      })
      .eq('id', r.id);

    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(`Updated shipping zone ${r.zone_code} (${formatNairaFromKobo(feeKobo)}).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setSavingProduct(true);
    const slug = `${brand}-${title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const { error } = await supabase.from('products').insert({
      slug,
      title: title.trim(),
      brand: brand.trim(),
      category,
      tracking_mode: trackingMode,
      summary: summary.trim(),
      walkaround_video_url: videoUrl.trim() || null,
      is_published: publishNow,
    });
    setSavingProduct(false);
    if (error) {
      setFeedback(error.message);
    } else {
      setTitle('');
      setSummary('');
      setVideoUrl('');
      setFeedback('Product saved to wholesale catalog.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !selectedProductId) {
      setFeedback('Select a parent product first.');
      return;
    }
    setFeedback(null);
    setSavingVariant(true);

    const unitPriceKobo = nairaInputToKobo(unitPriceNaira);
    const floorKobo = nairaInputToKobo(floorPriceNaira);
    const baseUsdCents = pricingMode === 'fx_usd' ? Math.round(parseFloat(baseUsd || '0') * 100) : null;

    const { data: inserted, error: varErr } = await supabase
      .from('product_variants')
      .insert({
        product_id: selectedProductId,
        sku: sku.trim().toUpperCase(),
        storage_label: storageLabel.trim(),
        color_label: colorLabel.trim(),
        sim_spec: simSpec,
        network_lock: networkLock,
        grade,
        unit_price_kobo: unitPriceKobo,
        is_warranty_eligible: grade !== 'Grade D (As-Is / Parts-Only)',
      })
      .select('id')
      .single();

    if (varErr || !inserted) {
      setSavingVariant(false);
      setFeedback(varErr?.message ?? 'Unable to create variant.');
      return;
    }

    const { error: ipErr } = await supabase.from('product_variant_internal_pricing').insert({
      variant_id: inserted.id,
      pricing_mode: pricingMode,
      base_usd_cents: baseUsdCents,
      min_floor_kobo: floorKobo,
    });

    setSavingVariant(false);
    if (ipErr) {
      setFeedback(`Variant created, but internal floor save failed: ${ipErr.message}`);
    } else {
      setSku('');
      setFeedback('SKU variant and floor price added.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleUploadMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaProductId || !mediaFile) {
      setFeedback('Select a product and an image file to upload.');
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setUploadingMedia(true);
    setFeedback(null);
    try {
      const asset = await uploadSignedCloudinaryAsset({
        purpose: 'product_media',
        recordId: mediaProductId,
        file: mediaFile,
      });
      const { error } = await supabase.from('product_media').insert({
        product_id: mediaProductId,
        media_role: mediaRole,
        cloudinary_public_id: asset.publicId,
        cloudinary_url: asset.secureUrl,
      });
      if (error) throw new Error(error.message);
      setMediaFile(null);
      setFeedback('Product photo uploaded successfully.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSaveProductVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoProductId) {
      setFeedback('Select a product first.');
      return;
    }
    if (!videoFile && !editVideoUrl.trim()) {
      setFeedback('Upload a video file (MP4/MOV/WebM up to 50 MB) or paste a video link.');
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setSavingVideo(true);
    setFeedback(null);
    try {
      let finalUrl = editVideoUrl.trim();
      if (videoFile) {
        const asset = await uploadSignedCloudinaryAsset({
          purpose: 'product_media',
          recordId: videoProductId,
          file: videoFile,
        });
        finalUrl = asset.secureUrl;
      }
      const { error } = await supabase
        .from('products')
        .update({ walkaround_video_url: finalUrl, updated_at: new Date().toISOString() })
        .eq('id', videoProductId);
      if (error) throw new Error(error.message);
      setVideoFile(null);
      setEditVideoUrl('');
      setFeedback('Product walkaround video saved and live on the storefront.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save product video.');
    } finally {
      setSavingVideo(false);
    }
  };

  const handleCommitFx = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !dryRun) return;
    if (dryRun.requiresOwnerStepUpConfirmation && !ownerConfirmShift) {
      setFeedback('Confirm the large FX shift checkbox (over 15%) before committing.');
      return;
    }
    setCommittingFx(true);
    setFeedback(null);
    const { data: res, error } = await supabase.rpc('commit_master_fx_rate', {
      p_new_ngn_per_usd_kobo: nairaInputToKobo(newFxNaira),
      p_owner_large_shift_confirmed: ownerConfirmShift,
      p_reason: fxReason.trim() || 'Master FX update',
    });
    setCommittingFx(false);
    if (error) {
      setFeedback(error.message);
    } else {
      setFeedback(
        `Master FX updated (${res.pct_shift}% shift). Repriced ${res.variants_repriced} FX-linked SKUs with floor protection.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleCopyWhatsAppBroadcast = () => {
    if (!data) return;
    const text = buildAdminWhatsAppBroadcast({
      dateLabel: new Date().toLocaleDateString('en-NG'),
      baseUrl: window.location.origin,
      rows: data.variants.map((v) => ({
        title: v.products?.title || v.sku,
        slug: v.products?.slug || '',
        storage: v.storage_label,
        simSpec: v.sim_spec,
        grade: v.grade,
        unitPriceKobo: v.unit_price_kobo,
        availableQty: v.available_qty,
      })),
    });
    void navigator.clipboard.writeText(text);
    setBroadcastCopied(true);
    window.setTimeout(() => setBroadcastCopied(false), 2500);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Catalog, Pricing & FX"
        subtitle="Manage products, SKU variants, photos, volume discounts, shipping fees, and USD/NGN pricing."
        actions={
          <Button variant="secondary" size="sm" onClick={handleCopyWhatsAppBroadcast}>
            <Copy className="h-4 w-4" />
            <span>{broadcastCopied ? 'Price List Copied' : 'Copy WhatsApp Price List'}</span>
          </Button>
        }
      />

      {feedback && <FeedbackBanner tone="success">{feedback}</FeedbackBanner>}

      <TabBar
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={[
          { id: 'inventory', label: 'Products & SKUs', badge: data?.products.length ?? 0 },
          ...(hasPermission('catalog:product:write')
            ? [
                { id: 'create', label: 'Add Product & SKU' },
                { id: 'media', label: 'Photos & Videos' },
              ]
            : []),
          ...(hasPermission('catalog:fx:read') || hasPermission('catalog:pricing:write')
            ? [{ id: 'fx', label: 'FX & Volume Pricing' }]
            : []),
          ...(hasPermission('catalog:pricing:write')
            ? [{ id: 'shipping', label: 'Shipping Rates' }]
            : []),
        ]}
      />

      {/* Create Product & Variant Grid */}
      {activeTab === 'create' && hasPermission('catalog:product:write') && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form onSubmit={handleCreateProduct} className="space-y-3 rounded-brand border border-line bg-surface p-5">
            <h2 className="text-base font-bold text-ink">1. Create Wholesale Product</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Model Title (e.g., iPhone 15 Pro Max)"
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Brand (Apple, Samsung, Dell)"
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              >
                <option value="smartphones">Smartphones</option>
                <option value="laptops">Laptops</option>
                <option value="tablets">Tablets</option>
                <option value="accessories">Accessories</option>
              </select>
              <select
                value={trackingMode}
                onChange={(e) => setTrackingMode(e.target.value as TrackingMode)}
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              >
                <option value="imei_serialized">IMEI Serialized (Phones)</option>
                <option value="serial_only">Serial Only (Laptops/Tablets)</option>
                <option value="quantity_only">Quantity Ledger (Accessories)</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Wholesale spec summary and QA diagnostic notes..."
              className="w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
            />
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="Optional YouTube walkaround video link"
              className={INPUT_CLASS}
            />
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-ink-muted">
                <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
                <span>Publish immediately to storefront</span>
              </label>
              <Button type="submit" size="sm" loading={savingProduct}>
                <Plus className="h-3.5 w-3.5" />
                <span>Create Product</span>
              </Button>
            </div>
          </form>

          <form onSubmit={handleCreateVariant} className="space-y-3 rounded-brand border border-line bg-surface p-5">
            <h2 className="text-base font-bold text-ink">2. Add SKU Variant &amp; Floor Price</h2>
            <select
              required
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
            >
              <option value="">Select Parent Product ({data?.products.length ?? 0})</option>
              {(data?.products ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.brand} {p.title}
                </option>
              ))}
            </select>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Unique SKU"
                className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={storageLabel}
                onChange={(e) => setStorageLabel(e.target.value)}
                placeholder="Storage (256GB)"
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={colorLabel}
                onChange={(e) => setColorLabel(e.target.value)}
                placeholder="Color"
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={simSpec}
                onChange={(e) => setSimSpec(e.target.value as SimSpec)}
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              >
                <option value="UK / EU Spec (Physical SIM + eSIM)">UK / EU Spec (Physical SIM + eSIM)</option>
                <option value="US Spec (eSIM Only)">US Spec (eSIM Only)</option>
                <option value="HK / China Spec (Dual Physical SIM)">HK / China Spec (Dual Physical SIM)</option>
                <option value="Global Physical SIM">Global Physical SIM</option>
                <option value="N/A">N/A (Laptop / Accessory)</option>
              </select>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value as DeviceGrade)}
                className="rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              >
                <option value="Brand New Sealed">Brand New Sealed</option>
                <option value="Grade A+ (Pristine)">Grade A+ (Pristine)</option>
                <option value="Grade A (Standard Wholesale)">Grade A (Standard Wholesale)</option>
                <option value="Grade B (Value Tier)">Grade B (Value Tier)</option>
                <option value="Grade D (As-Is / Parts-Only)">Grade D (As-Is / Parts-Only)</option>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <select
                value={pricingMode}
                onChange={(e) => setPricingMode(e.target.value as 'fixed_ngn' | 'fx_usd')}
                className="rounded-brand border border-line-strong bg-surface-soft px-2 py-2 text-xs"
              >
                <option value="fx_usd">FX USD Linked</option>
                <option value="fixed_ngn">Fixed NGN</option>
              </select>
              <input
                type="text"
                value={baseUsd}
                disabled={pricingMode !== 'fx_usd'}
                onChange={(e) => setBaseUsd(e.target.value)}
                placeholder="Base USD"
                className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2 text-xs disabled:opacity-40"
              />
              <input
                type="text"
                required
                value={unitPriceNaira}
                onChange={(e) => setUnitPriceNaira(e.target.value)}
                placeholder="Sell Price NGN"
                className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={floorPriceNaira}
                onChange={(e) => setFloorPriceNaira(e.target.value)}
                placeholder="Floor NGN (Hidden)"
                className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2 text-xs"
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              <select
                value={networkLock}
                onChange={(e) => setNetworkLock(e.target.value as NetworkLock)}
                className="rounded-brand border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs"
              >
                <option value="Factory Unlocked (FU)">Factory Unlocked (FU)</option>
                <option value="Carrier Locked (Clearance)">Carrier Locked (Clearance)</option>
                <option value="Wi-Fi Only">Wi-Fi Only</option>
                <option value="N/A">N/A</option>
              </select>
              <Button type="submit" size="sm" loading={savingVariant}>
                Add Variant
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Product Photo & Video Uploader */}
      {activeTab === 'media' && hasPermission('catalog:product:write') && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Upload Product Photos" description="Images are automatically compressed to WebP for fast storefront loading.">
            <form onSubmit={handleUploadMedia} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Product</label>
                  <select
                    required
                    value={mediaProductId}
                    onChange={(e) => setMediaProductId(e.target.value)}
                    className={SELECT_CLASS}
                  >
                    <option value="">Select Product</option>
                    {(data?.products ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.brand} {p.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Photo Type</label>
                  <select
                    value={mediaRole}
                    onChange={(e) => setMediaRole(e.target.value as 'studio_cover' | 'hub_tray_photo' | 'diagnostic_screenshot')}
                    className={SELECT_CLASS}
                  >
                    <option value="studio_cover">Main Cover Photo</option>
                    <option value="hub_tray_photo">Hub Tray Photo</option>
                    <option value="diagnostic_screenshot">QA Diagnostic Screenshot</option>
                  </select>
                </div>
              </div>
              <FileUploadField
                id="catalog-media-upload"
                label="Product Image"
                hint="JPG, PNG, or WebP"
                accept="image/jpeg,image/png,image/webp"
                file={mediaFile}
                onChange={setMediaFile}
                compact
              />
              <div className="flex justify-end">
                <Button type="submit" loading={uploadingMedia}>
                  <Upload className="h-4 w-4" />
                  <span>Upload Photo</span>
                </Button>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title="Product Walkaround Video"
            description="Upload a direct MP4/MOV/WebM clip (up to 50 MB) or paste an unlisted YouTube link."
          >
            <form onSubmit={handleSaveProductVideo} className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>Product</label>
                <select
                  required
                  value={videoProductId}
                  onChange={(e) => setVideoProductId(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Select Product</option>
                  {(data?.products ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.brand} {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <FileUploadField
                id="catalog-video-upload"
                label="Upload Video File (Optional)"
                hint="MP4, MOV, or WebM up to 50 MB"
                accept="video/mp4,video/quicktime,video/webm"
                file={videoFile}
                onChange={setVideoFile}
                compact
              />
              <div>
                <label className={LABEL_CLASS}>Or Paste Video URL (YouTube / Direct MP4)</label>
                <input
                  type="url"
                  value={editVideoUrl}
                  onChange={(e) => setEditVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end">
                <Button type="submit" loading={savingVideo}>
                  <Upload className="h-4 w-4" />
                  <span>Save Product Video</span>
                </Button>
              </div>
            </form>
          </SectionCard>
        </div>
      )}

      {/* Guarded Master FX Rate Commit Engine */}
      {activeTab === 'fx' && hasPermission('catalog:fx:read') && (
        <section className="rounded-brand border border-line bg-surface p-5">
          <div className="flex items-center gap-2 text-base font-bold text-ink">
            <TrendingUp className="h-4 w-4 text-accent" />
            <span>Master USD-to-NGN FX Engine (Dry-Run &amp; Floor-Protected Commit)</span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-4 sm:items-end">
            <div>
              <div className="text-xs text-ink-muted">Current Master Rate</div>
              <div className="font-mono-tabular text-lg font-bold text-ink">
                {formatNairaFromKobo(data?.fxKobo ?? 160000)} / USD
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted">Proposed NGN / USD</label>
              <input
                type="text"
                value={newFxNaira}
                onChange={(e) => {
                  setNewFxNaira(e.target.value);
                  setOwnerConfirmShift(false);
                }}
                className="font-mono-tabular mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink-muted">Audit Reason</label>
              <input
                type="text"
                value={fxReason}
                onChange={(e) => setFxReason(e.target.value)}
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
              />
            </div>
            {hasPermission('catalog:fx:write') && (
              <Button size="sm" loading={committingFx} onClick={() => void handleCommitFx()}>
                Commit FX Repricing
              </Button>
            )}
          </div>

          {dryRun && (
            <div className="mt-4 space-y-2 border-t border-line pt-4 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-ink">
                  Simulated Shift: <span className="font-mono-tabular">{dryRun.percentChange}%</span> ({dryRun.rows.length} FX-linked SKUs)
                </span>
                {dryRun.requiresOwnerStepUpConfirmation && (
                  <label className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                    <input
                      type="checkbox"
                      checked={ownerConfirmShift}
                      onChange={(e) => setOwnerConfirmShift(e.target.checked)}
                    />
                    <span>Confirm large FX rate change exceeding 15%</span>
                  </label>
                )}
              </div>
              {dryRun.rows.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded border border-line">
                  <table className="w-full text-left font-mono-tabular text-xs">
                    <thead className="bg-surface-soft text-ink-muted">
                      <tr>
                        <th className="px-3 py-1.5">SKU</th>
                        <th className="px-3 py-1.5 text-right">Current</th>
                        <th className="px-3 py-1.5 text-right">Proposed</th>
                        <th className="px-3 py-1.5 text-right">Guard</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {dryRun.rows.map((r) => (
                        <tr key={r.variantId}>
                          <td className="px-3 py-1.5">{r.sku}</td>
                          <td className="px-3 py-1.5 text-right">{formatNairaFromKobo(r.oldPriceKobo)}</td>
                          <td className="px-3 py-1.5 text-right font-bold">{formatNairaFromKobo(r.proposedPriceKobo)}</td>
                          <td className="px-3 py-1.5 text-right">
                            {r.clampedToFloor ? <StatusBadge tone="warning">Clamped to Floor</StatusBadge> : 'OK'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 4. LIVE CATALOG & SKU VARIANT MANAGER (PUBLISH, PRICE, ACCESSORY QTY) */}
      {activeTab === 'inventory' && hasPermission('catalog:product:write') && (
        <section className="rounded-brand border border-line bg-surface p-5 space-y-5">
          <div>
            <h2 className="text-base font-bold text-ink">
              Live Products ({data?.products.length ?? 0}) &amp; SKU Variants ({data?.variants.length ?? 0})
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Publish or hide catalog products, adjust NGN unit prices, and update quantity-only accessory stock counts. Serialized IMEI stock is driven automatically by GRN scans.
            </p>
          </div>

          {(data?.products ?? []).length > 0 && (
            <div className="divide-y divide-line rounded-brand border border-line bg-surface-soft text-xs">
              {(data?.products ?? []).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                  <div>
                    <span className="font-bold text-ink">
                      {p.brand} {p.title}
                    </span>
                    <span className="ml-2 text-ink-muted">
                      {p.category} · {formatTrackingMode(p.tracking_mode)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={p.is_published ? 'success' : 'neutral'}>
                      {p.is_published ? 'Published' : 'Hidden Draft'}
                    </StatusBadge>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleToggleProductPublish(p.id, p.is_published)}
                    >
                      {p.is_published ? 'Unpublish' : 'Publish'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(data?.variants ?? []).length > 0 && (
            <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-brand border border-line text-xs">
              {(data?.variants ?? []).map((v) => {
                const isQtyOnly = v.products?.tracking_mode === 'quantity_only';
                return (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                    <div>
                      <div className="font-mono-tabular font-bold text-ink">{v.sku}</div>
                      <div className="text-ink-muted">
                        {v.products?.title || ''} · {v.storage_label} · {v.color_label} · {v.grade} · Stock: {v.available_qty}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={variantPriceEdit[v.id] ?? String(Math.round(v.unit_price_kobo / 100))}
                        onChange={(e) =>
                          setVariantPriceEdit((prev) => ({ ...prev, [v.id]: e.target.value }))
                        }
                        aria-label={`Price NGN for ${v.sku}`}
                        className="font-mono-tabular w-28 rounded border border-line-strong bg-surface-soft px-2 py-1 text-right text-xs"
                      />
                      {isQtyOnly && (
                        <input
                          type="number"
                          min={0}
                          value={variantQtyEdit[v.id] ?? String(v.available_qty)}
                          onChange={(e) =>
                            setVariantQtyEdit((prev) => ({ ...prev, [v.id]: e.target.value }))
                          }
                          aria-label={`Qty for ${v.sku}`}
                          className="font-mono-tabular w-20 rounded border border-line-strong bg-surface-soft px-2 py-1 text-right text-xs"
                        />
                      )}
                      <Button size="sm" variant="secondary" onClick={() => void handleSaveVariantInline(v)}>
                        <Save className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void handleToggleVariantActive(v)}>
                        {v.is_active ? 'Hide' : 'Enable'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 5. STEP-LADDER VOLUME PRICING TIERS */}
      {activeTab === 'fx' && hasPermission('catalog:pricing:write') && (
        <div className="grid gap-6">
          <section className="rounded-xl border border-line bg-surface p-6 shadow-card">
            <div className="flex items-center gap-2 text-base font-bold text-ink">
              <Layers className="h-4 w-4 text-accent" />
              <span>Step-Ladder Volume Pricing Tiers ({data?.tiers.length ?? 0})</span>
            </div>
            <form onSubmit={handleAddPricingTier} className="mt-3 space-y-2.5 text-xs">
              <select
                required
                value={tierProductId}
                onChange={(e) => setTierProductId(e.target.value)}
                className="w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2"
              >
                <option value="">Select Product</option>
                {(data?.products ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} {p.title}
                  </option>
                ))}
              </select>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  value={tierGrade}
                  onChange={(e) => setTierGrade(e.target.value as DeviceGrade)}
                  className="rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2"
                >
                  <option value="Brand New Sealed">Brand New Sealed</option>
                  <option value="Grade A+ (Pristine)">Grade A+ (Pristine)</option>
                  <option value="Grade A (Standard Wholesale)">Grade A (Standard Wholesale)</option>
                  <option value="Grade B (Value Tier)">Grade B (Value Tier)</option>
                  <option value="Grade D (As-Is / Parts-Only)">Grade D (As-Is / Parts-Only)</option>
                </select>
                <select
                  value={tierSimSpec}
                  onChange={(e) => setTierSimSpec(e.target.value as SimSpec)}
                  className="rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2"
                >
                  <option value="UK / EU Spec (Physical SIM + eSIM)">UK / EU Spec (Physical SIM + eSIM)</option>
                  <option value="US Spec (eSIM Only)">US Spec (eSIM Only)</option>
                  <option value="HK / China Spec (Dual Physical SIM)">HK / China Spec (Dual Physical SIM)</option>
                  <option value="Global Physical SIM">Global Physical SIM</option>
                  <option value="N/A">N/A</option>
                </select>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  required
                  value={tierName}
                  onChange={(e) => setTierName(e.target.value)}
                  placeholder="Tier Label"
                  className="rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2"
                />
                <input
                  type="number"
                  min={2}
                  required
                  value={tierMinQty}
                  onChange={(e) => setTierMinQty(e.target.value)}
                  placeholder="Min Qty"
                  className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2"
                />
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={50}
                  required
                  value={tierDiscountPct}
                  onChange={(e) => setTierDiscountPct(e.target.value)}
                  placeholder="Discount %"
                  className="font-mono-tabular rounded-brand border border-line-strong bg-surface-soft px-2.5 py-2"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">
                Add Volume Tier
              </Button>
            </form>

            {(data?.tiers ?? []).length > 0 && (
              <div className="mt-3 max-h-48 divide-y divide-line overflow-y-auto text-xs">
                {(data?.tiers ?? []).map((t) => {
                  const prodTitle = Array.isArray(t.products) ? t.products[0]?.title : t.products?.title;
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <div className="font-semibold text-ink">
                          {prodTitle || 'Product'} · {t.tier_name} ({t.min_qty}+ units, {(t.discount_bps / 100).toFixed(1)}% off)
                        </div>
                        <div className="text-ink-muted">
                          {t.grade} · {t.sim_spec}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTier(t.id)}
                        className="text-ink-muted hover:text-red-600"
                        aria-label="Delete tier"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 6. SHIPPING RATES */}
      {activeTab === 'shipping' && hasPermission('catalog:pricing:write') && (
          <section className="rounded-xl border border-line bg-surface p-6 shadow-card">
            <div className="flex items-center gap-2 text-base font-bold text-ink">
              <Truck className="h-4 w-4 text-accent" />
              <span>Delivery Modes &amp; Shipping Rates ({data?.shippingRates.length ?? 0})</span>
            </div>
            <div className="mt-3 space-y-2.5 text-xs">
              {(data?.shippingRates ?? []).map((r) => (
                <div key={r.id} className="space-y-2 rounded-brand border border-line bg-surface-soft p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono-tabular font-bold text-ink">{r.zone_code}</span>
                      <span className="ml-2 text-ink-muted">{r.zone_name}</span>
                    </div>
                    <StatusBadge tone={r.is_active ? 'success' : 'neutral'}>
                      {r.is_active ? 'Active' : 'Disabled'}
                    </StatusBadge>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={rateFeeEdit[r.id] ?? String(Math.round(r.flat_fee_kobo / 100))}
                      onChange={(e) => setRateFeeEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Fee NGN"
                      className="font-mono-tabular rounded border border-line-strong bg-surface px-2 py-1"
                    />
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={10}
                      value={rateInsEdit[r.id] ?? String((r.insurance_bps / 100).toFixed(1))}
                      onChange={(e) => setRateInsEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Ins %"
                      className="font-mono-tabular rounded border border-line-strong bg-surface px-2 py-1"
                    />
                    <input
                      type="text"
                      value={rateLabelEdit[r.id] ?? r.estimated_transit_label}
                      onChange={(e) => setRateLabelEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Transit ETA"
                      className="rounded border border-line-strong bg-surface px-2 py-1"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => void handleSaveShippingRate(r, true)}>
                      {r.is_active ? 'Disable' : 'Enable'}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => void handleSaveShippingRate(r)}>
                      Save Rate
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
      )}
    </div>
  );
};
