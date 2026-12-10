export type ExpenseCategory =
  | 'rent_warehouse'
  | 'power_diesel'
  | 'logistics_dispatch'
  | 'payroll_staff'
  | 'customs_clearing'
  | 'marketing_sales'
  | 'repairs_tools'
  | 'software_telecom'
  | 'professional_fees'
  | 'fixed_asset'
  | 'other';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent_warehouse: 'Warehouse Rent & Lease',
  power_diesel: 'Power, Solar & Diesel',
  logistics_dispatch: 'Local & Interstate Logistics',
  payroll_staff: 'Staff Payroll & Allowances',
  customs_clearing: 'Customs, Freight & Clearing',
  marketing_sales: 'Marketing & Sales',
  repairs_tools: 'QA Diagnostics & Repair Tools',
  software_telecom: 'Software, Internet & Telecom',
  professional_fees: 'Legal, Audit & Accounting Fees',
  fixed_asset: 'Equipment & Fixed Assets',
  other: 'Other Operating Expense',
};

export interface InvoiceMetricRow {
  subtotal_kobo: number;
  vat_kobo: number;
  total_kobo: number;
  date_of_supply: string;
}

export interface CreditNoteMetricRow {
  subtotal_reversal_kobo: number;
  vat_reversal_kobo: number;
  total_reversal_kobo: number;
  issued_at: string;
}

export interface SoldUnitCostRow {
  landed_cost_kobo: number;
  estimated_landed_cost_kobo: number;
  repair_cost_kobo: number;
  warranty_replacement_cost_kobo: number;
  cogs_variance_kobo?: number;
  dispatched_at: string | null;
}

export type WhtCategory =
  | 'none'
  | 'goods'
  | 'professional'
  | 'rent'
  | 'commission'
  | 'construction'
  | 'other';

export const WHT_CATEGORY_LABELS: Record<WhtCategory, string> = {
  none: 'No WHT (Exempt / Staff Reimbursement)',
  goods: 'Supply of Goods / Materials (2% Resident)',
  professional: 'Professional / Technical Services (5% Resident)',
  rent: 'Warehouse / Property Rent (10% Resident)',
  commission: 'Agency / Sales Commission (5% Resident)',
  construction: 'Construction / Installation (2% Resident)',
  other: 'Other Taxable Supply (2% Resident)',
};

export interface WhtCalculationResult {
  rateBps: number;
  ratePct: number;
  whtAmountKobo: number;
  netPayableToVendorKobo: number;
  noTinPenaltyApplied: boolean;
}

/**
 * Nigerian Withholding Tax Regulations 2024 (effective Jan 2025).
 * Automatically doubles the statutory WHT rate when vendor TIN is missing.
 */
export function calculateWht2025Kobo(input: {
  netAmountKobo: number;
  inputVatKobo: number;
  whtCategory: WhtCategory;
  hasVendorTin: boolean;
  isResident: boolean;
}): WhtCalculationResult {
  const netKobo = Math.max(0, Math.round(input.netAmountKobo || 0));
  const vatKobo = Math.max(0, Math.round(input.inputVatKobo || 0));
  const grossTotal = netKobo + vatKobo;

  if (input.whtCategory === 'none' || netKobo === 0) {
    return {
      rateBps: 0,
      ratePct: 0,
      whtAmountKobo: 0,
      netPayableToVendorKobo: grossTotal,
      noTinPenaltyApplied: false,
    };
  }

  const residentRates: Record<Exclude<WhtCategory, 'none'>, number> = {
    rent: 1000,
    professional: 500,
    commission: 500,
    goods: 200,
    construction: 200,
    other: 200,
  };
  const nonResidentRates: Record<Exclude<WhtCategory, 'none'>, number> = {
    rent: 1000,
    professional: 1000,
    commission: 1000,
    goods: 500,
    construction: 500,
    other: 500,
  };

  let bps = input.isResident
    ? residentRates[input.whtCategory]
    : nonResidentRates[input.whtCategory];

  const noTinPenaltyApplied = !input.hasVendorTin;
  if (noTinPenaltyApplied) {
    bps = Math.min(3000, bps * 2);
  }

  const whtAmountKobo = Math.round((netKobo * bps) / 10000);
  const netPayableToVendorKobo = Math.max(0, grossTotal - whtAmountKobo);

  return {
    rateBps: bps,
    ratePct: bps / 100,
    whtAmountKobo,
    netPayableToVendorKobo,
    noTinPenaltyApplied,
  };
}

