import { describe, expect, it } from 'vitest';
import { classifyHardwareIdentifier, isValidImei15, isValidSealId } from '../src/lib/imei.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../src/lib/money.ts';
import {
  calculateNrsVatKobo,
  calculateWholesaleCartTotals,
  detectCheckoutPriceDrift,
  simulateMasterFxUpdate,
} from '../src/lib/pricing.ts';
import type { ProductVariantRow } from '../src/lib/database.types.ts';

const baseVariant = (overrides: Partial<ProductVariantRow> = {}): ProductVariantRow => ({
  id: 'var-1',
  product_id: 'prod-iphone-15',
  sku: 'IPH15PM-256-NAT-UK-A',
  storage_label: '256GB',
  color_label: 'Natural Titanium',
  sim_spec: 'UK / EU Spec (Physical SIM + eSIM)',
  network_lock: 'Factory Unlocked (FU)',
  grade: 'Grade A (Standard Wholesale)',
  packaging_type: 'Device Only (Bare Handset)',
  unit_price_kobo: 130_000_000, // NGN 1,300,000
  available_qty: 20,
  is_warranty_eligible: true,
  is_mixed_clearance_lot: false,
  is_active: true,
  ...overrides,
});

describe('IMEI Luhn, Serial & Holographic Seal validation', () => {
  it('validates real Luhn 15-digit IMEIs and rejects invalid checksums', () => {
    expect(isValidImei15('490154203237518')).toBe(true);
    expect(isValidImei15('490154203237519')).toBe(false);
    expect(isValidImei15('12345')).toBe(false);
  });

  it('classifies laptop serials and validates MET-SEAL format', () => {
    expect(classifyHardwareIdentifier('C02X9482JG5H').kind).toBe('serial');
    expect(classifyHardwareIdentifier('490154203237518').kind).toBe('imei');
    expect(classifyHardwareIdentifier('490154203237519').kind).toBe('invalid');
    expect(isValidSealId('MET-SEAL-004821')).toBe(true);
    expect(isValidSealId('SEAL-123')).toBe(false);
  });
});

describe('Money, Step-Ladder Volume Pricing, FX Guard & NRS VAT', () => {
  it('formats integer kobo accurately without float drift', () => {
    expect(formatNairaFromKobo(130_000_000)).toBe('₦1,300,000');
    expect(formatNairaFromKobo(125_050, { showKobo: true })).toBe('₦1,250.50');
    expect(nairaInputToKobo('1,500,000.50')).toBe(150_000_050);
  });

  it('aggregates volume tiers across storage/color sharing Product + Grade + SIM Spec', () => {
    const v1 = baseVariant({ id: 'v1', storage_label: '256GB', color_label: 'Natural' });
    const v2 = baseVariant({ id: 'v2', storage_label: '512GB', color_label: 'Black' });

    const summary = calculateWholesaleCartTotals([
      { variant: v1, productTitle: 'iPhone 15 Pro Max', qty: 2 },
      { variant: v2, productTitle: 'iPhone 15 Pro Max', qty: 1 },
    ]);

    // Combined group qty = 3 -> unlocks Tier 1 Starter Dealer (2% discount)
    expect(summary.totalUnits).toBe(3);
    expect(summary.lines[0].groupTotalQty).toBe(3);
    expect(summary.lines[0].tierName).toContain('Tier 1');
    expect(summary.lines[0].effectiveUnitPriceKobo).toBe(127_400_000);
  });

  it('clamps discounted or FX prices to min_floor_kobo and flags >15% FX shifts', () => {
    const v1 = baseVariant();
    const dryRun = simulateMasterFxUpdate({
      oldNgnPerUsdKobo: 160_000,
      newNgnPerUsdKobo: 130_000, // -18.75% shift
      variants: [
        {
          id: v1.id,
          sku: v1.sku,
          unit_price_kobo: v1.unit_price_kobo,
          internal_pricing: {
            variant_id: v1.id,
            pricing_mode: 'fx_usd',
            base_usd_cents: 80000,
            min_floor_kobo: 125_000_000,
            besidebanq_discount_kobo: 0,
          },
        },
      ],
    });

    expect(dryRun.requiresOwnerStepUpConfirmation).toBe(true);
    expect(dryRun.rows[0].clampedToFloor).toBe(true);
    expect(dryRun.rows[0].proposedPriceKobo).toBe(125_000_000);
  });

  it('computes NRS 7.5% VAT vs small-company exemption and detects mid-checkout drift', () => {
    expect(calculateNrsVatKobo(100_000_00, 'standard_7_5')).toEqual({
      vatRateBps: 750,
      vatKobo: 750_000,
    });
    expect(calculateNrsVatKobo(100_000_00, 'small_company_exempt')).toEqual({
      vatRateBps: 0,
      vatKobo: 0,
    });
    expect(detectCheckoutPriceDrift(50_000_000, 52_000_000)).toEqual({
      changed: true,
      deltaKobo: 2_000_000,
    });
  });
});
