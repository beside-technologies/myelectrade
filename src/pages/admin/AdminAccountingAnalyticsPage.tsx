import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Download,
  Landmark,
  Plus,
  ReceiptText,
  Send,
  TrendingUp,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../../lib/money.ts';
import {
  buildMonthlyPerformanceSeries,
  calculateWht2025Kobo,
  computeInventoryAging,
  computeNta2025VatSummary,
  computePeriodDeltaPct,
  computeProfitAndLoss,
  computeWeightedCashForecast,
  downloadCsvFile,
  EXPENSE_CATEGORY_LABELS,
  WHT_CATEGORY_LABELS,
  type ExpenseCategory,
  type ExpenseMetricRow,
  type WhtCategory,
} from '../../lib/accounting.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  LABEL_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TabBar,
} from '../../components/ui/FormControls.tsx';
import {
  AgingBucketsChart,
  HorizontalShareBars,
  MonthlyPerformanceChart,
} from '../../components/analytics/FinanceCharts.tsx';

type PeriodFilter = '30d' | '90d' | 'ytd' | 'all';

function getPeriodWindow(period: PeriodFilter): {
  startMs: number | null;
  prevStartMs: number | null;
  prevEndMs: number | null;
} {
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  if (period === 'all') return { startMs: null, prevStartMs: null, prevEndMs: null };
  if (period === 'ytd') {
    const now = new Date();
    const startMs = Date.UTC(now.getUTCFullYear(), 0, 1);
    const prevStartMs = Date.UTC(now.getUTCFullYear() - 1, 0, 1);
    const prevEndMs = prevStartMs + (nowMs - startMs);
    return { startMs, prevStartMs, prevEndMs };
  }
  const spanMs = (period === '30d' ? 30 : 90) * dayMs;
  const startMs = nowMs - spanMs;
  return { startMs, prevStartMs: startMs - spanMs, prevEndMs: startMs };
}