export function computePeriodDeltaPct(currentVal: number, previousVal: number): number | null {
  if (previousVal <= 0) return null;
  return ((currentVal - previousVal) / previousVal) * 100;
}

export interface WeightedForecastSummary {
  totalOpenPipelineKobo: number;
  alreadyPaidOnOpenKobo: number;
  weightedExpectedInflowKobo: number;
  partiallyPaidCount: number;
  awaitingPaymentCount: number;
}

export function computeWeightedCashForecast(
  orders: Array<{ status: string; total_kobo: number; paid_kobo: number }>
): WeightedForecastSummary {
  let totalOpenPipelineKobo = 0;
  let alreadyPaidOnOpenKobo = 0;
  let weightedExpectedInflowKobo = 0;
  let partiallyPaidCount = 0;
  let awaitingPaymentCount = 0;

  for (const o of orders) {
    const total = Math.max(0, Number(o.total_kobo || 0));
    const paid = Math.max(0, Number(o.paid_kobo || 0));
    const remaining = Math.max(0, total - paid);

    if (o.status === 'partially_paid' || o.status === 'payment_review') {
      partiallyPaidCount += 1;
      totalOpenPipelineKobo += remaining;
      alreadyPaidOnOpenKobo += paid;
      weightedExpectedInflowKobo += Math.round(remaining * 0.6);
    } else if (o.status === 'awaiting_payment') {
      awaitingPaymentCount += 1;
      totalOpenPipelineKobo += remaining;
      weightedExpectedInflowKobo += Math.round(remaining * 0.15);
    }
  }

  return {
    totalOpenPipelineKobo,
    alreadyPaidOnOpenKobo,
    weightedExpectedInflowKobo,
    partiallyPaidCount,
    awaitingPaymentCount,
  };
}

export interface ExpenseMetricRow {
  id: string;
  expense_number?: string;
  expense_date: string;
  category: ExpenseCategory;
  vendor_name?: string;
  vendor_tin?: string | null;
  description?: string;
  net_amount_kobo: number;
  input_vat_kobo: number;
  total_amount_kobo: number;
  is_vat_claimable: boolean;
  wht_category?: WhtCategory;
  wht_rate_bps?: number;
  wht_amount_kobo?: number;
  net_payable_to_vendor_kobo?: number;
  is_wht_remitted?: boolean;
  wht_remittance_ref?: string | null;
  status: 'posted' | 'void';
  warehouse_id?: string | null;
}

export interface ProfitAndLossSummary {
  grossSalesKobo: number;
  creditNotesNetKobo: number;
  netRevenueKobo: number;
  specificIdCogsKobo: number;
  grossProfitKobo: number;
  grossMarginPct: number;
  operatingExpensesKobo: number;
  netOperatingProfitKobo: number;
  netMarginPct: number;
}

export interface Nta2025VatSummary {
  grossOutputVatKobo: number;
  creditNoteVatReversalKobo: number;
  netOutputVatKobo: number;
  claimableInputVatKobo: number;
  nonClaimableInputVatKobo: number;
  netVatPayableKobo: number; // positive = remit to NRS; negative = carry-forward credit
  isCarryForwardCredit: boolean;
}

export interface InventoryAgingUnit {
  received_at: string;
  warehouse_id: string;
  cost_kobo: number;
}

export interface AgingBucketSummary {
  label: string;
  minDays: number;
  maxDays: number | null;
  units: number;
  costKobo: number;
  isAtRisk: boolean;
}

