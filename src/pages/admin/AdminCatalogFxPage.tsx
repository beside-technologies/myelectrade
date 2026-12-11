import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Film,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type {
  DeviceGrade,
  NetworkLock,
  ProductCategory,
  ProductMediaRow,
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
import {
  CATEGORY_SPEC_PRESETS,
  createPresetSpecRows,
  DEFAULT_TRACKING_BY_CATEGORY,
  parseProductSummary,
  serializeProductSummary,
  suggestSkuCode,
  type ProductSpecEntry,
} from '../../lib/productSpecs.ts';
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
  TEXTAREA_CLASS,
} from '../../components/ui/FormControls.tsx';
import { formatTrackingMode } from '../../lib/formatLabels.ts';

interface AdminProductJoined extends ProductRow {
  product_media?: ProductMediaRow[] | null;
}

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

type MediaRole = 'studio_cover' | 'hub_tray_photo' | 'diagnostic_screenshot';
type PackagingType =
  | 'Device Only (Bare Handset)'
  | 'Follow-Come Box'
  | 'Generic Box + Cable'
  | 'Factory Sealed Retail Box';

interface QueuedPhoto {
  id: string;
  file: File;
  role: MediaRole;
  previewUrl: string;
}

const PACKAGING_OPTIONS: PackagingType[] = [
  'Device Only (Bare Handset)',
  'Follow-Come Box',
  'Generic Box + Cable',
  'Factory Sealed Retail Box',
];

const MEDIA_ROLE_LABELS: Record<MediaRole, string> = {
  studio_cover: 'Main Cover Photo',
  hub_tray_photo: 'Hub Tray / Angle Photo',
  diagnostic_screenshot: 'QA Diagnostic Screenshot',
};

