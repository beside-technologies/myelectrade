// Step-ladder wholesale pricing, Master FX safety guards, NRS 7.5% VAT & checkout price-change diff

import type {
  PricingTierRow,
  ProductVariantInternalPricingRow,
  ProductVariantRow,
  VatMode,
} from './database.types.ts';

export interface CartSelectionLine {
  variant: ProductVariantRow;
  productTitle: string;
  qty: number;
}

export interface PricedCartLine extends CartSelectionLine {
  groupKey: string;
  groupTotalQty: number;
  tierName: string;
  effectiveUnitPriceKobo: number;
  lineTotalKobo: number;
}

export interface CartTotalsSummary {
  lines: PricedCartLine[];
  totalUnits: number;
  subtotalKobo: number;
  vatRateBps: number;
  vatKobo: number;
  shippingFeeKobo: number;
  grandTotalKobo: number;
}

// Default step-ladder brackets when a product has no custom pricing_tiers override
export const DEFAULT_VOLUME_TIERS = [
  { tierName: 'Tier 0 Sample (1 to 2)', minQty: 1, maxQty: 2, discountBps: 0 },
  { tierName: 'Tier 1 Starter Dealer (3 to 9)', minQty: 3, maxQty: 9, discountBps: 200 },
  { tierName: 'Tier 2 Commercial Wholesale (10 to 49)', minQty: 10, maxQty: 49, discountBps: 450 },
  { tierName: 'Tier 3 Master Wholesaler (50+)', minQty: 50, maxQty: null, discountBps: 700 },
] as const;

export function buildTierGroupKey(variant: Pick<ProductVariantRow, 'product_id' | 'grade' | 'sim_spec' | 'is_mixed_clearance_lot' | 'id'>): string {
  if (variant.is_mixed_clearance_lot) {
    return `mixed:${variant.id}`;
  }
  return `${variant.product_id}::${variant.grade}::${variant.sim_spec}`;
}

export function resolveUnitPriceForQuantity(
  variant: ProductVariantRow,
  groupQty: number,
  customTiers: PricingTierRow[] = [],
  minFloorKobo = 0
): { tierName: string; unitPriceKobo: number } {
  const matchingCustom = customTiers
    .filter(
      (t) =>
        t.product_id === variant.product_id &&
        t.grade === variant.grade &&
        t.sim_spec === variant.sim_spec &&
        groupQty >= t.min_qty &&
        (t.max_qty === null || groupQty <= t.max_qty)
    )
    .sort((a, b) => b.min_qty - a.min_qty)[0];

  let computed = variant.unit_price_kobo;
  let tierName = 'Tier 0 Sample (1 to 2)';

  if (matchingCustom) {
    tierName = matchingCustom.tier_name;
    if (matchingCustom.fixed_unit_price_kobo !== null) {
      computed = matchingCustom.fixed_unit_price_kobo;
    } else {
      computed = Math.round((variant.unit_price_kobo * (10000 - matchingCustom.discount_bps)) / 10000);
    }
  } else {
    const fallback =
      [...DEFAULT_VOLUME_TIERS]
        .reverse()
        .find((t) => groupQty >= t.minQty && (t.maxQty === null || groupQty <= t.maxQty)) ??
      DEFAULT_VOLUME_TIERS[0];
    tierName = fallback.tierName;
    computed = Math.round((variant.unit_price_kobo * (10000 - fallback.discountBps)) / 10000);
  }

  // Enforce optional floor clamping when internal pricing metadata is available (admin/server side)
  const floored = Math.max(minFloorKobo, computed);
  return { tierName, unitPriceKobo: floored };
}

export function calculateNrsVatKobo(subtotalKobo: number, vatMode: VatMode): {
  vatRateBps: number;
  vatKobo: number;
} {
  if (vatMode === 'small_company_exempt' || subtotalKobo <= 0) {
    return { vatRateBps: 0, vatKobo: 0 };
  }
  return {
    vatRateBps: 750,
    vatKobo: Math.round((subtotalKobo * 75) / 1000),
  };
}