function formatDeltaBadge(delta: number | null): string | null {
  if (delta === null || !Number.isFinite(delta)) return null;
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}% vs prior`;
}

export const AdminAccountingAnalyticsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canReadPnl = hasPermission('finance:cogs_pnl:read');
  const canWritePnl = hasPermission('finance:cogs_pnl:write');
  const canReadInvoices = hasPermission('finance:invoice:read');
  const canReadAp = hasPermission('finance:ap:read');
  const canWriteAp = hasPermission('finance:ap:write');
  const canReadOrders = hasPermission('orders:order:read');

  const [activeTab, setActiveTab] = useState<
    'pnl' | 'tax' | 'expenses' | 'requests' | 'inventory' | 'ap' | 'commercial'
  >(canReadPnl ? 'pnl' : canReadInvoices ? 'tax' : canReadOrders ? 'commercial' : 'requests');
  const [period, setPeriod] = useState<PeriodFilter>('90d');

  // Direct Operating Expense Form (Finance / Owner)
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expWarehouseId, setExpWarehouseId] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('rent_warehouse');
  const [expVendor, setExpVendor] = useState('');
  const [expVendorTin, setExpVendorTin] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expNetNaira, setExpNetNaira] = useState('');
  const [expVatNaira, setExpVatNaira] = useState('0');
  const [expVatClaimable, setExpVatClaimable] = useState(true);
  const [expWhtCat, setExpWhtCat] = useState<WhtCategory>('none');
  const [expResident, setExpResident] = useState(true);
  const [expMethod, setExpMethod] = useState<'bank_transfer' | 'cash' | 'card'>('bank_transfer');
  const [expRef, setExpRef] = useState('');
  const [savingExp, setSavingExp] = useState(false);

  // WHT Remittance input by expense id
  const [whtRefByExpId, setWhtRefByExpId] = useState<Record<string, string>>({});

  // Staff Hub Expense Request Form (Any Active Staff)
  const [reqTitle, setReqTitle] = useState('');
  const [reqWarehouseId, setReqWarehouseId] = useState('');
  const [reqCategory, setReqCategory] = useState<ExpenseCategory>('power_diesel');
  const [reqVendor, setReqVendor] = useState('');
  const [reqVendorTin, setReqVendorTin] = useState('');
  const [reqPayoutMethod, setReqPayoutMethod] = useState<'direct_vendor_pay' | 'staff_reimbursement'>('direct_vendor_pay');
  const [reqBank, setReqBank] = useState('');
  const [reqAcctNo, setReqAcctNo] = useState('');
  const [reqAcctName, setReqAcctName] = useState('');
  const [reqNetNaira, setReqNetNaira] = useState('');
  const [reqVatNaira, setReqVatNaira] = useState('0');
  const [reqWhtCat, setReqWhtCat] = useState<WhtCategory>('none');
  const [reqDesc, setReqDesc] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [payoutRefByReqId, setPayoutRefByReqId] = useState<Record<string, string>>({});
  const [noteByReqId, setNoteByReqId] = useState<Record<string, string>>({});

  // Supplier Wire Payment Form
  const [apSupplierId, setApSupplierId] = useState('');
  const [apCurrency, setApCurrency] = useState<'USD' | 'CNY' | 'AED' | 'GBP' | 'NGN'>('USD');
  const [apForeignAmt, setApForeignAmt] = useState('');
  const [apFxRate, setApFxRate] = useState('1600');
  const [apNairaAmt, setApNairaAmt] = useState('');
  const [apWireRef, setApWireRef] = useState('');
  const [savingAp, setSavingAp] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-accounting-analytics'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return null;

      const [
        invRes,
        cnRes,
        unitProfRes,
        opexRes,
        expReqRes,
        invHubRes,
        liveUnitsRes,
        ordersRes,
        paySubRes,
        supRes,
        supPayRes,
        rmaRes,
        whRes,
      ] = await Promise.all([
        canReadInvoices
          ? supabase
              .from('invoices')
              .select('id, invoice_number, buyer_legal_name, date_of_supply, subtotal_kobo, vat_kobo, total_kobo, nrs_status')
              .order('date_of_supply', { ascending: false })
              .limit(600)
          : Promise.resolve({ data: [] }),
        canReadInvoices
          ? supabase
              .from('fiscal_credit_notes')
              .select('id, credit_note_number, subtotal_reversal_kobo, vat_reversal_kobo, total_reversal_kobo, issued_at')
              .order('issued_at', { ascending: false })
              .limit(200)
          : Promise.resolve({ data: [] }),
        canReadPnl
          ? supabase
              .from('v_unit_profitability')
              .select('unit_id, status, dispatched_at, landed_cost_kobo, estimated_landed_cost_kobo, repair_cost_kobo, warranty_replacement_cost_kobo, cogs_variance_kobo')
              .in('status', ['dispatched', 'warranty_swapped', 'warranty_credited'])
              .limit(1000)
          : Promise.resolve({ data: [] }),
        canReadPnl
          ? supabase
              .from('operating_expenses')
              .select('id, expense_number, expense_date, warehouse_id, category, vendor_name, vendor_tin, description, net_amount_kobo, input_vat_kobo, total_amount_kobo, is_vat_claimable, wht_category, wht_rate_bps, wht_amount_kobo, net_payable_to_vendor_kobo, is_wht_remitted, wht_remittance_ref, payment_method, reference_no, status, warehouses(code, name)')
              .order('expense_date', { ascending: false })
              .limit(300)
          : Promise.resolve({ data: [] }),
        supabase
          .from('expense_requests')
          .select('id, request_number, title, description, category, vendor_name, vendor_tin, vendor_bank_name, vendor_account_number, vendor_account_name, payout_method, net_amount_kobo, input_vat_kobo, wht_category, wht_rate_bps, wht_amount_kobo, net_payout_kobo, status, review_notes, payout_reference, created_at, requester:profiles!requester_user_id(full_name, email), warehouses(name)')
          .order('created_at', { ascending: false })
          .limit(100),
        canReadPnl
          ? supabase
              .from('v_inventory_valuation_by_hub')
              .select('warehouse_id, warehouse_code, warehouse_name, city, state, unit_count, total_cost_kobo, age_0_30_units, age_31_60_units, age_61_90_units, age_90_plus_units, age_90_plus_cost_kobo')
          : Promise.resolve({ data: [] }),
        canReadPnl
          ? supabase
              .from('serialized_units')
              .select('id, warehouse_id, received_at, status, serialized_unit_costs(landed_cost_kobo, estimated_landed_cost_kobo)')
              .in('status', ['available', 'intake_qa'])
              .limit(1000)
          : Promise.resolve({ data: [] }),
        canReadOrders
          ? supabase
              .from('orders')
              .select('id, order_number, buyer_user_id, total_kobo, paid_kobo, status, created_at, buyer:profiles!buyer_user_id(full_name, email), order_items(title_snapshot, sku_snapshot, qty, line_total_kobo)')
              .order('created_at', { ascending: false })
              .limit(500)
          : Promise.resolve({ data: [] }),
        canReadInvoices
          ? supabase
              .from('payment_submissions')
              .select('id, amount_kobo, status, created_at, payment_accounts(bank_name, account_number)')
              .eq('status', 'confirmed')
              .limit(500)
          : Promise.resolve({ data: [] }),
        canReadAp || canReadPnl
          ? supabase.from('suppliers').select('id, supplier_code, display_alias, country, default_currency').order('display_alias')
          : Promise.resolve({ data: [] }),
        canReadAp
          ? supabase
              .from('supplier_payments')
              .select('id, supplier_id, currency, amount_foreign_minor, amount_ngn_kobo, realized_fx_rate, wire_reference, paid_at, suppliers(display_alias, supplier_code)')
              .order('paid_at', { ascending: false })
              .limit(200)
          : Promise.resolve({ data: [] }),
        canReadOrders
          ? supabase.from('warranty_claims').select('id, status, created_at').limit(300)
          : Promise.resolve({ data: [] }),
        supabase.from('warehouses').select('id, code, name, city').eq('is_active', true).order('code'),
      ]);

      return {
        invoices: invRes.data ?? [],
        creditNotes: cnRes.data ?? [],
        soldUnits: unitProfRes.data ?? [],
        expenses: (opexRes.data ?? []) as unknown as Array<
          ExpenseMetricRow & {
            payment_method: string;
            reference_no: string | null;
            warehouses: { code: string; name: string } | Array<{ code: string; name: string }> | null;
          }
        >,
        expenseRequests: expReqRes.data ?? [],
        hubValuation: invHubRes.data ?? [],
        liveUnits: liveUnitsRes.data ?? [],
        orders: ordersRes.data ?? [],
        confirmedPayments: paySubRes.data ?? [],
        suppliers: supRes.data ?? [],
        supplierPayments: supPayRes.data ?? [],
        rmas: rmaRes.data ?? [],
        warehouses: whRes.data ?? [],
      };
    },
  });

  const periodWindow = useMemo(() => getPeriodWindow(period), [period]);

  const { current: filteredData, previous: prevData } = useMemo(() => {
    const inRange = (iso: string | null | undefined, minMs: number | null, maxMs: number | null) => {
      if (minMs === null) return true;
      if (!iso) return false;
      const t = new Date(iso).getTime();
      if (t < minMs) return false;
      if (maxMs !== null && t >= maxMs) return false;
      return true;
    };

    const slice = (minMs: number | null, maxMs: number | null) => ({
      invoices: (data?.invoices ?? []).filter((i: { date_of_supply: string }) => inRange(i.date_of_supply, minMs, maxMs)),
      creditNotes: (data?.creditNotes ?? []).filter((c: { issued_at: string }) => inRange(c.issued_at, minMs, maxMs)),
      soldUnits: (data?.soldUnits ?? []).filter((u: { dispatched_at: string | null }) => inRange(u.dispatched_at, minMs, maxMs)),
      expenses: (data?.expenses ?? []).filter((e) => inRange(e.expense_date, minMs, maxMs)),
      orders: (data?.orders ?? []).filter((o: { created_at: string }) => inRange(o.created_at, minMs, maxMs)),
      confirmedPayments: (data?.confirmedPayments ?? []).filter((p: { created_at: string }) => inRange(p.created_at, minMs, maxMs)),
    });

    return {
      current: slice(periodWindow.startMs, null),
      previous:
        periodWindow.prevStartMs !== null
          ? slice(periodWindow.prevStartMs, periodWindow.prevEndMs)
          : null,
    };
  }, [data, periodWindow]);

  const pnl = useMemo(
    () =>
      computeProfitAndLoss({
        invoices: filteredData.invoices,
        creditNotes: filteredData.creditNotes,
        soldUnits: filteredData.soldUnits,
        expenses: filteredData.expenses,
      }),
    [filteredData]
  );

  const prevPnl = useMemo(
    () =>
      prevData
        ? computeProfitAndLoss({
            invoices: prevData.invoices,
            creditNotes: prevData.creditNotes,
            soldUnits: prevData.soldUnits,
            expenses: prevData.expenses,
          })
        : null,
    [prevData]
  );

  const vatSummary = useMemo(
    () =>
      computeNta2025VatSummary({
        invoices: filteredData.invoices,
        creditNotes: filteredData.creditNotes,
        expenses: filteredData.expenses,
      }),
    [filteredData]
  );

  const whtSummary = useMemo(() => {
    const withWht = filteredData.expenses.filter(
      (e) => e.status === 'posted' && Number(e.wht_amount_kobo || 0) > 0
    );
    const totalDeductedKobo = withWht.reduce((s, e) => s + Number(e.wht_amount_kobo || 0), 0);
    const unremitted = withWht.filter((e) => !e.is_wht_remitted);
    const unremittedKobo = unremitted.reduce((s, e) => s + Number(e.wht_amount_kobo || 0), 0);
    return {
      entries: withWht,
      totalDeductedKobo,
      unremittedKobo,
      remittedKobo: totalDeductedKobo - unremittedKobo,
      unremittedCount: unremitted.length,
    };
  }, [filteredData.expenses]);

  const monthlySeries = useMemo(
    () =>
      buildMonthlyPerformanceSeries({
        invoices: data?.invoices ?? [],
        creditNotes: data?.creditNotes ?? [],
        soldUnits: data?.soldUnits ?? [],
        expenses: data?.expenses ?? [],
      }),
    [data]
  );

  const agingBuckets = useMemo(() => {
    const units = (data?.liveUnits ?? []).map((u: Record<string, unknown>) => {
      const costRaw = u.serialized_unit_costs as
        | { landed_cost_kobo?: number; estimated_landed_cost_kobo?: number }
        | Array<{ landed_cost_kobo?: number; estimated_landed_cost_kobo?: number }>
        | null;
      const costObj = Array.isArray(costRaw) ? costRaw[0] : costRaw;
      return {
        received_at: String(u.received_at),
        warehouse_id: String(u.warehouse_id),
        cost_kobo: Number(costObj?.landed_cost_kobo || costObj?.estimated_landed_cost_kobo || 0),
      };
    });
    return computeInventoryAging(units);
  }, [data?.liveUnits]);

  const cashMetrics = useMemo(() => {
    const bankMap = new Map<string, number>();
    let totalCollectedKobo = 0;
    for (const p of filteredData.confirmedPayments as Array<Record<string, unknown>>) {
      const amt = Number(p.amount_kobo || 0);
      totalCollectedKobo += amt;
      const accRaw = p.payment_accounts as
        | { bank_name?: string; account_number?: string }
        | Array<{ bank_name?: string; account_number?: string }>
        | null;
      const acc = Array.isArray(accRaw) ? accRaw[0] : accRaw;
      const label = acc?.bank_name ? `${acc.bank_name} (${acc.account_number || ''})` : 'Corporate Bank Settlement';
      bankMap.set(label, (bankMap.get(label) ?? 0) + amt);
    }

    const prevCollectedKobo = prevData
      ? (prevData.confirmedPayments as Array<Record<string, unknown>>).reduce(
          (s, p) => s + Number(p.amount_kobo || 0),
          0
        )
      : 0;

    const forecast = computeWeightedCashForecast(
      (data?.orders ?? []) as Array<{ status: string; total_kobo: number; paid_kobo: number }>
    );

    const activeOrdersInPeriod = (filteredData.orders as Array<Record<string, unknown>>).filter(
      (o) => !['cancelled', 'expired'].includes(String(o.status))
    );
    const totalOrderedKobo = activeOrdersInPeriod.reduce((s, o) => s + Number(o.total_kobo || 0), 0);
    const collectionRatePct = totalOrderedKobo > 0 ? Math.min(100, (totalCollectedKobo / totalOrderedKobo) * 100) : 0;
    const avgOrderValueKobo =
      activeOrdersInPeriod.length > 0 ? Math.round(totalOrderedKobo / activeOrdersInPeriod.length) : 0;

    return {
      totalCollectedKobo,
      collectedDeltaPct: prevData ? computePeriodDeltaPct(totalCollectedKobo, prevCollectedKobo) : null,
      collectionRatePct,
      avgOrderValueKobo,
      forecast,
      byBank: Array.from(bankMap.entries()).map(([label, valueKobo]) => ({
        key: label,
        label,
        valueKobo,
      })),
    };
  }, [filteredData.confirmedPayments, filteredData.orders, prevData, data?.orders]);

  const liveExpWhtPreview = useMemo(
    () =>
      calculateWht2025Kobo({
        netAmountKobo: nairaInputToKobo(expNetNaira || '0'),
        inputVatKobo: nairaInputToKobo(expVatNaira || '0'),
        whtCategory: expWhtCat,
        hasVendorTin: expVendorTin.trim().length > 0,
        isResident: expResident,
      }),
    [expNetNaira, expVatNaira, expWhtCat, expVendorTin, expResident]
  );

  const liveReqWhtPreview = useMemo(
    () =>
      calculateWht2025Kobo({
        netAmountKobo: nairaInputToKobo(reqNetNaira || '0'),
        inputVatKobo: nairaInputToKobo(reqVatNaira || '0'),
        whtCategory: reqPayoutMethod === 'staff_reimbursement' ? 'none' : reqWhtCat,
        hasVendorTin: reqVendorTin.trim().length > 0,
        isResident: true,
      }),
    [reqNetNaira, reqVatNaira, reqPayoutMethod, reqWhtCat, reqVendorTin]
  );

  const expenseByCategory = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const e of filteredData.expenses) {
      if (e.status !== 'posted') continue;
      map.set(e.category, (map.get(e.category) ?? 0) + Number(e.total_amount_kobo || 0));
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, valueKobo]) => ({
        key: cat,
        label: EXPENSE_CATEGORY_LABELS[cat] || cat,
        valueKobo,
      }));
  }, [filteredData.expenses]);

  const commercialInsights = useMemo(() => {
    const modelMap = new Map<string, { units: number; revenueKobo: number }>();
    const buyerMap = new Map<string, { name: string; email: string; orders: number; spendKobo: number }>();

    for (const o of filteredData.orders as Array<Record<string, unknown>>) {
      if (['cancelled', 'expired'].includes(String(o.status))) continue;
      const buyerRaw = o.buyer as
        | { full_name?: string; email?: string }
        | Array<{ full_name?: string; email?: string }>
        | null;
      const buyer = Array.isArray(buyerRaw) ? buyerRaw[0] : buyerRaw;
      const bKey = String(o.buyer_user_id);
      const prevB = buyerMap.get(bKey) ?? {
        name: buyer?.full_name || buyer?.email || 'Buyer',
        email: buyer?.email || '',
        orders: 0,
        spendKobo: 0,
      };
      prevB.orders += 1;
      prevB.spendKobo += Number(o.total_kobo || 0);
      buyerMap.set(bKey, prevB);

      const items = (o.order_items as Array<{ title_snapshot: string; qty: number; line_total_kobo: number }>) ?? [];
      for (const it of items) {
        const cur = modelMap.get(it.title_snapshot) ?? { units: 0, revenueKobo: 0 };
        cur.units += Number(it.qty || 0);
        cur.revenueKobo += Number(it.line_total_kobo || 0);
        modelMap.set(it.title_snapshot, cur);
      }
    }

    const topModels = Array.from(modelMap.entries())
      .sort((a, b) => b[1].revenueKobo - a[1].revenueKobo)
      .slice(0, 8)
      .map(([label, v]) => ({ key: label, label, sublabel: `${v.units} units`, valueKobo: v.revenueKobo }));

    const topBuyers = Array.from(buyerMap.entries())
      .sort((a, b) => b[1].spendKobo - a[1].spendKobo)
      .slice(0, 8)
      .map(([key, b]) => ({
        key,
        label: b.name,
        sublabel: `${b.orders} order${b.orders === 1 ? '' : 's'}`,
        valueKobo: b.spendKobo,
      }));

    const totalRmas = (data?.rmas ?? []).length;
    const approvedRmas = (data?.rmas ?? []).filter((r: { status: string }) =>
      ['approved_swap', 'replacement_dispatched', 'approved_credit', 'credit_issued'].includes(r.status)
    ).length;

    return { topModels, topBuyers, totalRmas, approvedRmas };
  }, [filteredData.orders, data?.rmas]);

  const handleAutoVat = () => {
    const netKobo = nairaInputToKobo(expNetNaira);
    if (netKobo <= 0) return;
    setExpVatNaira((Math.round((netKobo * 75) / 1000) / 100).toFixed(2));
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setSavingExp(true);
    setMsg(null);
    setErrMsg(null);

    const { data: res, error } = await supabase.rpc('record_operating_expense', {
      p_expense_date: expDate,
      p_warehouse_id: expWarehouseId || null,
      p_category: expCategory,
      p_vendor_name: expVendor.trim(),
      p_vendor_tin: expVendorTin.trim() || null,
      p_description: expDesc.trim(),
      p_net_amount_kobo: nairaInputToKobo(expNetNaira),
      p_input_vat_kobo: nairaInputToKobo(expVatNaira || '0'),
      p_is_vat_claimable: expVatClaimable,
      p_payment_method: expMethod,
      p_reference_no: expRef.trim() || null,
      p_wht_category: expWhtCat,
      p_is_vendor_resident: expResident,
    });
    setSavingExp(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      const payload = res as { expense_number?: string; wht_amount_kobo?: number } | null;
      setExpVendor('');
      setExpVendorTin('');
      setExpDesc('');
      setExpNetNaira('');
      setExpVatNaira('0');
      setExpWhtCat('none');
      setExpRef('');
      setMsg(
        `Expense ${payload?.expense_number || ''} posted${
          payload?.wht_amount_kobo ? ` with ${formatNairaFromKobo(payload.wht_amount_kobo)} WHT deducted` : ''
        }.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleMarkWhtRemitted = async (expenseId: string) => {
    const supabase = getSupabaseClient();
    const ref = (whtRefByExpId[expenseId] ?? '').trim();
    if (!supabase || ref.length < 3) {
      setErrMsg('Enter the NRS/LIRS WHT remittance receipt reference first.');
      return;
    }
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.rpc('mark_wht_remitted', {
      p_expense_id: expenseId,
      p_remittance_ref: ref,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg('WHT deduction marked remitted to tax authority.');
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleSubmitExpenseRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setSubmittingReq(true);
    setMsg(null);
    setErrMsg(null);

    const { data: res, error } = await supabase.rpc('submit_expense_request', {
      p_warehouse_id: reqWarehouseId || null,
      p_category: reqCategory,
      p_title: reqTitle.trim(),
      p_description: reqDesc.trim(),
      p_vendor_name: reqVendor.trim(),
      p_vendor_tin: reqVendorTin.trim() || null,
      p_vendor_bank_name: reqBank.trim() || null,
      p_vendor_account_number: reqAcctNo.trim() || null,
      p_vendor_account_name: reqAcctName.trim() || null,
      p_payout_method: reqPayoutMethod,
      p_net_amount_kobo: nairaInputToKobo(reqNetNaira),
      p_input_vat_kobo: nairaInputToKobo(reqVatNaira || '0'),
      p_is_vat_claimable: true,
      p_wht_category: reqPayoutMethod === 'staff_reimbursement' ? 'none' : reqWhtCat,
      p_is_vendor_resident: true,
    });
    setSubmittingReq(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      const payload = res as { request_number?: string } | null;
      setReqTitle('');
      setReqDesc('');
      setReqVendor('');
      setReqVendorTin('');
      setReqBank('');
      setReqAcctNo('');
      setReqAcctName('');
      setReqNetNaira('');
      setReqVatNaira('0');
      setMsg(`Expense request ${payload?.request_number || ''} submitted to Finance for approval.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleReviewExpenseRequest = async (
    requestId: string,
    action: 'approve' | 'reject' | 'mark_paid'
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { data: res, error } = await supabase.rpc('review_expense_request', {
      p_request_id: requestId,
      p_action: action,
      p_notes: (noteByReqId[requestId] ?? '').trim() || null,
      p_payout_reference: (payoutRefByReqId[requestId] ?? '').trim() || null,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      const payload = res as { request_number?: string; posted_expense_number?: string } | null;
      setMsg(
        action === 'mark_paid'
          ? `Request ${payload?.request_number || ''} paid and automatically posted to OPEX as ${payload?.posted_expense_number || 'expense'}.`
          : `Request ${payload?.request_number || ''} marked ${action === 'approve' ? 'approved' : 'declined'}.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleVoidExpense = async (expenseId: string, expenseNumber?: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.rpc('void_operating_expense', {
      p_expense_id: expenseId,
      p_reason: `Voided ${expenseNumber || 'expense'} from Accounting Desk`,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(`Expense ${expenseNumber || ''} marked Void and excluded from P&L and tax totals.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleRecordSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !apSupplierId) return;
    setSavingAp(true);
    setMsg(null);
    setErrMsg(null);

    const foreignMinor = Math.round((parseFloat(apForeignAmt.replace(/,/g, '')) || 0) * 100);
    const fx = parseFloat(apFxRate.replace(/,/g, '')) || 1;
    const ngnKobo = apNairaAmt.trim() ? nairaInputToKobo(apNairaAmt) : Math.round(foreignMinor * fx);

    const { error } = await supabase.rpc('record_supplier_payment', {
      p_supplier_id: apSupplierId,
      p_currency: apCurrency,
      p_amount_foreign_minor: foreignMinor,
      p_amount_ngn_kobo: ngnKobo,
      p_realized_fx_rate: fx,
      p_wire_reference: apWireRef.trim(),
    });
    setSavingAp(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      setApForeignAmt('');
      setApNairaAmt('');
      setApWireRef('');
      setMsg('Supplier wire payment recorded in Accounts Payable subledger.');
      await queryClient.invalidateQueries({ queryKey: ['admin-accounting-analytics'] });
    }
  };

  const handleExportPnlCsv = () => {
    downloadCsvFile(
      `myelectrade_pnl_${period}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Line Item', 'Amount (NGN)'],
      [
        ['Gross Invoiced Sales (Excl. VAT)', (pnl.grossSalesKobo / 100).toFixed(2)],
        ['Less: VAT Credit Notes (Net)', (-pnl.creditNotesNetKobo / 100).toFixed(2)],
        ['Net Revenue', (pnl.netRevenueKobo / 100).toFixed(2)],
        ['Less: Specific-ID Cost of Goods Sold (COGS)', (-pnl.specificIdCogsKobo / 100).toFixed(2)],
        ['Gross Profit', (pnl.grossProfitKobo / 100).toFixed(2)],
        ['Gross Margin %', `${pnl.grossMarginPct.toFixed(2)}%`],
        ['Less: Operating Expenses (OPEX)', (-pnl.operatingExpensesKobo / 100).toFixed(2)],
        ['Net Operating Profit', (pnl.netOperatingProfitKobo / 100).toFixed(2)],
        ['Net Margin %', `${pnl.netMarginPct.toFixed(2)}%`],
      ]
    );
  };

  const handleExportWhtCsv = () => {
    downloadCsvFile(
      `myelectrade_wht2025_schedule_${period}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Expense #', 'Date', 'Vendor', 'Vendor TIN', 'WHT Category', 'Rate %', 'Gross Net (NGN)', 'WHT Deducted (NGN)', 'Remitted', 'Remittance Ref'],
      whtSummary.entries.map((e) => [
        e.expense_number || '',
        e.expense_date,
        e.vendor_name || '',
        e.vendor_tin || 'NO TIN (2x RATE)',
        e.wht_category || '',
        ((e.wht_rate_bps || 0) / 100).toFixed(1),
        (e.net_amount_kobo / 100).toFixed(2),
        ((e.wht_amount_kobo || 0) / 100).toFixed(2),
        e.is_wht_remitted ? 'Yes' : 'Pending',
        e.wht_remittance_ref || '',
      ])
    );
  };

  const handleExportVatReturnCsv = () => {
    downloadCsvFile(
      `myelectrade_nta2025_vat_return_${period}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['VAT Component', 'Amount (NGN)'],
      [
        ['Gross Output VAT Collected (7.5%)', (vatSummary.grossOutputVatKobo / 100).toFixed(2)],
        ['Less: VAT Credit Note Reversals', (-vatSummary.creditNoteVatReversalKobo / 100).toFixed(2)],
        ['Net Output VAT', (vatSummary.netOutputVatKobo / 100).toFixed(2)],
        ['Less: Allowable Input VAT Credits (NTA 2025 Sec. 156)', (-vatSummary.claimableInputVatKobo / 100).toFixed(2)],
        ['Non-Claimable Input VAT (Expensed in OPEX)', (vatSummary.nonClaimableInputVatKobo / 100).toFixed(2)],
        [
          vatSummary.isCarryForwardCredit ? 'Input VAT Carry-Forward Credit' : 'Net VAT Payable to NRS',
          (Math.abs(vatSummary.netVatPayableKobo) / 100).toFixed(2),
        ],
      ]
    );
  };

  const handleExportExpensesCsv = () => {
    downloadCsvFile(
      `myelectrade_expenses_${period}_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Expense #', 'Date', 'Category', 'Vendor', 'Vendor TIN', 'Description', 'Net (NGN)', 'Input VAT (NGN)', 'WHT (NGN)', 'Net Paid (NGN)', 'Status'],
      filteredData.expenses.map((e) => [
        e.expense_number || '',
        e.expense_date,
        EXPENSE_CATEGORY_LABELS[e.category] || e.category,
        e.vendor_name || '',
        e.vendor_tin || '',
        e.description || '',
        (e.net_amount_kobo / 100).toFixed(2),
        (e.input_vat_kobo / 100).toFixed(2),
        ((e.wht_amount_kobo || 0) / 100).toFixed(2),
        ((e.net_payable_to_vendor_kobo ?? e.total_amount_kobo) / 100).toFixed(2),
        e.status,
      ])
    );
  };

  const pendingReqCount = (data?.expenseRequests ?? []).filter(
    (r: { status: string }) => r.status === 'pending' || r.status === 'approved'
  ).length;

  const tabs = [
    ...(canReadPnl ? [{ id: 'pnl', label: 'P&L & Forecast' }] : []),
    ...(canReadInvoices ? [{ id: 'tax', label: 'VAT & WHT 2025', badge: whtSummary.unremittedCount }] : []),
    ...(canReadPnl ? [{ id: 'expenses', label: 'OPEX Ledger', badge: filteredData.expenses.filter((e) => e.status === 'posted').length }] : []),
    { id: 'requests', label: 'Expense Requests', badge: pendingReqCount },
    ...(canReadPnl ? [{ id: 'inventory', label: 'Inventory Aging' }] : []),
    ...(canReadAp ? [{ id: 'ap', label: 'Supplier AP & FX', badge: data?.supplierPayments.length ?? 0 }] : []),
    ...(canReadOrders ? [{ id: 'commercial', label: 'Sales & Buyers' }] : []),
  ];

  const effectiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'requests');
  const revDeltaLabel = formatDeltaBadge(
    prevPnl ? computePeriodDeltaPct(pnl.netRevenueKobo, prevPnl.netRevenueKobo) : null
  );
  const netProfitDeltaLabel = formatDeltaBadge(
    prevPnl ? computePeriodDeltaPct(pnl.netOperatingProfitKobo, prevPnl.netOperatingProfitKobo) : null
  );
  const colDeltaLabel = formatDeltaBadge(cashMetrics.collectedDeltaPct);

  const totalInventoryValueKobo = (data?.hubValuation ?? []).reduce(
    (sum: number, h: { total_cost_kobo: number }) => sum + Number(h.total_cost_kobo || 0),
    0
  );
  const totalInventoryUnits = (data?.hubValuation ?? []).reduce(
    (sum: number, h: { unit_count: number }) => sum + Number(h.unit_count || 0),
    0
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Accounting & Financial Analytics"
        subtitle="Specific-ID Profit & Loss, period deltas, weighted cashflow forecast, NTA 2025 VAT & WHT remittance, and hub expense approvals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Reporting period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as PeriodFilter)}
              className={`${SELECT_CLASS} w-36`}
            >
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="ytd">Year to Date</option>
              <option value="all">All Time</option>
            </select>
            {canReadPnl && (
              <Button variant="secondary" size="sm" onClick={handleExportPnlCsv}>
                <Download className="h-4 w-4" />
                <span>Export P&amp;L CSV</span>
              </Button>
            )}
          </div>
        }
      />

      <TabBar
        activeId={effectiveTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={tabs}
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      {/* 1. P&L, PERIOD DELTAS & WEIGHTED CASH FORECAST */}
      {effectiveTab === 'pnl' && canReadPnl && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Net Revenue (Excl. VAT)</span>
                <TrendingUp className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                {formatNairaFromKobo(pnl.netRevenueKobo)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span>{filteredData.invoices.length} invoices</span>
                {revDeltaLabel && <StatusBadge tone="info">{revDeltaLabel}</StatusBadge>}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Gross Profit (Specific-ID)</span>
                <Calculator className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                {formatNairaFromKobo(pnl.grossProfitKobo)}
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <StatusBadge tone={pnl.grossMarginPct >= 10 ? 'success' : 'warning'}>
                  {pnl.grossMarginPct.toFixed(1)}% Gross Margin
                </StatusBadge>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Operating Expenses (OPEX)</span>
                <ReceiptText className="h-4 w-4 text-ink-muted" />
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                {formatNairaFromKobo(pnl.operatingExpensesKobo)}
              </div>
              <div className="mt-1.5 text-xs text-ink-muted">
                AOV: {formatNairaFromKobo(cashMetrics.avgOrderValueKobo)} · Collection: {cashMetrics.collectionRatePct.toFixed(0)}%
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Net Operating Profit</span>
                <Wallet className="h-4 w-4 text-accent" />
              </div>
              <div
                className={`mt-2 font-mono-tabular text-xl font-bold ${
                  pnl.netOperatingProfitKobo < 0 ? 'text-red-600' : 'text-accent'
                }`}
              >
                {formatNairaFromKobo(pnl.netOperatingProfitKobo)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <span>{pnl.netMarginPct.toFixed(1)}% Net Margin</span>
                {netProfitDeltaLabel && <StatusBadge tone="info">{netProfitDeltaLabel}</StatusBadge>}
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <SectionCard
                title="6-Month Financial Performance"
                description="Monthly Net Revenue vs Combined Costs (Specific-ID COGS + OPEX) vs Net Profit."
              >
                <MonthlyPerformanceChart points={monthlySeries} />
              </SectionCard>
            </div>

            <div className="lg:col-span-5">
              <SectionCard
                title="Cashflow & Weighted Pipeline Forecast"
                description="Confirmed bank collections plus probability-weighted expected inflow from open orders (60% on partial/review, 15% on awaiting payment)."
              >
                <div className="grid grid-cols-2 gap-3 border-b border-line pb-4">
                  <div className="rounded-lg border border-line bg-surface-soft p-3">
                    <div className="text-[11px] text-ink-muted">Cash Collected</div>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-accent">
                      {formatNairaFromKobo(cashMetrics.totalCollectedKobo)}
                    </div>
                    {colDeltaLabel && (
                      <div className="mt-0.5 text-[10px] font-semibold text-ink-muted">{colDeltaLabel}</div>
                    )}
                  </div>
                  <div className="rounded-lg border border-line bg-surface-soft p-3">
                    <div className="text-[11px] text-ink-muted">Weighted Expected Inflow</div>
                    <div className="mt-1 font-mono-tabular text-sm font-bold text-ink">
                      {formatNairaFromKobo(cashMetrics.forecast.weightedExpectedInflowKobo)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-ink-muted">
                      From {formatNairaFromKobo(cashMetrics.forecast.totalOpenPipelineKobo)} open balance
                    </div>
                  </div>
                </div>
                <div className="mt-4">
                  <HorizontalShareBars
                    items={cashMetrics.byBank}
                    emptyText="No confirmed bank transfers recorded in this period."
                  />
                </div>
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {/* 2. TAX DESK: NTA 2025 VAT & WHT 2025 REMITTANCE */}
      {effectiveTab === 'tax' && canReadInvoices && (
        <div className="space-y-6">
          <SectionCard
            title="Nigeria Tax Act 2025 VAT Position (Due 21st Monthly)"
            description="Output VAT (7.5% on invoices minus credit notes) offset by Allowable Input VAT Credits (NTA 2025 Section 156 across inventory, overheads, logistics, and fixed assets)."
            headerAction={
              <Button variant="secondary" size="sm" onClick={handleExportVatReturnCsv}>
                <Download className="h-4 w-4" />
                <span>Export NRS VAT CSV</span>
              </Button>
            }
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Net Output VAT Collected</div>
                <div className="mt-1.5 font-mono-tabular text-xl font-bold text-ink">
                  {formatNairaFromKobo(vatSummary.netOutputVatKobo)}
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  Gross: {formatNairaFromKobo(vatSummary.grossOutputVatKobo)} · Reversals:{' '}
                  {formatNairaFromKobo(vatSummary.creditNoteVatReversalKobo)}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Allowable Input VAT Credits</div>
                <div className="mt-1.5 font-mono-tabular text-xl font-bold text-accent">
                  -{formatNairaFromKobo(vatSummary.claimableInputVatKobo)}
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  Non-claimable VAT expensed: {formatNairaFromKobo(vatSummary.nonClaimableInputVatKobo)}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">
                  {vatSummary.isCarryForwardCredit ? 'Carry-Forward Input Credit' : 'Net VAT Payable to NRS'}
                </div>
                <div className="mt-1.5 font-mono-tabular text-xl font-bold text-ink">
                  {formatNairaFromKobo(Math.abs(vatSummary.netVatPayableKobo))}
                </div>
                <div className="mt-1 text-[11px] text-ink-muted">
                  {vatSummary.isCarryForwardCredit
                    ? 'Offsets next month or qualifies for NRS refund'
                    : 'Remit on TaxPro Max by the 21st'}
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Withholding Tax (WHT 2025 Regulations) Remittance Tracker"
            description="Tracks WHT deducted from vendor expenses (doubles automatically if vendor TIN is missing) and monitors NRS/LIRS remittance receipts."
            headerAction={
              <Button variant="secondary" size="sm" onClick={handleExportWhtCsv}>
                <Download className="h-4 w-4" />
                <span>Export WHT Schedule CSV</span>
              </Button>
            }
          >
            <div className="mb-5 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Total WHT Deducted</div>
                <div className="mt-1 font-mono-tabular text-lg font-bold text-ink">
                  {formatNairaFromKobo(whtSummary.totalDeductedKobo)}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-amber-700 dark:text-amber-400">Pending Remittance</div>
                <div className="mt-1 font-mono-tabular text-lg font-bold text-ink">
                  {formatNairaFromKobo(whtSummary.unremittedKobo)}
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-accent">Remitted to NRS / LIRS</div>
                <div className="mt-1 font-mono-tabular text-lg font-bold text-accent">
                  {formatNairaFromKobo(whtSummary.remittedKobo)}
                </div>
              </div>
            </div>

            {whtSummary.entries.length === 0 ? (
              <p className="text-sm text-ink-muted">No WHT deductions recorded in this period.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {whtSummary.entries.map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular font-semibold text-ink">{e.expense_number}</span>
                        <span className="font-semibold text-ink">{e.vendor_name}</span>
                        <StatusBadge tone={e.vendor_tin ? 'neutral' : 'warning'}>
                          {e.vendor_tin ? `TIN: ${e.vendor_tin}` : 'No TIN (2x Rate)'}
                        </StatusBadge>
                        <StatusBadge tone={e.is_wht_remitted ? 'success' : 'warning'}>
                          {e.is_wht_remitted ? `Remitted (${e.wht_remittance_ref})` : 'Pending Remittance'}
                        </StatusBadge>
                      </div>
                      <div className="mt-0.5 text-ink-muted">
                        {e.expense_date} · {((e.wht_rate_bps || 0) / 100).toFixed(1)}% WHT on{' '}
                        {formatNairaFromKobo(e.net_amount_kobo)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-sm font-bold text-ink">
                        {formatNairaFromKobo(e.wht_amount_kobo || 0)}
                      </span>
                      {canWritePnl && !e.is_wht_remitted && (
                        <>
                          <input
                            type="text"
                            value={whtRefByExpId[e.id] ?? ''}
                            onChange={(ev) =>
                              setWhtRefByExpId((prev) => ({ ...prev, [e.id]: ev.target.value }))
                            }
                            placeholder="TaxPro Max / LIRS Ref"
                            className="w-40 rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs font-mono-tabular"
                          />
                          <Button size="sm" onClick={() => void handleMarkWhtRemitted(e.id)}>
                            Mark Remitted
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 3. DIRECT OPERATING EXPENSES LEDGER (WITH LIVE WHT 2025 CALCULATOR) */}
      {effectiveTab === 'expenses' && canReadPnl && (
        <div className="space-y-6">
          {canWritePnl && (
            <SectionCard
              title="Record Operating Expense (Input VAT + WHT 2025)"
              description="Post direct vendor bills with automatic NTA 2025 Input VAT and Nigerian WHT 2025 deduction (doubles automatically if vendor TIN is missing)."
            >
              <form onSubmit={handleRecordExpense} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL_CLASS}>Expense Date</label>
                    <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Category</label>
                    <select value={expCategory} onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)} className={SELECT_CLASS}>
                      {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Warehouse Hub</label>
                    <select value={expWarehouseId} onChange={(e) => setExpWarehouseId(e.target.value)} className={SELECT_CLASS}>
                      <option value="">Company-Wide Overhead</option>
                      {(data?.warehouses ?? []).map((w: { id: string; name: string; city: string }) => (
                        <option key={w.id} value={w.id}>{w.name} ({w.city})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Payment Method</label>
                    <select value={expMethod} onChange={(e) => setExpMethod(e.target.value as typeof expMethod)} className={SELECT_CLASS}>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cash">Cash</option>
                      <option value="card">Corporate Card</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL_CLASS}>Vendor / Payee Name</label>
                    <input type="text" required value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="Prime Commercial Properties Ltd" className={INPUT_CLASS} />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Vendor TIN</label>
                    <input type="text" value={expVendorTin} onChange={(e) => setExpVendorTin(e.target.value)} placeholder="12345678-0001" className={`${INPUT_CLASS} font-mono-tabular`} />
                  </div>
                  <div className="lg:col-span-2">
                    <label className={LABEL_CLASS}>Description</label>
                    <input type="text" required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Warehouse rent, diesel delivery, logistics invoice..." className={INPUT_CLASS} />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL_CLASS}>Net Amount (NGN, Excl. VAT)</label>
                    <input type="text" required value={expNetNaira} onChange={(e) => setExpNetNaira(e.target.value)} placeholder="250000" className={`${INPUT_CLASS} font-mono-tabular`} />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Input VAT Paid (NGN)</label>
                    <div className="flex gap-1.5">
                      <input type="text" value={expVatNaira} onChange={(e) => setExpVatNaira(e.target.value)} placeholder="0" className={`${INPUT_CLASS} font-mono-tabular`} />
                      <Button type="button" variant="secondary" size="sm" onClick={handleAutoVat}>7.5%</Button>
                    </div>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>WHT 2025 Category</label>
                    <select value={expWhtCat} onChange={(e) => setExpWhtCat(e.target.value as WhtCategory)} className={SELECT_CLASS}>
                      {Object.entries(WHT_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Bank / Receipt Reference</label>
                    <input type="text" value={expRef} onChange={(e) => setExpRef(e.target.value)} placeholder="NIP / Invoice #" className={`${INPUT_CLASS} font-mono-tabular`} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-soft px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
                      <input type="checkbox" checked={expVatClaimable} onChange={(e) => setExpVatClaimable(e.target.checked)} />
                      <span>Claimable Input VAT</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
                      <input type="checkbox" checked={expResident} onChange={(e) => setExpResident(e.target.checked)} />
                      <span>Nigerian Resident Vendor</span>
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono-tabular">
                    {liveExpWhtPreview.whtAmountKobo > 0 && (
                      <span className={liveExpWhtPreview.noTinPenaltyApplied ? 'font-bold text-amber-600' : 'text-ink-muted'}>
                        WHT ({liveExpWhtPreview.ratePct.toFixed(1)}%
                        {liveExpWhtPreview.noTinPenaltyApplied ? ' No-TIN 2x' : ''}):{' '}
                        -{formatNairaFromKobo(liveExpWhtPreview.whtAmountKobo)}
                      </span>
                    )}
                    <span className="font-bold text-accent">
                      Net Transfer to Vendor: {formatNairaFromKobo(liveExpWhtPreview.netPayableToVendorKobo)}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="submit" loading={savingExp}>
                    <Plus className="h-4 w-4" />
                    <span>Post Expense to Ledger</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <SectionCard title="Spending by Category">
                <HorizontalShareBars items={expenseByCategory} emptyText="No posted expenses recorded in this period." />
              </SectionCard>
            </div>
            <div className="lg:col-span-7">
              <SectionCard
                title={`Expense Ledger (${filteredData.expenses.length})`}
                headerAction={
                  <Button variant="secondary" size="sm" onClick={handleExportExpensesCsv}>
                    <Download className="h-4 w-4" />
                    <span>Export CSV</span>
                  </Button>
                }
              >
                {filteredData.expenses.length === 0 ? (
                  <p className="text-sm text-ink-muted">No operating expenses posted in this period.</p>
                ) : (
                  <div className="max-h-96 divide-y divide-line overflow-y-auto text-xs">
                    {filteredData.expenses.map((e) => {
                      const wh = Array.isArray(e.warehouses) ? e.warehouses[0] : e.warehouses;
                      return (
                        <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-tabular font-semibold text-ink">{e.expense_number}</span>
                              <span className="font-semibold text-ink">{e.vendor_name}</span>
                              <StatusBadge tone={e.status === 'posted' ? 'neutral' : 'danger'}>
                                {e.status === 'posted' ? EXPENSE_CATEGORY_LABELS[e.category] || e.category : 'Voided'}
                              </StatusBadge>
                            </div>
                            <div className="mt-0.5 text-ink-muted">
                              {e.description} · {e.expense_date}
                              {wh?.name ? ` · ${wh.name}` : ''}
                              {Number(e.wht_amount_kobo || 0) > 0
                                ? ` · WHT: ${formatNairaFromKobo(Number(e.wht_amount_kobo))}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono-tabular font-bold text-ink">
                              {formatNairaFromKobo(e.total_amount_kobo)}
                            </span>
                            {canWritePnl && e.status === 'posted' && (
                              <Button size="sm" variant="ghost" onClick={() => void handleVoidExpense(e.id, e.expense_number)}>
                                <XCircle className="h-3.5 w-3.5 text-red-600" />
                                <span>Void</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {/* 4. HUB EXPENSE REQUEST -> APPROVAL -> PAYOUT WORKFLOW */}
      {effectiveTab === 'requests' && (
        <div className="space-y-6">
          <SectionCard
            title="Submit Hub Expense / Reimbursement Request"
            description="Branch managers, warehouse supervisors, and operations staff submit vendor bills or reimbursements here for Finance/Owner approval and payout."
          >
            <form onSubmit={handleSubmitExpenseRequest} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="lg:col-span-2">
                  <label className={LABEL_CLASS}>Request Title</label>
                  <input type="text" required value={reqTitle} onChange={(e) => setReqTitle(e.target.value)} placeholder="e.g., Abuja Hub Diesel Refill (200L)" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Warehouse Hub</label>
                  <select value={reqWarehouseId} onChange={(e) => setReqWarehouseId(e.target.value)} className={SELECT_CLASS}>
                    <option value="">Head Office / Shared</option>
                    {(data?.warehouses ?? []).map((w: { id: string; name: string; city: string }) => (
                      <option key={w.id} value={w.id}>{w.name} ({w.city})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Category</label>
                  <select value={reqCategory} onChange={(e) => setReqCategory(e.target.value as ExpenseCategory)} className={SELECT_CLASS}>
                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={LABEL_CLASS}>Payee / Vendor Name</label>
                  <input type="text" required value={reqVendor} onChange={(e) => setReqVendor(e.target.value)} placeholder="Vendor or Staff Name" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Payout Method</label>
                  <select value={reqPayoutMethod} onChange={(e) => setReqPayoutMethod(e.target.value as typeof reqPayoutMethod)} className={SELECT_CLASS}>
                    <option value="direct_vendor_pay">Pay Vendor Directly</option>
                    <option value="staff_reimbursement">Staff Reimbursement</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Net Amount (NGN)</label>
                  <input type="text" required value={reqNetNaira} onChange={(e) => setReqNetNaira(e.target.value)} placeholder="150000" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>VAT Included (NGN)</label>
                  <input type="text" value={reqVatNaira} onChange={(e) => setReqVatNaira(e.target.value)} placeholder="0" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={LABEL_CLASS}>Payee Bank</label>
                  <input type="text" value={reqBank} onChange={(e) => setReqBank(e.target.value)} placeholder="GTBank / Zenith" className={INPUT_CLASS} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Account Number (10-digit)</label>
                  <input type="text" value={reqAcctNo} onChange={(e) => setReqAcctNo(e.target.value)} placeholder="0123456789" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Account Name</label>
                  <input type="text" value={reqAcctName} onChange={(e) => setReqAcctName(e.target.value)} placeholder="Payee Account Name" className={INPUT_CLASS} />
                </div>
                {reqPayoutMethod === 'direct_vendor_pay' ? (
                  <div>
                    <label className={LABEL_CLASS}>WHT Category &amp; Vendor TIN</label>
                    <select value={reqWhtCat} onChange={(e) => setReqWhtCat(e.target.value as WhtCategory)} className={SELECT_CLASS}>
                      {Object.entries(WHT_CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div />
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS}>Justification &amp; Receipt Note</label>
                  <input type="text" required value={reqDesc} onChange={(e) => setReqDesc(e.target.value)} placeholder="Explain what was purchased or why disbursement is needed" className={INPUT_CLASS} />
                </div>
                {reqPayoutMethod === 'direct_vendor_pay' && (
                  <div>
                    <label className={LABEL_CLASS}>Vendor TIN (Optional)</label>
                    <input type="text" value={reqVendorTin} onChange={(e) => setReqVendorTin(e.target.value)} placeholder="12345678-0001" className={`${INPUT_CLASS} font-mono-tabular`} />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono-tabular text-xs text-ink-muted">
                  Expected Net Payout: <strong className="text-ink">{formatNairaFromKobo(liveReqWhtPreview.netPayableToVendorKobo)}</strong>
                  {liveReqWhtPreview.whtAmountKobo > 0
                    ? ` (after ${formatNairaFromKobo(liveReqWhtPreview.whtAmountKobo)} WHT)`
                    : ''}
                </span>
                <Button type="submit" loading={submittingReq}>
                  <Send className="h-4 w-4" />
                  <span>Submit Request</span>
                </Button>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title={`Expense Approval & Payout Queue (${data?.expenseRequests.length ?? 0})`}
            description="When Finance marks an approved request Paid with a bank reference, it automatically posts into the OPEX, Input VAT, and WHT ledgers."
          >
            {(data?.expenseRequests ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No expense requests submitted yet.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {(data?.expenseRequests ?? []).map((r: Record<string, unknown>) => {
                  const rid = String(r.id);
                  const status = String(r.status);
                  const reqUserRaw = r.requester as { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> | null;
                  const reqUser = Array.isArray(reqUserRaw) ? reqUserRaw[0] : reqUserRaw;
                  const whRaw = r.warehouses as { name?: string } | Array<{ name?: string }> | null;
                  const wh = Array.isArray(whRaw) ? whRaw[0] : whRaw;

                  return (
                    <div key={rid} className="space-y-2.5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tabular font-bold text-ink">{String(r.request_number)}</span>
                            <span className="text-sm font-semibold text-ink">{String(r.title)}</span>
                            <StatusBadge
                              tone={
                                status === 'paid'
                                  ? 'success'
                                  : status === 'rejected'
                                    ? 'danger'
                                    : status === 'approved'
                                      ? 'info'
                                      : 'warning'
                              }
                            >
                              {status.toUpperCase()}
                            </StatusBadge>
                          </div>
                          <div className="mt-0.5 text-ink-muted">
                            Requested by {reqUser?.full_name || reqUser?.email || 'Staff'}
                            {wh?.name ? ` · ${wh.name}` : ''} · Payee: {String(r.vendor_name)}
                            {r.vendor_bank_name ? ` (${String(r.vendor_bank_name)} ${String(r.vendor_account_number || '')})` : ''}
                          </div>
                          <div className="mt-0.5 text-ink-muted">{String(r.description)}</div>
                          {r.payout_reference ? (
                            <div className="mt-0.5 font-mono-tabular text-accent">
                              Paid Ref: {String(r.payout_reference)}
                            </div>
                          ) : null}
                        </div>

                        <div className="text-right font-mono-tabular">
                          <div className="text-sm font-bold text-ink">
                            {formatNairaFromKobo(Number(r.net_payout_kobo || 0))}
                          </div>
                          {Number(r.wht_amount_kobo || 0) > 0 && (
                            <div className="text-[11px] text-amber-600">
                              WHT: -{formatNairaFromKobo(Number(r.wht_amount_kobo))}
                            </div>
                          )}
                        </div>
                      </div>

                      {canWritePnl && (status === 'pending' || status === 'approved') && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-soft p-2.5">
                          <input
                            type="text"
                            value={noteByReqId[rid] ?? ''}
                            onChange={(ev) => setNoteByReqId((prev) => ({ ...prev, [rid]: ev.target.value }))}
                            placeholder="Approval or rejection note"
                            className="min-w-[160px] flex-1 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            value={payoutRefByReqId[rid] ?? ''}
                            onChange={(ev) => setPayoutRefByReqId((prev) => ({ ...prev, [rid]: ev.target.value }))}
                            placeholder="Bank Payout Ref (for Paid)"
                            className="font-mono-tabular min-w-[160px] flex-1 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs"
                          />
                          {status === 'pending' && (
                            <Button size="sm" variant="secondary" onClick={() => void handleReviewExpenseRequest(rid, 'approve')}>
                              <Check className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </Button>
                          )}
                          <Button size="sm" onClick={() => void handleReviewExpenseRequest(rid, 'mark_paid')}>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Mark Paid &amp; Post</span>
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => void handleReviewExpenseRequest(rid, 'reject')}>
                            <X className="h-3.5 w-3.5" />
                            <span>Decline</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 5. INVENTORY VALUATION & AGING */}
      {effectiveTab === 'inventory' && canReadPnl && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="text-xs font-medium text-ink-muted">Total Serialized Stock Capital</div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                {formatNairaFromKobo(totalInventoryValueKobo)}
              </div>
              <div className="mt-1 text-xs text-ink-muted">{totalInventoryUnits} live units across all hubs</div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="text-xs font-medium text-ink-muted">Fresh Stock (0 to 30 Days)</div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-accent">
                {formatNairaFromKobo(agingBuckets[0]?.costKobo ?? 0)}
              </div>
              <div className="mt-1 text-xs text-ink-muted">{agingBuckets[0]?.units ?? 0} units</div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <span>Slow Stock (90+ Days)</span>
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-ink">
                {formatNairaFromKobo(agingBuckets[3]?.costKobo ?? 0)}
              </div>
              <div className="mt-1 text-xs text-ink-muted">{agingBuckets[3]?.units ?? 0} units needing clearance pricing</div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <SectionCard title="Stock Age & Obsolescence Radar" description="Capital locked by days since goods receipt.">
                <AgingBucketsChart buckets={agingBuckets} />
              </SectionCard>
            </div>
            <div className="lg:col-span-6">
              <SectionCard title="Inventory Capital by Warehouse Hub" description="Live landed cost locked in each city hub.">
                {(data?.hubValuation ?? []).length === 0 ? (
                  <p className="text-sm text-ink-muted">No warehouse inventory records found.</p>
                ) : (
                  <div className="divide-y divide-line text-sm">
                    {(data?.hubValuation ?? []).map((h: Record<string, unknown>) => (
                      <div key={String(h.warehouse_id)} className="flex items-center justify-between py-3">
                        <div className="flex items-center gap-2.5">
                          <Building2 className="h-4 w-4 text-accent" />
                          <div>
                            <div className="font-semibold text-ink">{String(h.warehouse_name)}</div>
                            <div className="text-xs text-ink-muted">
                              {String(h.city)}, {String(h.state)} · {String(h.unit_count)} units
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-tabular font-bold text-ink">
                          {formatNairaFromKobo(Number(h.total_cost_kobo || 0))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          </div>
        </div>
      )}

      {/* 6. SUPPLIER AP & FX */}
      {effectiveTab === 'ap' && canReadAp && (
        <div className="space-y-6">
          {canWriteAp && (
            <SectionCard title="Record Supplier Wire / Settlement Payment" description="Log foreign currency or Naira settlements to suppliers with realized FX rate.">
              <form onSubmit={handleRecordSupplierPayment} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
                <div className="lg:col-span-2">
                  <label className={LABEL_CLASS}>Supplier</label>
                  <select required value={apSupplierId} onChange={(e) => setApSupplierId(e.target.value)} className={SELECT_CLASS}>
                    <option value="">Select Supplier</option>
                    {(data?.suppliers ?? []).map((s: { id: string; display_alias: string; supplier_code: string }) => (
                      <option key={s.id} value={s.id}>{s.display_alias} ({s.supplier_code})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Currency</label>
                  <select value={apCurrency} onChange={(e) => setApCurrency(e.target.value as typeof apCurrency)} className={SELECT_CLASS}>
                    <option value="USD">USD</option>
                    <option value="CNY">CNY</option>
                    <option value="AED">AED</option>
                    <option value="GBP">GBP</option>
                    <option value="NGN">NGN</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Foreign Amount</label>
                  <input type="text" required value={apForeignAmt} onChange={(e) => setApForeignAmt(e.target.value)} placeholder="10000" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Realized FX Rate</label>
                  <input type="text" required value={apFxRate} onChange={(e) => setApFxRate(e.target.value)} placeholder="1600" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Wire Reference</label>
                  <input type="text" required value={apWireRef} onChange={(e) => setApWireRef(e.target.value)} placeholder="TT-2026-001" className={`${INPUT_CLASS} font-mono-tabular`} />
                </div>
                <div className="flex items-end justify-between gap-3 sm:col-span-2 lg:col-span-6">
                  <div className="w-64">
                    <label className={LABEL_CLASS}>Optional Exact NGN Paid</label>
                    <input type="text" value={apNairaAmt} onChange={(e) => setApNairaAmt(e.target.value)} placeholder="Auto-calculated if blank" className={`${INPUT_CLASS} font-mono-tabular`} />
                  </div>
                  <Button type="submit" loading={savingAp}>
                    <Landmark className="h-4 w-4" />
                    <span>Record Supplier Wire</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard title={`Recorded Supplier Wire Payments (${data?.supplierPayments.length ?? 0})`}>
            {(data?.supplierPayments ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No supplier wire payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-line text-sm">
                {(data?.supplierPayments ?? []).map((p: Record<string, unknown>) => {
                  const supRaw = p.suppliers as { display_alias?: string } | Array<{ display_alias?: string }> | null;
                  const sup = Array.isArray(supRaw) ? supRaw[0] : supRaw;
                  return (
                    <div key={String(p.id)} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="font-semibold text-ink">
                          {sup?.display_alias || 'Supplier'} · <span className="font-mono-tabular text-xs text-ink-muted">{String(p.wire_reference)}</span>
                        </div>
                        <div className="text-xs text-ink-muted">
                          {String(p.currency)} {(Number(p.amount_foreign_minor || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                          at FX {Number(p.realized_fx_rate).toLocaleString('en-NG')} · {new Date(String(p.paid_at)).toLocaleDateString('en-NG')}
                        </div>
                      </div>
                      <span className="font-mono-tabular font-bold text-ink">
                        {formatNairaFromKobo(Number(p.amount_ngn_kobo || 0))}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 7. SALES & BUYERS */}
      {effectiveTab === 'commercial' && canReadOrders && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Top Selling Models (By Order Volume)">
              <HorizontalShareBars items={commercialInsights.topModels} emptyText="No wholesale orders recorded in this period yet." />
            </SectionCard>
            <SectionCard title="Top Wholesale Buyers">
              <HorizontalShareBars items={commercialInsights.topBuyers} emptyText="No buyer orders recorded in this period yet." />
            </SectionCard>
          </div>
          <SectionCard title="Warranty & Quality Summary">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Total Warranty Claims</div>
                <div className="mt-1 font-mono-tabular text-xl font-bold text-ink">{commercialInsights.totalRmas}</div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Approved Replacements / Credits</div>
                <div className="mt-1 font-mono-tabular text-xl font-bold text-accent">{commercialInsights.approvedRmas}</div>
              </div>
              <div className="rounded-xl border border-line bg-surface-soft p-4">
                <div className="text-xs text-ink-muted">Claim Approval Rate</div>
                <div className="mt-1 font-mono-tabular text-xl font-bold text-ink">
                  {commercialInsights.totalRmas > 0
                    ? `${Math.round((commercialInsights.approvedRmas / commercialInsights.totalRmas) * 100)}%`
                    : '0%'}
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
};