export function computeProfitAndLoss(input: {
  invoices: InvoiceMetricRow[];
  creditNotes: CreditNoteMetricRow[];
  soldUnits: SoldUnitCostRow[];
  expenses: ExpenseMetricRow[];
}): ProfitAndLossSummary {
  const grossSalesKobo = input.invoices.reduce((sum, inv) => sum + Number(inv.subtotal_kobo || 0), 0);
  const creditNotesNetKobo = input.creditNotes.reduce(
    (sum, cn) => sum + Number(cn.subtotal_reversal_kobo || 0),
    0
  );
  const netRevenueKobo = Math.max(0, grossSalesKobo - creditNotesNetKobo);

  const specificIdCogsKobo = input.soldUnits.reduce((sum, u) => {
    const baseCost = Number(u.landed_cost_kobo || u.estimated_landed_cost_kobo || 0);
    const repairs = Number(u.repair_cost_kobo || 0);
    const warranty = Number(u.warranty_replacement_cost_kobo || 0);
    const variance = Number(u.cogs_variance_kobo || 0);
    return sum + Math.max(0, baseCost + repairs + warranty + variance);
  }, 0);

  const grossProfitKobo = netRevenueKobo - specificIdCogsKobo;
  const grossMarginPct = netRevenueKobo > 0 ? (grossProfitKobo / netRevenueKobo) * 100 : 0;

  // Under NTA 2025: claimable Input VAT is an asset/credit (not an expense); non-claimable VAT is part of OPEX cost.
  const operatingExpensesKobo = input.expenses
    .filter((e) => e.status === 'posted')
    .reduce((sum, e) => {
      const expenseImpact = e.is_vat_claimable
        ? Number(e.net_amount_kobo || 0)
        : Number(e.total_amount_kobo || 0);
      return sum + expenseImpact;
    }, 0);

  const netOperatingProfitKobo = grossProfitKobo - operatingExpensesKobo;
  const netMarginPct = netRevenueKobo > 0 ? (netOperatingProfitKobo / netRevenueKobo) * 100 : 0;

  return {
    grossSalesKobo,
    creditNotesNetKobo,
    netRevenueKobo,
    specificIdCogsKobo,
    grossProfitKobo,
    grossMarginPct,
    operatingExpensesKobo,
    netOperatingProfitKobo,
    netMarginPct,
  };
}

export function computeNta2025VatSummary(input: {
  invoices: InvoiceMetricRow[];
  creditNotes: CreditNoteMetricRow[];
  expenses: ExpenseMetricRow[];
}): Nta2025VatSummary {
  const grossOutputVatKobo = input.invoices.reduce((sum, inv) => sum + Number(inv.vat_kobo || 0), 0);
  const creditNoteVatReversalKobo = input.creditNotes.reduce(
    (sum, cn) => sum + Number(cn.vat_reversal_kobo || 0),
    0
  );
  const netOutputVatKobo = Math.max(0, grossOutputVatKobo - creditNoteVatReversalKobo);

  const postedExpenses = input.expenses.filter((e) => e.status === 'posted');
  const claimableInputVatKobo = postedExpenses
    .filter((e) => e.is_vat_claimable)
    .reduce((sum, e) => sum + Number(e.input_vat_kobo || 0), 0);

  const nonClaimableInputVatKobo = postedExpenses
    .filter((e) => !e.is_vat_claimable)
    .reduce((sum, e) => sum + Number(e.input_vat_kobo || 0), 0);

  const netVatPayableKobo = netOutputVatKobo - claimableInputVatKobo;

  return {
    grossOutputVatKobo,
    creditNoteVatReversalKobo,
    netOutputVatKobo,
    claimableInputVatKobo,
    nonClaimableInputVatKobo,
    netVatPayableKobo,
    isCarryForwardCredit: netVatPayableKobo < 0,
  };
}