export function calculateWholesaleCartTotals(
  selections: CartSelectionLine[],
  options: {
    customTiers?: PricingTierRow[];
    vatMode?: VatMode;
    shippingFeeKobo?: number;
  } = {}
): CartTotalsSummary {
  const validLines = selections.filter((line) => Number.isInteger(line.qty) && line.qty > 0);
  const groupTotals = new Map<string, number>();

  for (const line of validLines) {
    const key = buildTierGroupKey(line.variant);
    groupTotals.set(key, (groupTotals.get(key) ?? 0) + line.qty);
  }

  let totalUnits = 0;
  let subtotalKobo = 0;

  const lines: PricedCartLine[] = validLines.map((line) => {
    const groupKey = buildTierGroupKey(line.variant);
    const groupTotalQty = groupTotals.get(groupKey) ?? line.qty;
    const { tierName, unitPriceKobo } = resolveUnitPriceForQuantity(
      line.variant,
      groupTotalQty,
      options.customTiers ?? []
    );
    const lineTotalKobo = unitPriceKobo * line.qty;
    totalUnits += line.qty;
    subtotalKobo += lineTotalKobo;

    return {
      ...line,
      groupKey,
      groupTotalQty,
      tierName,
      effectiveUnitPriceKobo: unitPriceKobo,
      lineTotalKobo,
    };
  });

  const { vatRateBps, vatKobo } = calculateNrsVatKobo(subtotalKobo, options.vatMode ?? 'standard_7_5');
  const shippingFeeKobo = Math.max(0, Math.round(options.shippingFeeKobo ?? 0));

  return {
    lines,
    totalUnits,
    subtotalKobo,
    vatRateBps,
    vatKobo,
    shippingFeeKobo,
    grandTotalKobo: subtotalKobo + vatKobo + shippingFeeKobo,
  };
}

export interface FxDryRunRow {
  variantId: string;
  sku: string;
  oldPriceKobo: number;
  proposedPriceKobo: number;
  clampedToFloor: boolean;
  deltaKobo: number;
}

export interface FxDryRunResult {
  percentChange: number;
  requiresOwnerStepUpConfirmation: boolean;
  rows: FxDryRunRow[];
}

export interface AdminFxVariantInput {
  id: string;
  sku: string;
  unit_price_kobo: number;
  internal_pricing?: ProductVariantInternalPricingRow | null;
}

export function simulateMasterFxUpdate(opts: {
  oldNgnPerUsdKobo: number;
  newNgnPerUsdKobo: number;
  variants: AdminFxVariantInput[];
}): FxDryRunResult {
  if (opts.oldNgnPerUsdKobo <= 0 || opts.newNgnPerUsdKobo <= 0) {
    throw new Error('FX rate must be greater than zero');
  }

  const pct = ((opts.newNgnPerUsdKobo - opts.oldNgnPerUsdKobo) / opts.oldNgnPerUsdKobo) * 100;
  const requiresOwnerStepUpConfirmation = Math.abs(pct) > 15;

  const rows: FxDryRunRow[] = opts.variants
    .filter(
      (v) =>
        v.internal_pricing?.pricing_mode === 'fx_usd' &&
        v.internal_pricing?.base_usd_cents !== null &&
        v.internal_pricing?.base_usd_cents !== undefined
    )
    .map((v) => {
      const ip = v.internal_pricing!;
      // (base_usd_cents / 100) * newNgnPerUsdKobo rounded to nearest NGN 100 (10,000 kobo)
      const rawKobo = Math.round(((ip.base_usd_cents ?? 0) * opts.newNgnPerUsdKobo) / 100);
      const roundedKobo = Math.round(rawKobo / 10000) * 10000;
      const clampedToFloor = roundedKobo < ip.min_floor_kobo;
      const proposedPriceKobo = clampedToFloor ? ip.min_floor_kobo : roundedKobo;
      return {
        variantId: v.id,
        sku: v.sku,
        oldPriceKobo: v.unit_price_kobo,
        proposedPriceKobo,
        clampedToFloor,
        deltaKobo: proposedPriceKobo - v.unit_price_kobo,
      };
    });

  return {
    percentChange: Number(pct.toFixed(2)),
    requiresOwnerStepUpConfirmation,
    rows,
  };
}

export function detectCheckoutPriceDrift(expectedTotalKobo: number, currentTotalKobo: number): {
  changed: boolean;
  deltaKobo: number;
} {
  const delta = currentTotalKobo - expectedTotalKobo;
  return { changed: delta !== 0, deltaKobo: delta };
}