export const AdminCatalogFxPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canWriteProduct = hasPermission('catalog:product:write');
  const canReadFx = hasPermission('catalog:fx:read');
  const canWriteFx = hasPermission('catalog:fx:write');
  const canWritePricing = hasPermission('catalog:pricing:write');

  // Navigation & Search
  const [activeTab, setActiveTab] = useState<'inventory' | 'studio' | 'fx' | 'shipping'>('inventory');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<ProductCategory | 'all'>('all');

  // Unified Product Studio State (handles both New Product and Edit Product)
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('smartphones');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('imei_serialized');
  const [diagnosticStandard, setDiagnosticStandard] = useState('40-Point Hardware QA Check');
  const [overview, setOverview] = useState('');
  const [specs, setSpecs] = useState<ProductSpecEntry[]>(() => createPresetSpecRows('smartphones'));
  const [publishNow, setPublishNow] = useState(true);

  // Unified Photos & Video State (inside the same studio!)
  const [photoRoleForNext, setPhotoRoleForNext] = useState<MediaRole>('studio_cover');
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [saveStage, setSaveStage] = useState<string | null>(null);
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);

  // First / Additional SKU Variant Form State (directly bound to active product)
  const [includeFirstSkuOnCreate, setIncludeFirstSkuOnCreate] = useState(true);
  const [sku, setSku] = useState('');
  const [storageLabel, setStorageLabel] = useState('256GB');
  const [colorLabel, setColorLabel] = useState('Natural Titanium');
  const [simSpec, setSimSpec] = useState<SimSpec>('UK / EU Spec (Physical SIM + eSIM)');
  const [networkLock, setNetworkLock] = useState<NetworkLock>('Factory Unlocked (FU)');
  const [grade, setGrade] = useState<DeviceGrade>('Grade A (Standard Wholesale)');
  const [packagingType, setPackagingType] = useState<PackagingType>('Device Only (Bare Handset)');
  const [pricingMode, setPricingMode] = useState<'fixed_ngn' | 'fx_usd'>('fx_usd');
  const [baseUsd, setBaseUsd] = useState('');
  const [unitPriceNaira, setUnitPriceNaira] = useState('');
  const [floorPriceNaira, setFloorPriceNaira] = useState('');
  const [openingQty, setOpeningQty] = useState('0');
  const [savingVariant, setSavingVariant] = useState(false);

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
  const [tierDiscountPct, setTierDiscountPct] = useState('4.5');

  // Inline Variant & Shipping Rate Edit Maps
  const [variantPriceEdit, setVariantPriceEdit] = useState<Record<string, string>>({});
  const [variantQtyEdit, setVariantQtyEdit] = useState<Record<string, string>>({});
  const [rateFeeEdit, setRateFeeEdit] = useState<Record<string, string>>({});
  const [rateInsEdit, setRateInsEdit] = useState<Record<string, string>>({});
  const [rateLabelEdit, setRateLabelEdit] = useState<Record<string, string>>({});

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [broadcastCopied, setBroadcastCopied] = useState(false);

  useEffect(() => {
    return () => {
      queuedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, [queuedPhotos]);

  const { data } = useQuery({
    queryKey: ['admin-catalog-fx'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return {
          fxKobo: 160000,
          products: [] as AdminProductJoined[],
          variants: [] as AdminVariantJoined[],
          tiers: [] as PricingTierRow[],
          shippingRates: [] as ShippingRateAdminRow[],
        };
      }

      const [fxRes, prodRes, varRes, tierRes, shipRes] = await Promise.all([
        supabase.from('fx_settings').select('ngn_per_usd_kobo').eq('id', 1).maybeSingle(),
        supabase
          .from('products')
          .select(
            'id, slug, title, brand, category, tracking_mode, summary, diagnostic_standard, walkaround_video_url, is_published, created_at, product_media(id, product_id, variant_id, media_role, cloudinary_public_id, cloudinary_url, sort_order)'
          )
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
        products: (prodRes.data ?? []) as unknown as AdminProductJoined[],
        variants: (varRes.data ?? []) as unknown as AdminVariantJoined[],
        tiers: (tierRes.data ?? []) as unknown as PricingTierRow[],
        shippingRates: (shipRes.data ?? []) as ShippingRateAdminRow[],
      };
    },
  });

  const activeEditingProduct = useMemo(
    () => (data?.products ?? []).find((p) => p.id === editingProductId) ?? null,
    [data?.products, editingProductId]
  );

  const activeProductVariants = useMemo(
    () => (editingProductId ? (data?.variants ?? []).filter((v) => v.product_id === editingProductId) : []),
    [data?.variants, editingProductId]
  );

  const filteredProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return (data?.products ?? []).filter((p) => {
      if (catalogCategoryFilter !== 'all' && p.category !== catalogCategoryFilter) return false;
      if (!q) return true;
      return `${p.brand} ${p.title} ${p.summary}`.toLowerCase().includes(q);
    });
  }, [data?.products, catalogSearch, catalogCategoryFilter]);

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

  const clearQueuedPhotos = () => {
    queuedPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setQueuedPhotos([]);
  };

  const resetStudioForNewProduct = (initialCat: ProductCategory = 'smartphones') => {
    clearQueuedPhotos();
    setEditingProductId(null);
    setTitle('');
    setBrand('');
    setCategory(initialCat);
    setTrackingMode(DEFAULT_TRACKING_BY_CATEGORY[initialCat]);
    setDiagnosticStandard('40-Point Hardware QA Check');
    setOverview('');
    setSpecs(createPresetSpecRows(initialCat));
    setPublishNow(true);
    setVideoFile(null);
    setVideoUrl('');
    setPhotoRoleForNext('studio_cover');
    setIncludeFirstSkuOnCreate(true);
    setSku('');
    setStorageLabel(initialCat === 'laptops' ? '16GB / 512GB SSD' : initialCat === 'accessories' ? 'Standard' : '256GB');
    setColorLabel('');
    setSimSpec(initialCat === 'smartphones' || initialCat === 'tablets' ? 'UK / EU Spec (Physical SIM + eSIM)' : 'N/A');
    setNetworkLock(initialCat === 'smartphones' ? 'Factory Unlocked (FU)' : initialCat === 'tablets' ? 'Wi-Fi Only' : 'N/A');
    setGrade('Grade A (Standard Wholesale)');
    setPackagingType('Device Only (Bare Handset)');
    setPricingMode('fx_usd');
    setBaseUsd('');
    setUnitPriceNaira('');
    setFloorPriceNaira('');
    setOpeningQty('0');
    setFeedback(null);
    setErrorBanner(null);
    setActiveTab('studio');
  };

  const loadProductIntoStudio = (product: AdminProductJoined) => {
    clearQueuedPhotos();
    const parsed = parseProductSummary(product.summary);
    setEditingProductId(product.id);
    setTitle(product.title);
    setBrand(product.brand);
    setCategory(product.category);
    setTrackingMode(product.tracking_mode);
    setDiagnosticStandard(product.diagnostic_standard || '40-Point Hardware QA Check');
    setOverview(parsed.overview);
    setSpecs(parsed.specs.length > 0 ? parsed.specs : createPresetSpecRows(product.category));
    setPublishNow(product.is_published);
    setVideoFile(null);
    setVideoUrl(product.walkaround_video_url ?? '');
    setPhotoRoleForNext(
      (product.product_media ?? []).some((m) => m.media_role === 'studio_cover')
        ? 'hub_tray_photo'
        : 'studio_cover'
    );
    setSku('');
    setStorageLabel(
      product.category === 'laptops'
        ? '16GB / 512GB SSD'
        : product.category === 'accessories'
          ? 'Standard'
          : '256GB'
    );
    setColorLabel('');
    setSimSpec(
      product.category === 'smartphones' || product.category === 'tablets'
        ? 'UK / EU Spec (Physical SIM + eSIM)'
        : 'N/A'
    );
    setNetworkLock(
      product.category === 'smartphones'
        ? 'Factory Unlocked (FU)'
        : product.category === 'tablets'
          ? 'Wi-Fi Only'
          : 'N/A'
    );
    setOpeningQty('0');
    setFeedback(null);
    setErrorBanner(null);
    setActiveTab('studio');
  };

  const handleCategoryChange = (nextCategory: ProductCategory) => {
    setCategory(nextCategory);
    if (!editingProductId) {
      setTrackingMode(DEFAULT_TRACKING_BY_CATEGORY[nextCategory]);
      const hasAnyTypedSpec = specs.some((s) => s.value.trim().length > 0);
      if (!hasAnyTypedSpec) {
        setSpecs(createPresetSpecRows(nextCategory));
      }
      if (nextCategory === 'laptops') {
        setStorageLabel('16GB / 512GB SSD');
        setSimSpec('N/A');
        setNetworkLock('N/A');
      } else if (nextCategory === 'accessories') {
        setStorageLabel('Standard');
        setSimSpec('N/A');
        setNetworkLock('N/A');
      } else if (nextCategory === 'tablets') {
        setStorageLabel('256GB');
        setSimSpec('N/A');
        setNetworkLock('Wi-Fi Only');
      } else {
        setStorageLabel('256GB');
        setSimSpec('UK / EU Spec (Physical SIM + eSIM)');
        setNetworkLock('Factory Unlocked (FU)');
      }
    }
  };

  const handleQueuePhotoFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: QueuedPhoto[] = [];
    Array.from(fileList).forEach((file, idx) => {
      const assignedRole: MediaRole =
        idx === 0 &&
        photoRoleForNext === 'studio_cover' &&
        !queuedPhotos.some((p) => p.role === 'studio_cover') &&
        !(activeEditingProduct?.product_media ?? []).some((m) => m.media_role === 'studio_cover')
          ? 'studio_cover'
          : photoRoleForNext === 'studio_cover' && idx > 0
            ? 'hub_tray_photo'
            : photoRoleForNext;
      added.push({
        id: `${Date.now()}_${idx}_${file.name}`,
        file,
        role: assignedRole,
        previewUrl: URL.createObjectURL(file),
      });
    });
    setQueuedPhotos((prev) => [...prev, ...added]);
    if (added.some((a) => a.role === 'studio_cover')) {
      setPhotoRoleForNext('hub_tray_photo');
    }
  };

  const handleRemoveQueuedPhoto = (id: string) => {
    setQueuedPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleDeleteExistingPhoto = async (mediaId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setDeletingMediaId(mediaId);
    setErrorBanner(null);
    const { error } = await supabase.from('product_media').delete().eq('id', mediaId);
    setDeletingMediaId(null);
    if (error) {
      setErrorBanner(error.message);
    } else {
      setFeedback('Photo removed from product gallery.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const insertSkuForProduct = async (productId: string, productTracking: TrackingMode): Promise<string | null> => {
    const supabase = getSupabaseClient();
    if (!supabase) return 'Supabase client unavailable.';

    const effectiveSku = (
      sku.trim() ||
      suggestSkuCode({
        brand,
        title,
        storage: storageLabel,
        color: colorLabel || 'STD',
        grade,
      })
    ).toUpperCase();

    const unitPriceKobo = nairaInputToKobo(unitPriceNaira);
    if (unitPriceKobo <= 0) {
      return 'Enter a valid selling price in Naira for the SKU variant.';
    }
    const floorKobo = floorPriceNaira.trim() ? nairaInputToKobo(floorPriceNaira) : unitPriceKobo;
    const baseUsdCents =
      pricingMode === 'fx_usd' && baseUsd.trim() ? Math.round(parseFloat(baseUsd) * 100) : null;
    const qtyCount =
      productTracking === 'quantity_only' ? Math.max(0, parseInt(openingQty || '0', 10) || 0) : 0;

    const { data: inserted, error: varErr } = await supabase
      .from('product_variants')
      .insert({
        product_id: productId,
        sku: effectiveSku,
        storage_label: storageLabel.trim() || 'Standard',
        color_label: colorLabel.trim() || 'Standard',
        sim_spec: simSpec,
        network_lock: networkLock,
        grade,
        packaging_type: packagingType,
        unit_price_kobo: unitPriceKobo,
        available_qty: qtyCount,
        is_warranty_eligible: grade !== 'Grade D (As-Is / Parts-Only)',
      })
      .select('id')
      .single();

    if (varErr || !inserted) {
      return varErr?.message ?? 'Unable to create SKU variant.';
    }

    const { error: ipErr } = await supabase.from('product_variant_internal_pricing').insert({
      variant_id: inserted.id,
      pricing_mode: pricingMode,
      base_usd_cents: baseUsdCents,
      min_floor_kobo: floorKobo,
    });

    if (ipErr) {
      return `Variant ${effectiveSku} created, but internal floor save failed: ${ipErr.message}`;
    }

    setSku('');
    setColorLabel('');
    return null;
  };

  const handleSaveUnifiedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setErrorBanner(null);

    if (!brand.trim() || !title.trim()) {
      setErrorBanner('Enter both Brand and Model Title.');
      return;
    }

    if (!editingProductId && includeFirstSkuOnCreate && nairaInputToKobo(unitPriceNaira) <= 0) {
      setErrorBanner(
        'Enter a selling price for your first SKU variant, or uncheck "Create first SKU variant now" to save the product shell first.'
      );
      return;
    }

    setSavingProduct(true);
    try {
      const encodedSummary = serializeProductSummary(overview, specs);
      let targetProductId = editingProductId;

      if (!targetProductId) {
        setSaveStage('Creating product record...');
        const baseSlug = `${brand}-${title}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const existingSlug = (data?.products ?? []).some((p) => p.slug === baseSlug);
        const slug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

        const { data: created, error: createErr } = await supabase
          .from('products')
          .insert({
            slug,
            title: title.trim(),
            brand: brand.trim(),
            category,
            tracking_mode: trackingMode,
            summary: encodedSummary,
            diagnostic_standard: diagnosticStandard.trim() || '40-Point Hardware QA Check',
            walkaround_video_url: videoUrl.trim() || null,
            is_published: publishNow,
          })
          .select('id')
          .single();

        if (createErr || !created) {
          throw new Error(createErr?.message ?? 'Could not create product.');
        }
        targetProductId = created.id;
      } else {
        setSaveStage('Saving product details & specs...');
        const { error: updErr } = await supabase
          .from('products')
          .update({
            title: title.trim(),
            brand: brand.trim(),
            category,
            tracking_mode: trackingMode,
            summary: encodedSummary,
            diagnostic_standard: diagnosticStandard.trim() || '40-Point Hardware QA Check',
            walkaround_video_url: videoUrl.trim() || null,
            is_published: publishNow,
            updated_at: new Date().toISOString(),
          })
          .eq('id', targetProductId);

        if (updErr) throw new Error(updErr.message);
      }

      if (!targetProductId) {
        throw new Error('Unable to resolve product ID.');
      }
      const resolvedProductId: string = targetProductId;

      // Upload queued photos right inside the same save flow
      let uploadedPhotosCount = 0;
      const existingPhotoCount = activeEditingProduct?.product_media?.length ?? 0;
      for (let i = 0; i < queuedPhotos.length; i += 1) {
        const qItem = queuedPhotos[i];
        setSaveStage(`Uploading photo ${i + 1} of ${queuedPhotos.length}...`);
        const asset = await uploadSignedCloudinaryAsset({
          purpose: 'product_media',
          recordId: resolvedProductId,
          file: qItem.file,
        });
        const { error: mediaErr } = await supabase.from('product_media').insert({
          product_id: resolvedProductId,
          media_role: qItem.role,
          cloudinary_public_id: asset.publicId,
          cloudinary_url: asset.secureUrl,
          sort_order: existingPhotoCount + i,
        });
        if (mediaErr) throw new Error(`Photo upload saved to storage, DB link failed: ${mediaErr.message}`);
        uploadedPhotosCount += 1;
      }
      clearQueuedPhotos();

      // Upload optional walkaround video clip (up to 50 MB)
      let videoUploaded = false;
      if (videoFile) {
        setSaveStage('Uploading walkaround video...');
        const vidAsset = await uploadSignedCloudinaryAsset({
          purpose: 'product_media',
          recordId: resolvedProductId,
          file: videoFile,
        });
        const { error: vidErr } = await supabase
          .from('products')
          .update({
            walkaround_video_url: vidAsset.secureUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', resolvedProductId);
        if (vidErr) throw new Error(`Video uploaded, product update failed: ${vidErr.message}`);
        setVideoUrl(vidAsset.secureUrl);
        setVideoFile(null);
        videoUploaded = true;
      }

      // Optionally create the first SKU variant immediately for a new product
      let skuNote = '';
      if (!editingProductId && includeFirstSkuOnCreate) {
        setSaveStage('Saving initial SKU variant...');
        const skuErr = await insertSkuForProduct(resolvedProductId, trackingMode);
        if (skuErr) {
          setErrorBanner(`Product saved, but SKU needs attention: ${skuErr}`);
        } else {
          skuNote = ' + first SKU variant';
        }
      }

      setEditingProductId(resolvedProductId);
      const parts: string[] = [editingProductId ? 'Product & specs updated' : 'Product & specs created'];
      if (uploadedPhotosCount > 0) parts.push(`${uploadedPhotosCount} photo${uploadedPhotosCount === 1 ? '' : 's'} uploaded`);
      if (videoUploaded) parts.push('video uploaded');
      setFeedback(`${parts.join(', ')}${skuNote}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSavingProduct(false);
      setSaveStage(null);
    }
  };

  const handleAddVariantForEditingProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProductId) {
      setErrorBanner('Save the product above first before adding SKU variants.');
      return;
    }
    setFeedback(null);
    setErrorBanner(null);
    setSavingVariant(true);
    const err = await insertSkuForProduct(editingProductId, trackingMode);
    setSavingVariant(false);
    if (err) {
      setErrorBanner(err);
    } else {
      setFeedback('SKU variant and floor price added to this product.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleToggleProductPublish = async (productId: string, currentlyPublished: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setErrorBanner(null);
    const { error } = await supabase
      .from('products')
      .update({ is_published: !currentlyPublished, updated_at: new Date().toISOString() })
      .eq('id', productId);
    if (error) {
      setErrorBanner(error.message);
    } else {
      setFeedback(
        !currentlyPublished
          ? 'Product published live to storefront.'
          : 'Product unpublished (hidden from buyers).'
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleSaveVariantInline = async (v: AdminVariantJoined) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setErrorBanner(null);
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
      setErrorBanner(error.message);
    } else {
      setFeedback(
        `Updated ${v.sku} (${formatNairaFromKobo(nextPriceKobo)}${
          nextQty !== undefined ? `, Qty: ${nextQty}` : ''
        }).`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleToggleVariantActive = async (v: AdminVariantJoined) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setErrorBanner(null);
    const { error } = await supabase
      .from('product_variants')
      .update({ is_active: !v.is_active, updated_at: new Date().toISOString() })
      .eq('id', v.id);
    if (error) {
      setErrorBanner(error.message);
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
    setErrorBanner(null);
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
      setErrorBanner(error.message);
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
      setErrorBanner(error.message);
    } else {
      setFeedback('Removed volume pricing tier.');
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleSaveShippingRate = async (r: ShippingRateAdminRow, toggleActive?: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setFeedback(null);
    setErrorBanner(null);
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
      setErrorBanner(error.message);
    } else {
      setFeedback(`Updated shipping zone ${r.zone_code} (${formatNairaFromKobo(feeKobo)}).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-catalog-fx'] });
    }
  };

  const handleCommitFx = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !dryRun) return;
    if (dryRun.requiresOwnerStepUpConfirmation && !ownerConfirmShift) {
      setErrorBanner('Confirm the large FX shift checkbox (over 15%) before committing.');
      return;
    }
    setCommittingFx(true);
    setFeedback(null);
    setErrorBanner(null);
    const { data: res, error } = await supabase.rpc('commit_master_fx_rate', {
      p_new_ngn_per_usd_kobo: nairaInputToKobo(newFxNaira),
      p_owner_large_shift_confirmed: ownerConfirmShift,
      p_reason: fxReason.trim() || 'Master FX update',
    });
    setCommittingFx(false);
    if (error) {
      setErrorBanner(error.message);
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

  const fxPreviewNaira = useMemo(() => {
    const usd = parseFloat(baseUsd || '0');
    if (!Number.isFinite(usd) || usd <= 0 || !data?.fxKobo) return null;
    return Math.round((usd * data.fxKobo) / 100);
  }, [baseUsd, data?.fxKobo]);

  const activeCategoryPlaceholders = CATEGORY_SPEC_PRESETS[category];

  const renderSkuVariantFields = () => (
    <div className="space-y-4">
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className={LABEL_CLASS}>
            {category === 'laptops'
              ? 'RAM / Storage'
              : category === 'accessories'
                ? 'Option / Capacity'
                : 'Storage'}
          </label>
          <input
            type="text"
            required={!editingProductId ? includeFirstSkuOnCreate : true}
            value={storageLabel}
            onChange={(e) => setStorageLabel(e.target.value)}
            placeholder={category === 'laptops' ? '16GB / 512GB SSD' : '256GB'}
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Color / Finish</label>
          <input
            type="text"
            required={!editingProductId ? includeFirstSkuOnCreate : true}
            value={colorLabel}
            onChange={(e) => setColorLabel(e.target.value)}
            placeholder="e.g., Natural Titanium"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Condition Grade</label>
          <select
            value={grade}
            onChange={(e) => setGrade(e.target.value as DeviceGrade)}
            className={SELECT_CLASS}
          >
            <option value="Brand New Sealed">Brand New Sealed</option>
            <option value="Grade A+ (Pristine)">Grade A+ (Pristine)</option>
            <option value="Grade A (Standard Wholesale)">Grade A (Standard Wholesale)</option>
            <option value="Grade B (Value Tier)">Grade B (Value Tier)</option>
            <option value="Grade D (As-Is / Parts-Only)">Grade D (As-Is / Parts-Only)</option>
          </select>
        </div>
        <div>
          <label className={LABEL_CLASS}>Packaging</label>
          <select
            value={packagingType}
            onChange={(e) => setPackagingType(e.target.value as PackagingType)}
            className={SELECT_CLASS}
          >
            {PACKAGING_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-3">
        <div>
          <label className={LABEL_CLASS}>SIM Spec</label>
          <select
            value={simSpec}
            onChange={(e) => setSimSpec(e.target.value as SimSpec)}
            className={SELECT_CLASS}
          >
            <option value="UK / EU Spec (Physical SIM + eSIM)">UK / EU Spec (Physical SIM + eSIM)</option>
            <option value="US Spec (eSIM Only)">US Spec (eSIM Only)</option>
            <option value="HK / China Spec (Dual Physical SIM)">HK / China Spec (Dual Physical SIM)</option>
            <option value="Global Physical SIM">Global Physical SIM</option>
            <option value="N/A">N/A (Laptop / Accessory)</option>
          </select>
        </div>
        <div>
          <label className={LABEL_CLASS}>Network Lock</label>
          <select
            value={networkLock}
            onChange={(e) => setNetworkLock(e.target.value as NetworkLock)}
            className={SELECT_CLASS}
          >
            <option value="Factory Unlocked (FU)">Factory Unlocked (FU)</option>
            <option value="Carrier Locked (Clearance)">Carrier Locked (Clearance)</option>
            <option value="Wi-Fi Only">Wi-Fi Only</option>
            <option value="N/A">N/A</option>
          </select>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className={LABEL_CLASS}>SKU Code</label>
            <button
              type="button"
              onClick={() =>
                setSku(
                  suggestSkuCode({
                    brand: brand || 'MET',
                    title: title || 'ITEM',
                    storage: storageLabel,
                    color: colorLabel || 'STD',
                    grade,
                  })
                )
              }
              className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
            >
              <Sparkles className="h-3 w-3" />
              <span>Auto-fill</span>
            </button>
          </div>
          <input
            type="text"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="Auto-generated if left blank"
            className={`${INPUT_CLASS} font-mono-tabular`}
          />
        </div>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className={LABEL_CLASS}>Pricing Mode</label>
          <select
            value={pricingMode}
            onChange={(e) => setPricingMode(e.target.value as 'fixed_ngn' | 'fx_usd')}
            className={SELECT_CLASS}
          >
            <option value="fx_usd">FX USD Linked</option>
            <option value="fixed_ngn">Fixed NGN</option>
          </select>
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label className={LABEL_CLASS}>Base USD (Optional)</label>
            {fxPreviewNaira && pricingMode === 'fx_usd' && (
              <button
                type="button"
                onClick={() => setUnitPriceNaira(String(fxPreviewNaira))}
                className="mb-1.5 font-mono-tabular text-[11px] font-semibold text-accent hover:underline"
              >
                Use NGN {fxPreviewNaira.toLocaleString('en-NG')}
              </button>
            )}
          </div>
          <input
            type="text"
            value={baseUsd}
            disabled={pricingMode !== 'fx_usd'}
            onChange={(e) => setBaseUsd(e.target.value)}
            placeholder="e.g., 780"
            className={`${INPUT_CLASS} font-mono-tabular disabled:opacity-40`}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Selling Price (NGN)</label>
          <input
            type="text"
            required={!editingProductId ? includeFirstSkuOnCreate : true}
            value={unitPriceNaira}
            onChange={(e) => setUnitPriceNaira(e.target.value)}
            placeholder="e.g., 1250000"
            className={`${INPUT_CLASS} font-mono-tabular`}
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Min Floor Price (NGN, Hidden)</label>
          <input
            type="text"
            value={floorPriceNaira}
            onChange={(e) => setFloorPriceNaira(e.target.value)}
            placeholder="Defaults to selling price"
            className={`${INPUT_CLASS} font-mono-tabular`}
          />
        </div>
      </div>

      {trackingMode === 'quantity_only' ? (
        <div className="max-w-xs">
          <label className={LABEL_CLASS}>Opening Stock Quantity</label>
          <input
            type="number"
            min={0}
            value={openingQty}
            onChange={(e) => setOpeningQty(e.target.value)}
            className={`${INPUT_CLASS} font-mono-tabular`}
          />
        </div>
      ) : (
        <p className="text-xs text-ink-muted">
          Live stock for IMEI and serial-tracked items starts at 0 and increases automatically as warehouse staff scan devices in Procurement &amp; Stock In.
        </p>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Catalog, Pricing & FX"
        subtitle="Create and edit products, device specifications, photos, videos, SKU variants, volume discounts, and FX pricing in one place."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleCopyWhatsAppBroadcast}>
              <Copy className="h-4 w-4" />
              <span>{broadcastCopied ? 'Price List Copied' : 'Copy WhatsApp Price List'}</span>
            </Button>
            {canWriteProduct && (
              <Button size="sm" onClick={() => resetStudioForNewProduct()}>
                <Plus className="h-4 w-4" />
                <span>Add Product</span>
              </Button>
            )}
          </div>
        }
      />

      {feedback && <FeedbackBanner tone="success">{feedback}</FeedbackBanner>}
      {errorBanner && <FeedbackBanner tone="error">{errorBanner}</FeedbackBanner>}

      <TabBar
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={[
          { id: 'inventory', label: 'Products & SKUs', badge: data?.products.length ?? 0 },
          ...(canWriteProduct
            ? [
                {
                  id: 'studio',
                  label: editingProductId ? 'Edit Product' : 'Add Product',
                },
              ]
            : []),
          ...(canReadFx || canWritePricing
            ? [{ id: 'fx', label: 'FX & Volume Pricing' }]
            : []),
          ...(canWritePricing ? [{ id: 'shipping', label: 'Shipping Rates' }] : []),
        ]}
      />

      {/* TAB 1: PRODUCTS & SKUS OVERVIEW */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          <SectionCard
            title={`Catalog Products (${filteredProducts.length})`}
            description="Click Edit on any product to update its specs, photos, walkaround video, or add new storage/grade SKUs."
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search by brand, model, or spec..."
                  className={`${INPUT_CLASS} pl-9`}
                />
              </div>
              <select
                value={catalogCategoryFilter}
                onChange={(e) => setCatalogCategoryFilter(e.target.value as ProductCategory | 'all')}
                className={`${SELECT_CLASS} sm:w-48`}
              >
                <option value="all">All Categories</option>
                <option value="smartphones">Smartphones</option>
                <option value="laptops">Laptops</option>
                <option value="tablets">Tablets</option>
                <option value="accessories">Accessories</option>
              </select>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-surface-soft p-8 text-center">
                <p className="text-sm font-medium text-ink">No products found yet.</p>
                <p className="mt-1 text-xs text-ink-muted">
                  Create your first product with its specs, photos, video, and sellable SKUs in one screen.
                </p>
                {canWriteProduct && (
                  <Button size="sm" className="mt-4" onClick={() => resetStudioForNewProduct()}>
                    <Plus className="h-4 w-4" />
                    <span>Add First Product</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line">
                {filteredProducts.map((p) => {
                  const cover =
                    p.product_media?.find((m) => m.media_role === 'studio_cover') ??
                    p.product_media?.[0];
                  const photoCount = p.product_media?.length ?? 0;
                  const skuCount = (data?.variants ?? []).filter((v) => v.product_id === p.id).length;
                  const specCount = parseProductSummary(p.summary).specs.length;

                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-line bg-surface-soft">
                          {cover?.cloudinary_url ? (
                            <img
                              src={cover.cloudinary_url}
                              alt={p.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[10px] font-medium text-ink-muted">
                              No photo
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-ink">
                            {p.brand} {p.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted">
                            <span className="capitalize">{p.category}</span>
                            <span>{formatTrackingMode(p.tracking_mode)}</span>
                            <span>{skuCount} {skuCount === 1 ? 'SKU' : 'SKUs'}</span>
                            <span>{specCount} specs</span>
                            <span>{photoCount} {photoCount === 1 ? 'photo' : 'photos'}</span>
                            {p.walkaround_video_url && (
                              <span className="font-medium text-accent">Video attached</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone={p.is_published ? 'success' : 'neutral'}>
                          {p.is_published ? 'Published' : 'Draft'}
                        </StatusBadge>
                        {canWriteProduct && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => loadProductIntoStudio(p)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit &amp; Media</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleToggleProductPublish(p.id, p.is_published)}
                            >
                              {p.is_published ? 'Unpublish' : 'Publish'}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          {(data?.variants ?? []).length > 0 && (
            <SectionCard
              title={`All SKU Variants (${data?.variants.length ?? 0})`}
              description="Quickly update NGN prices or accessory quantities. Serialized phone/laptop stock updates automatically from scanned IMEIs."
            >
              <div className="max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line text-xs">
                {(data?.variants ?? []).map((v) => {
                  const isQtyOnly = v.products?.tracking_mode === 'quantity_only';
                  return (
                    <div
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div>
                        <div className="font-mono-tabular font-semibold text-ink">{v.sku}</div>
                        <div className="mt-0.5 text-ink-muted">
                          {v.products?.title || ''} / {v.storage_label} / {v.color_label} / {v.grade} / Stock: {v.available_qty}
                        </div>
                      </div>
                      {canWriteProduct && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={variantPriceEdit[v.id] ?? String(Math.round(v.unit_price_kobo / 100))}
                            onChange={(e) =>
                              setVariantPriceEdit((prev) => ({ ...prev, [v.id]: e.target.value }))
                            }
                            aria-label={`Price NGN for ${v.sku}`}
                            className="font-mono-tabular h-8 w-28 rounded-lg border border-line-strong bg-surface-soft px-2.5 text-right text-xs"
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
                              className="font-mono-tabular h-8 w-20 rounded-lg border border-line-strong bg-surface-soft px-2 text-right text-xs"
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
                      )}
                    </div>
                  );
                })}
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* TAB 2: UNIFIED PRODUCT STUDIO (DETAILS + SPECS + PHOTOS/VIDEO + SKUS IN ONE WORKSPACE) */}
      {activeTab === 'studio' && canWriteProduct && (
        <div className="space-y-6">
          {/* Top Context Bar: New vs Edit Existing Product */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-card sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge tone={editingProductId ? 'info' : 'success'}>
                {editingProductId ? 'Editing Product' : 'New Product'}
              </StatusBadge>
              <span className="text-sm font-semibold text-ink">
                {editingProductId
                  ? `${brand} ${title}`
                  : 'Fill details, specs, photos/video, and first SKU in one flow'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Load existing product to edit"
                value={editingProductId ?? ''}
                onChange={(e) => {
                  const chosen = (data?.products ?? []).find((p) => p.id === e.target.value);
                  if (chosen) loadProductIntoStudio(chosen);
                  else resetStudioForNewProduct();
                }}
                className="h-9 rounded-lg border border-line-strong bg-surface-soft px-3 text-xs text-ink"
              >
                <option value="">Switch to an existing product...</option>
                {(data?.products ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand} {p.title}
                  </option>
                ))}
              </select>
              {editingProductId && (
                <Button size="sm" variant="secondary" onClick={() => resetStudioForNewProduct()}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Product</span>
                </Button>
              )}
            </div>
          </div>

          {/* Plain-English Clarity Strip: Device Specs vs SKU Variants */}
          <div className="grid gap-3 rounded-xl border border-line bg-surface-soft p-4 text-xs sm:grid-cols-2">
            <div>
              <div className="font-semibold text-ink">What are Device Specs?</div>
              <p className="mt-1 leading-relaxed text-ink-muted">
                Hardware facts shared by every unit of this model, such as Display size, Processor,
                Camera, Battery, and OS. Buyers see these in a clean specifications table.
              </p>
            </div>
            <div>
              <div className="font-semibold text-ink">What is a SKU Variant?</div>
              <p className="mt-1 leading-relaxed text-ink-muted">
                Each specific sellable option that has its own price and stock count, such as 256GB
                Natural Titanium (Grade A) vs. 512GB Black Titanium (Brand New).
              </p>
            </div>
          </div>

          {/* Unified Form: Details + Specs + Photos/Video (+ optional First SKU when creating) */}
          <form onSubmit={handleSaveUnifiedProduct} className="space-y-6">
            {/* 1. Product Identity */}
            <SectionCard
              title="1. Product Information"
              description="Core model details shown on the storefront listing."
            >
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL_CLASS}>Brand</label>
                    <input
                      type="text"
                      required
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Apple, Samsung, Dell..."
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-2">
                    <label className={LABEL_CLASS}>Model Title</label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., iPhone 15 Pro Max or MacBook Pro 14 M3"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Category</label>
                    <select
                      value={category}
                      onChange={(e) => handleCategoryChange(e.target.value as ProductCategory)}
                      className={SELECT_CLASS}
                    >
                      <option value="smartphones">Smartphones</option>
                      <option value="laptops">Laptops</option>
                      <option value="tablets">Tablets</option>
                      <option value="accessories">Accessories</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>Inventory Tracking Method</label>
                    <select
                      value={trackingMode}
                      onChange={(e) => setTrackingMode(e.target.value as TrackingMode)}
                      className={SELECT_CLASS}
                    >
                      <option value="imei_serialized">IMEI Serialized (Smartphones)</option>
                      <option value="serial_only">Serial Number Tracked (Laptops / Tablets)</option>
                      <option value="quantity_only">Quantity Count Only (Accessories)</option>
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>QA Inspection Standard</label>
                    <input
                      type="text"
                      value={diagnosticStandard}
                      onChange={(e) => setDiagnosticStandard(e.target.value)}
                      placeholder="e.g., 40-Point Hardware QA Check"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLASS}>Short Product Overview</label>
                  <textarea
                    rows={2}
                    value={overview}
                    onChange={(e) => setOverview(e.target.value)}
                    placeholder="Brief plain-English description of this model and wholesale lot quality..."
                    className={TEXTAREA_CLASS}
                  />
                </div>
              </div>
            </SectionCard>

            {/* 2. Structured Device Specifications */}
            <SectionCard
              title="2. Device Technical Specifications"
              description="Fill in the hardware specs buyers check before ordering. Blank rows are skipped automatically."
              headerAction={
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSpecs(createPresetSpecRows(category))}
                  >
                    Load {category} Presets
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setSpecs((prev) => [...prev, { label: '', value: '' }])}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Spec Row</span>
                  </Button>
                </div>
              }
            >
              <div className="space-y-2.5">
                {specs.map((row, idx) => {
                  const presetHint = activeCategoryPlaceholders.find(
                    (p) => p.label.toLowerCase() === row.label.toLowerCase()
                  )?.placeholder;
                  return (
                    <div key={idx} className="grid gap-2.5 sm:grid-cols-12 sm:items-center">
                      <input
                        type="text"
                        value={row.label}
                        onChange={(e) =>
                          setSpecs((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                          )
                        }
                        placeholder="Spec name (e.g., Display)"
                        className={`${INPUT_CLASS} sm:col-span-4`}
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) =>
                          setSpecs((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                          )
                        }
                        placeholder={presetHint || 'Spec value (e.g., 6.7-inch OLED 120Hz)'}
                        className={`${INPUT_CLASS} sm:col-span-7`}
                      />
                      <div className="flex justify-end sm:col-span-1">
                        <button
                          type="button"
                          onClick={() => setSpecs((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Remove spec row ${idx + 1}`}
                          className="rounded-lg p-2 text-ink-muted hover:bg-surface-soft hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </SectionCard>

            {/* 3. Photos & Walkaround Video (Right inside the same product screen!) */}
            <SectionCard
              title="3. Photos & Walkaround Video"
              description="Attach product images and an optional video clip right here. Photos automatically optimize to WebP when saved."
            >
              <div className="grid gap-6 lg:grid-cols-2">
                {/* Photos Panel */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">Product Gallery Photos</span>
                    <select
                      aria-label="Photo type for next files"
                      value={photoRoleForNext}
                      onChange={(e) => setPhotoRoleForNext(e.target.value as MediaRole)}
                      className="h-8 rounded-lg border border-line-strong bg-surface-soft px-2.5 text-xs text-ink"
                    >
                      <option value="studio_cover">Main Cover Photo</option>
                      <option value="hub_tray_photo">Hub Tray / Angle Photo</option>
                      <option value="diagnostic_screenshot">QA Diagnostic Screenshot</option>
                    </select>
                  </div>

                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface-soft px-4 py-5 text-center transition-colors hover:border-accent">
                    <ImagePlus className="h-5 w-5 text-accent" />
                    <span className="mt-1.5 text-xs font-semibold text-ink">
                      Choose one or more photos (JPG, PNG, WebP)
                    </span>
                    <span className="mt-0.5 text-[11px] text-ink-muted">
                      Selected photos upload automatically when you click Save below
                    </span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        handleQueuePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  {/* Queued New Photos */}
                  {queuedPhotos.length > 0 && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-accent">
                        Ready to Upload ({queuedPhotos.length})
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        {queuedPhotos.map((q) => (
                          <div
                            key={q.id}
                            className="relative overflow-hidden rounded-lg border border-accent/40 bg-surface"
                          >
                            <img
                              src={q.previewUrl}
                              alt={q.file.name}
                              className="aspect-square w-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveQueuedPhoto(q.id)}
                              aria-label={`Remove queued photo ${q.file.name}`}
                              className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white hover:bg-red-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                            <div className="truncate bg-surface/95 px-1.5 py-1 text-[10px] font-medium text-ink">
                              {MEDIA_ROLE_LABELS[q.role]}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Already Uploaded Photos (when editing) */}
                  {(activeEditingProduct?.product_media ?? []).length > 0 && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Saved Gallery ({activeEditingProduct?.product_media?.length})
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        {(activeEditingProduct?.product_media ?? []).map((media) => (
                          <div
                            key={media.id}
                            className="relative overflow-hidden rounded-lg border border-line bg-surface"
                          >
                            <img
                              src={media.cloudinary_url}
                              alt={media.media_role}
                              className="aspect-square w-full object-cover"
                            />
                            <button
                              type="button"
                              disabled={deletingMediaId === media.id}
                              onClick={() => void handleDeleteExistingPhoto(media.id)}
                              aria-label="Delete saved photo"
                              className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white hover:bg-red-600 disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                            <div className="truncate bg-surface/95 px-1.5 py-1 text-[10px] font-medium text-ink-muted">
                              {MEDIA_ROLE_LABELS[media.media_role as MediaRole] ?? media.media_role}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Video Panel */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <Film className="h-4 w-4 text-accent" />
                    <span>Walkaround Video (Optional)</span>
                  </div>

                  <FileUploadField
                    id="studio-video-upload"
                    label="Upload Video Clip (MP4, MOV, WebM up to 50 MB)"
                    hint="Uploads directly when you click Save below"
                    accept="video/mp4,video/quicktime,video/webm"
                    file={videoFile}
                    onChange={setVideoFile}
                    compact
                  />

                  <div>
                    <label className={LABEL_CLASS}>Or Paste Video Link (YouTube or Direct MP4)</label>
                    <input
                      type="url"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className={INPUT_CLASS}
                    />
                  </div>

                  {videoUrl.trim() && (
                    <div className="flex items-center justify-between rounded-lg border border-line bg-surface-soft px-3 py-2 text-xs">
                      <a
                        href={videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate font-medium text-accent hover:underline"
                      >
                        Current video link attached
                      </a>
                      <button
                        type="button"
                        onClick={() => setVideoUrl('')}
                        className="ml-2 shrink-0 text-xs font-medium text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </SectionCard>

            {/* 4. Optional First Sellable SKU (when creating a brand-new product) */}
            {!editingProductId && (
              <SectionCard
                title="4. First Sellable Variant (SKU) & Price"
                description="Set up the first storage/color/grade combination now so buyers can order immediately. You can add more variants right after saving."
                headerAction={
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={includeFirstSkuOnCreate}
                      onChange={(e) => setIncludeFirstSkuOnCreate(e.target.checked)}
                    />
                    <span>Create first SKU now</span>
                  </label>
                }
              >
                {includeFirstSkuOnCreate ? (
                  renderSkuVariantFields()
                ) : (
                  <p className="text-xs text-ink-muted">
                    Unchecked. The product, specs, and media will be saved first, and you can add SKU variants right below afterward.
                  </p>
                )}
              </SectionCard>
            )}

            {/* Save Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-4 shadow-card">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                />
                <span>Publish live to storefront</span>
              </label>
              <div className="flex items-center gap-3">
                {saveStage && <span className="text-xs font-medium text-accent">{saveStage}</span>}
                <Button type="submit" loading={savingProduct}>
                  <Save className="h-4 w-4" />
                  <span>
                    {editingProductId
                      ? 'Save Changes & Upload Media'
                      : includeFirstSkuOnCreate
                        ? 'Save Product, Media & First SKU'
                        : 'Save Product & Upload Media'}
                  </span>
                </Button>
              </div>
            </div>
          </form>

          {/* 4B. Existing SKUs & Add Additional SKU Variants (when editing / after saving product) */}
          {editingProductId && (
            <SectionCard
              title={`4. Sellable Variants / SKUs for ${brand} ${title} (${activeProductVariants.length})`}
              description="Add every storage, color, SIM spec, packaging, and condition grade combination you stock for this model."
            >
              {activeProductVariants.length > 0 && (
                <div className="mb-6 divide-y divide-line rounded-lg border border-line bg-surface-soft text-xs">
                  {activeProductVariants.map((v) => {
                    const isQtyOnly = trackingMode === 'quantity_only';
                    return (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div>
                          <div className="font-mono-tabular font-semibold text-ink">{v.sku}</div>
                          <div className="text-ink-muted">
                            {v.storage_label} / {v.color_label} / {v.grade} / {v.packaging_type} / Stock: {v.available_qty}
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
                            className="font-mono-tabular h-8 w-28 rounded-lg border border-line-strong bg-surface px-2.5 text-right text-xs"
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
                              className="font-mono-tabular h-8 w-20 rounded-lg border border-line-strong bg-surface px-2 text-right text-xs"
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

              <form onSubmit={handleAddVariantForEditingProduct} className="space-y-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Add Another Variant (SKU)
                </div>
                {renderSkuVariantFields()}
                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={savingVariant}>
                    <Plus className="h-4 w-4" />
                    <span>Add SKU Variant</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}
        </div>
      )}

      {/* TAB 3: FX & STEP-LADDER VOLUME PRICING */}
      {activeTab === 'fx' && (canReadFx || canWritePricing) && (
        <div className="space-y-6">
          {canReadFx && (
            <section className="rounded-xl border border-line bg-surface p-6 shadow-card">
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
                  <label className={LABEL_CLASS}>Proposed NGN / USD</label>
                  <input
                    type="text"
                    value={newFxNaira}
                    onChange={(e) => {
                      setNewFxNaira(e.target.value);
                      setOwnerConfirmShift(false);
                    }}
                    className={`${INPUT_CLASS} font-mono-tabular font-bold`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Audit Reason</label>
                  <input
                    type="text"
                    value={fxReason}
                    onChange={(e) => setFxReason(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                {canWriteFx && (
                  <Button size="sm" loading={committingFx} onClick={() => void handleCommitFx()}>
                    Commit FX Repricing
                  </Button>
                )}
              </div>

              {dryRun && (
                <div className="mt-4 space-y-2 border-t border-line pt-4 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-ink">
                      Simulated Shift:{' '}
                      <span className="font-mono-tabular">{dryRun.percentChange}%</span> (
                      {dryRun.rows.length} FX-linked SKUs)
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
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-line">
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
                              <td className="px-3 py-1.5 text-right font-bold">
                                {formatNairaFromKobo(r.proposedPriceKobo)}
                              </td>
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

          {canWritePricing && (
            <section className="rounded-xl border border-line bg-surface p-6 shadow-card">
              <div className="flex items-center gap-2 text-base font-bold text-ink">
                <Layers className="h-4 w-4 text-accent" />
                <span>Custom Volume Pricing Tiers ({data?.tiers.length ?? 0})</span>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Default tiers (3+ units: -2.0%, 10+ units: -4.5%, 50+ units: -7.0%) apply automatically unless you add a custom tier override below.
              </p>
              <form onSubmit={handleAddPricingTier} className="mt-4 space-y-3 text-xs">
                <select
                  required
                  value={tierProductId}
                  onChange={(e) => setTierProductId(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Select Product</option>
                  {(data?.products ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.brand} {p.title}
                    </option>
                  ))}
                </select>
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    value={tierGrade}
                    onChange={(e) => setTierGrade(e.target.value as DeviceGrade)}
                    className={SELECT_CLASS}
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
                    className={SELECT_CLASS}
                  >
                    <option value="UK / EU Spec (Physical SIM + eSIM)">UK / EU Spec (Physical SIM + eSIM)</option>
                    <option value="US Spec (eSIM Only)">US Spec (eSIM Only)</option>
                    <option value="HK / China Spec (Dual Physical SIM)">HK / China Spec (Dual Physical SIM)</option>
                    <option value="Global Physical SIM">Global Physical SIM</option>
                    <option value="N/A">N/A</option>
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={tierName}
                    onChange={(e) => setTierName(e.target.value)}
                    placeholder="Tier Label"
                    className={INPUT_CLASS}
                  />
                  <input
                    type="number"
                    min={2}
                    required
                    value={tierMinQty}
                    onChange={(e) => setTierMinQty(e.target.value)}
                    placeholder="Min Qty"
                    className={`${INPUT_CLASS} font-mono-tabular`}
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
                    className={`${INPUT_CLASS} font-mono-tabular`}
                  />
                </div>
                <Button type="submit" size="sm" variant="secondary">
                  Add Volume Tier
                </Button>
              </form>

              {(data?.tiers ?? []).length > 0 && (
                <div className="mt-4 max-h-48 divide-y divide-line overflow-y-auto text-xs">
                  {(data?.tiers ?? []).map((t) => {
                    const prodTitle = Array.isArray(t.products) ? t.products[0]?.title : t.products?.title;
                    return (
                      <div key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-semibold text-ink">
                            {prodTitle || 'Product'} / {t.tier_name} ({t.min_qty}+ units, {(t.discount_bps / 100).toFixed(1)}% off)
                          </div>
                          <div className="text-ink-muted">
                            {t.grade} / {t.sim_spec}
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
          )}
        </div>
      )}

      {/* TAB 4: SHIPPING RATES */}
      {activeTab === 'shipping' && canWritePricing && (
        <section className="rounded-xl border border-line bg-surface p-6 shadow-card">
          <div className="flex items-center gap-2 text-base font-bold text-ink">
            <Truck className="h-4 w-4 text-accent" />
            <span>Delivery Modes &amp; Shipping Rates ({data?.shippingRates.length ?? 0})</span>
          </div>
          <div className="mt-4 space-y-3 text-xs">
            {(data?.shippingRates ?? []).map((r) => (
              <div key={r.id} className="space-y-2.5 rounded-lg border border-line bg-surface-soft p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-tabular font-bold text-ink">{r.zone_code}</span>
                    <span className="ml-2 text-ink-muted">{r.zone_name}</span>
                  </div>
                  <StatusBadge tone={r.is_active ? 'success' : 'neutral'}>
                    {r.is_active ? 'Active' : 'Disabled'}
                  </StatusBadge>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={rateFeeEdit[r.id] ?? String(Math.round(r.flat_fee_kobo / 100))}
                    onChange={(e) => setRateFeeEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="Fee NGN"
                    className={`${INPUT_CLASS} font-mono-tabular`}
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={10}
                    value={rateInsEdit[r.id] ?? String((r.insurance_bps / 100).toFixed(1))}
                    onChange={(e) => setRateInsEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="Ins %"
                    className={`${INPUT_CLASS} font-mono-tabular`}
                  />
                  <input
                    type="text"
                    value={rateLabelEdit[r.id] ?? r.estimated_transit_label}
                    onChange={(e) => setRateLabelEdit((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="Transit ETA"
                    className={INPUT_CLASS}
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