export function computeInventoryAging(
  units: InventoryAgingUnit[],
  nowMs: number = Date.now()
): AgingBucketSummary[] {
  const buckets: AgingBucketSummary[] = [
    { label: '0 to 30 days (Fresh)', minDays: 0, maxDays: 30, units: 0, costKobo: 0, isAtRisk: false },
    { label: '31 to 60 days (Normal)', minDays: 31, maxDays: 60, units: 0, costKobo: 0, isAtRisk: false },
    { label: '61 to 90 days (Watch)', minDays: 61, maxDays: 90, units: 0, costKobo: 0, isAtRisk: true },
    { label: '90+ days (Slow / Discount)', minDays: 91, maxDays: null, units: 0, costKobo: 0, isAtRisk: true },
  ];

  const dayMs = 24 * 60 * 60 * 1000;
  for (const unit of units) {
    const receivedMs = new Date(unit.received_at).getTime();
    const ageDays = Math.max(0, Math.floor((nowMs - receivedMs) / dayMs));
    const bucket =
      ageDays <= 30
        ? buckets[0]
        : ageDays <= 60
          ? buckets[1]
          : ageDays <= 90
            ? buckets[2]
            : buckets[3];
    bucket.units += 1;
    bucket.costKobo += Number(unit.cost_kobo || 0);
  }

  return buckets;
}

export interface MonthlyChartPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g., Oct '26
  revenueKobo: number;
  cogsKobo: number;
  opexKobo: number;
  netProfitKobo: number;
}

export function buildMonthlyPerformanceSeries(
  input: {
    invoices: InvoiceMetricRow[];
    creditNotes: CreditNoteMetricRow[];
    soldUnits: SoldUnitCostRow[];
    expenses: ExpenseMetricRow[];
  },
  monthsCount = 6,
  anchorDate = new Date()
): MonthlyChartPoint[] {
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const points: MonthlyChartPoint[] = [];
  const map = new Map<string, MonthlyChartPoint>();

  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = `${monthNames[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(-2)}`;
    const pt: MonthlyChartPoint = {
      monthKey: key,
      label,
      revenueKobo: 0,
      cogsKobo: 0,
      opexKobo: 0,
      netProfitKobo: 0,
    };
    points.push(pt);
    map.set(key, pt);
  }

  for (const inv of input.invoices) {
    const key = String(inv.date_of_supply || '').slice(0, 7);
    const pt = map.get(key);
    if (pt) pt.revenueKobo += Number(inv.subtotal_kobo || 0);
  }
  for (const cn of input.creditNotes) {
    const key = String(cn.issued_at || '').slice(0, 7);
    const pt = map.get(key);
    if (pt) pt.revenueKobo = Math.max(0, pt.revenueKobo - Number(cn.subtotal_reversal_kobo || 0));
  }
  for (const u of input.soldUnits) {
    if (!u.dispatched_at) continue;
    const key = String(u.dispatched_at).slice(0, 7);
    const pt = map.get(key);
    if (pt) {
      pt.cogsKobo += Math.max(
        0,
        Number(u.landed_cost_kobo || u.estimated_landed_cost_kobo || 0) +
          Number(u.repair_cost_kobo || 0) +
          Number(u.warranty_replacement_cost_kobo || 0) +
          Number(u.cogs_variance_kobo || 0)
      );
    }
  }
  for (const e of input.expenses) {
    if (e.status !== 'posted') continue;
    const key = String(e.expense_date || '').slice(0, 7);
    const pt = map.get(key);
    if (pt) {
      pt.opexKobo += e.is_vat_claimable
        ? Number(e.net_amount_kobo || 0)
        : Number(e.total_amount_kobo || 0);
    }
  }

  for (const pt of points) {
    pt.netProfitKobo = pt.revenueKobo - pt.cogsKobo - pt.opexKobo;
  }

  return points;
}

export function formatCompactNaira(kobo: number): string {
  const naira = kobo / 100;
  const abs = Math.abs(naira);
  const sign = naira < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}NGN ${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}NGN ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}NGN ${(abs / 1_000).toFixed(1)}k`;
  return `${sign}NGN ${Math.round(abs).toLocaleString('en-NG')}`;
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    return str.includes(',') || str.includes('"') || str.includes('\n')
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
