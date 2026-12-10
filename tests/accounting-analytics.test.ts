import { describe, expect, it } from 'vitest';
import {
  buildMonthlyPerformanceSeries,
  calculateWht2025Kobo,
  computeInventoryAging,
  computeNta2025VatSummary,
  computePeriodDeltaPct,
  computeProfitAndLoss,
  computeWeightedCashForecast,
} from '../src/lib/accounting.ts';

describe('Wholesale Electronics Specific-ID Accounting & NTA 2025 VAT Engine', () => {
  it('computes exact integer-kobo Specific-ID P&L, excluding voided expenses and separating claimable Input VAT', () => {
    const res = computeProfitAndLoss({
      invoices: [
        { subtotal_kobo: 500_000_000, vat_kobo: 37_500_000, total_kobo: 537_500_000, date_of_supply: '2026-12-05' },
        { subtotal_kobo: 300_000_000, vat_kobo: 22_500_000, total_kobo: 322_500_000, date_of_supply: '2026-12-06' },
      ],
      creditNotes: [
        { subtotal_reversal_kobo: 100_000_000, vat_reversal_kobo: 7_500_000, total_reversal_kobo: 107_500_000, issued_at: '2026-12-07' },
      ],
      soldUnits: [
        {
          landed_cost_kobo: 480_000_000,
          estimated_landed_cost_kobo: 470_000_000,
          repair_cost_kobo: 15_000_000,
          warranty_replacement_cost_kobo: 5_000_000,
          cogs_variance_kobo: 0,
          dispatched_at: '2026-12-06',
        },
      ],
      expenses: [
        // Claimable Input VAT -> only net_amount_kobo hits OPEX
        {
          id: 'e1',
          expense_date: '2026-12-04',
          category: 'rent_warehouse',
          net_amount_kobo: 40_000_000,
          input_vat_kobo: 3_000_000,
          total_amount_kobo: 43_000_000,
          is_vat_claimable: true,
          status: 'posted',
        },
        // Non-claimable Input VAT -> full total_amount_kobo hits OPEX
        {
          id: 'e2',
          expense_date: '2026-12-05',
          category: 'other',
          net_amount_kobo: 10_000_000,
          input_vat_kobo: 750_000,
          total_amount_kobo: 10_750_000,
          is_vat_claimable: false,
          status: 'posted',
        },
        // Voided expense -> completely ignored
        {
          id: 'e3',
          expense_date: '2026-12-05',
          category: 'power_diesel',
          net_amount_kobo: 99_000_000,
          input_vat_kobo: 7_425_000,
          total_amount_kobo: 106_425_000,
          is_vat_claimable: true,
          status: 'void',
        },
      ],
    });

    expect(res.netRevenueKobo).toBe(700_000_000);
    expect(res.specificIdCogsKobo).toBe(500_000_000);
    expect(res.grossProfitKobo).toBe(200_000_000);
    expect(res.operatingExpensesKobo).toBe(50_750_000);
    expect(res.netOperatingProfitKobo).toBe(149_250_000);
    expect(res.grossMarginPct).toBeCloseTo(28.57, 1);
  });

  it('computes NTA 2025 Output VAT minus Section 156 Allowable Input VAT and detects Carry-Forward Credits', () => {
    const payable = computeNta2025VatSummary({
      invoices: [
        { subtotal_kobo: 1_000_000_000, vat_kobo: 75_000_000, total_kobo: 1_075_000_000, date_of_supply: '2026-12-01' },
      ],
      creditNotes: [
        { subtotal_reversal_kobo: 200_000_000, vat_reversal_kobo: 15_000_000, total_reversal_kobo: 215_000_000, issued_at: '2026-12-02' },
      ],
      expenses: [
        {
          id: 'e1',
          expense_date: '2026-12-02',
          category: 'logistics_dispatch',
          net_amount_kobo: 200_000_000,
          input_vat_kobo: 15_000_000,
          total_amount_kobo: 215_000_000,
          is_vat_claimable: true,
          status: 'posted',
        },
      ],
    });
    expect(payable.netOutputVatKobo).toBe(60_000_000);
    expect(payable.claimableInputVatKobo).toBe(15_000_000);
    expect(payable.netVatPayableKobo).toBe(45_000_000);
    expect(payable.isCarryForwardCredit).toBe(false);

    const credit = computeNta2025VatSummary({
      invoices: [],
      creditNotes: [],
      expenses: [
        {
          id: 'e2',
          expense_date: '2026-12-02',
          category: 'fixed_asset',
          net_amount_kobo: 500_000_000,
          input_vat_kobo: 37_500_000,
          total_amount_kobo: 537_500_000,
          is_vat_claimable: true,
          status: 'posted',
        },
      ],
    });
    expect(credit.netVatPayableKobo).toBe(-37_500_000);
    expect(credit.isCarryForwardCredit).toBe(true);
  });

  it('buckets live inventory into 0-30d, 31-60d, 61-90d, and 90+d obsolescence bands', () => {
    const anchorMs = new Date('2026-12-10T00:00:00Z').getTime();
    const day = 24 * 60 * 60 * 1000;
    const buckets = computeInventoryAging(
      [
        { received_at: new Date(anchorMs - 10 * day).toISOString(), warehouse_id: 'w1', cost_kobo: 100_000_000 },
        { received_at: new Date(anchorMs - 45 * day).toISOString(), warehouse_id: 'w1', cost_kobo: 80_000_000 },
        { received_at: new Date(anchorMs - 75 * day).toISOString(), warehouse_id: 'w1', cost_kobo: 60_000_000 },
        { received_at: new Date(anchorMs - 110 * day).toISOString(), warehouse_id: 'w2', cost_kobo: 50_000_000 },
      ],
      anchorMs
    );
    expect(buckets.map((b) => b.units)).toEqual([1, 1, 1, 1]);
    expect(buckets[3].costKobo).toBe(50_000_000);
    expect(buckets[3].isAtRisk).toBe(true);
  });

  it('builds a clean 6-month financial performance series', () => {
    const series = buildMonthlyPerformanceSeries(
      {
        invoices: [
          { subtotal_kobo: 400_000_000, vat_kobo: 30_000_000, total_kobo: 430_000_000, date_of_supply: '2026-12-03' },
        ],
        creditNotes: [],
        soldUnits: [
          {
            landed_cost_kobo: 250_000_000,
            estimated_landed_cost_kobo: 250_000_000,
            repair_cost_kobo: 0,
            warranty_replacement_cost_kobo: 0,
            dispatched_at: '2026-12-03',
          },
        ],
        expenses: [
          {
            id: 'e1',
            expense_date: '2026-12-04',
            category: 'power_diesel',
            net_amount_kobo: 50_000_000,
            input_vat_kobo: 0,
            total_amount_kobo: 50_000_000,
            is_vat_claimable: true,
            status: 'posted',
          },
        ],
      },
      6,
      new Date('2026-12-10T00:00:00Z')
    );

    expect(series.length).toBe(6);
    const dec = series[series.length - 1];
    expect(dec.monthKey).toBe('2026-12');
    expect(dec.revenueKobo).toBe(400_000_000);
    expect(dec.cogsKobo).toBe(250_000_000);
    expect(dec.opexKobo).toBe(50_000_000);
    expect(dec.netProfitKobo).toBe(100_000_000);
  });

  it('calculates Nigerian WHT 2025 rates accurately and doubles rate when vendor TIN is missing', () => {
    const rentWithTin = calculateWht2025Kobo({
      netAmountKobo: 100_000_000,
      inputVatKobo: 7_500_000,
      whtCategory: 'rent',
      hasVendorTin: true,
      isResident: true,
    });
    expect(rentWithTin.ratePct).toBe(10);
    expect(rentWithTin.whtAmountKobo).toBe(10_000_000);
    expect(rentWithTin.netPayableToVendorKobo).toBe(97_500_000);
    expect(rentWithTin.noTinPenaltyApplied).toBe(false);

    const profNoTin = calculateWht2025Kobo({
      netAmountKobo: 100_000_000,
      inputVatKobo: 0,
      whtCategory: 'professional',
      hasVendorTin: false,
      isResident: true,
    });
    expect(profNoTin.ratePct).toBe(10); // 5% doubled to 10%
    expect(profNoTin.whtAmountKobo).toBe(10_000_000);
    expect(profNoTin.noTinPenaltyApplied).toBe(true);
  });

  it('computes period-over-period KPI deltas and weighted open-order cashflow forecast', () => {
    expect(computePeriodDeltaPct(150, 100)).toBeCloseTo(50, 2);
    expect(computePeriodDeltaPct(80, 100)).toBeCloseTo(-20, 2);
    expect(computePeriodDeltaPct(100, 0)).toBeNull();

    const forecast = computeWeightedCashForecast([
      { status: 'partially_paid', total_kobo: 100_000_000, paid_kobo: 40_000_000 }, // 60M * 60% = 36M
      { status: 'awaiting_payment', total_kobo: 200_000_000, paid_kobo: 0 },       // 200M * 15% = 30M
      { status: 'paid', total_kobo: 50_000_000, paid_kobo: 50_000_000 },           // ignored (already paid)
    ]);
    expect(forecast.totalOpenPipelineKobo).toBe(260_000_000);
    expect(forecast.weightedExpectedInflowKobo).toBe(66_000_000);
  });
});
