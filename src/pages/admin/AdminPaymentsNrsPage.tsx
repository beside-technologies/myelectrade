import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, Clock, Download, ExternalLink, FileText, Power, Printer, Search, Users, X } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../../lib/money.ts';
import { formatPoolCountdown } from '../../lib/groupBuy.ts';
import { openPrintableTaxInvoice } from '../../lib/printableDocs.ts';
import { fetchSignedPrivateDownloadUrl } from '../../lib/cloudinaryClient.ts';
import { sendTransactionalAlertEmail } from '../../lib/alertEmailClient.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TabBar,
} from '../../components/ui/FormControls.tsx';
import { formatOrderStatus } from '../../lib/formatLabels.ts';

export const AdminPaymentsNrsPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');

  // Fiscal VAT Credit Note form
  const [cnInvoiceId, setCnInvoiceId] = useState('');
  const [cnSubtotalNaira, setCnSubtotalNaira] = useState('');
  const [cnReason, setCnReason] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [trancheNotesById, setTrancheNotesById] = useState<Record<string, string>>({});
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');

  const canConfirmPay = hasPermission('finance:payment:confirm');
  const canReadOrders = hasPermission('orders:order:read');
  const canReadInvoices = hasPermission('finance:invoice:read');
  const canManageBanks = hasPermission('security:rbac:manage');
  const canManageOrders = hasPermission('orders:order:write') || canConfirmPay;

  const [activeTab, setActiveTab] = useState<string>(
    canConfirmPay ? 'transfers' : canReadOrders ? 'orders' : canReadInvoices ? 'invoices' : 'banks'
  );

  const { data } = useQuery({
    queryKey: ['admin-finance-nrs'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return { pendingTranches: [], accounts: [], invoices: [], creditNotes: [], allOrders: [], groupPools: [] };
      const [trRes, accRes, invRes, cnRes, ordRes, poolRes] = await Promise.all([
        hasPermission('finance:payment:confirm')
          ? supabase
              .from('payment_submissions')
              .select(
                'id, order_id, sender_bank, sender_name, amount_kobo, transfer_session_id, original_filename, status, created_at, orders(order_number, buyer_user_id)'
              )
              .eq('status', 'pending_review')
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] }),
        hasPermission('security:rbac:manage')
          ? supabase
              .from('payment_accounts')
              .select('id, bank_name, account_name, account_number, is_active, is_live_enabled')
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [] }),
        hasPermission('finance:invoice:read')
          ? supabase
              .from('invoices')
              .select('id, invoice_number, order_id, buyer_legal_name, buyer_address, buyer_tin, supplier_legal_name, supplier_cac, supplier_tin, date_of_supply, subtotal_kobo, vat_rate_bps, vat_kobo, total_kobo, nrs_status, issued_at')
              .order('issued_at', { ascending: false })
              .limit(30)
          : Promise.resolve({ data: [] }),
        hasPermission('finance:invoice:read')
          ? supabase
              .from('fiscal_credit_notes')
              .select('id, credit_note_number, original_invoice_id, reason, subtotal_reversal_kobo, vat_reversal_kobo, total_reversal_kobo, issued_at')
              .order('issued_at', { ascending: false })
              .limit(20)
          : Promise.resolve({ data: [] }),
        hasPermission('orders:order:read')
          ? supabase
              .from('orders')
              .select(
                'id, order_number, buyer_user_id, total_kobo, paid_kobo, status, delivery_risk_mode, hold_expires_at, created_at, buyer:profiles!buyer_user_id(full_name, email)'
              )
              .order('created_at', { ascending: false })
              .limit(80)
          : Promise.resolve({ data: [] }),
        hasPermission('orders:order:read')
          ? supabase
              .from('group_buy_pools')
              .select(
                'id, pool_code, creator_display_name, target_units, filled_units, unit_price_snapshot_kobo, is_public, status, expires_at, completed_at, created_at, products(brand, title), product_variants(sku, storage_label, color_label, grade), group_buy_members(id, member_display_name, qty, status, order_id, delivery_risk_mode)'
              )
              .order('created_at', { ascending: false })
              .limit(40)
          : Promise.resolve({ data: [] }),
      ]);
      return {
        pendingTranches: trRes.data ?? [],
        accounts: accRes.data ?? [],
        invoices: invRes.data ?? [],
        creditNotes: cnRes.data ?? [],
        allOrders: ordRes.data ?? [],
        groupPools: poolRes.data ?? [],
      };
    },
  });

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return (data?.allOrders ?? []).filter((o: Record<string, unknown>) => {
      if (orderStatusFilter !== 'all' && String(o.status) !== orderStatusFilter) return false;
      if (!q) return true;
      const buyerRaw = o.buyer as { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> | null;
      const buyer = Array.isArray(buyerRaw) ? buyerRaw[0] : buyerRaw;
      return (
        String(o.order_number).toLowerCase().includes(q) ||
        (buyer?.email ?? '').toLowerCase().includes(q) ||
        (buyer?.full_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.allOrders, orderStatusFilter, orderSearch]);

  const handleOrderException = async (orderId: string, action: 'extend_hold' | 'cancel_order') => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusyId(orderId);
    setMsg(null);
    const { data: res, error } = await supabase.rpc('admin_manage_order_exception', {
      p_order_id: orderId,
      p_action: action,
      p_extra_minutes: 120,
      p_reason: action === 'extend_hold' ? 'Desk extended hold window by 2 hours' : 'Unpaid order cancelled by wholesale desk',
    });
    setBusyId(null);
    if (error) {
      setMsg(error.message);
    } else {
      const payload = res as { order_number?: string } | null;
      setMsg(
        action === 'extend_hold'
          ? `Extended stock hold by 2 hours on ${payload?.order_number ?? 'order'}. Buyer notified in-app.`
          : `Cancelled unpaid order ${payload?.order_number ?? ''}. Reserved stock released.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-finance-nrs'] });
    }
  };

  const handleToggleBankAccount = async (accountId: string, currentlyActive: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusyId(accountId);
    setMsg(null);
    const nextState = !currentlyActive;
    const { error } = await supabase
      .from('payment_accounts')
      .update({ is_active: nextState, is_live_enabled: nextState, updated_at: new Date().toISOString() })
      .eq('id', accountId);
    setBusyId(null);
    if (error) {
      setMsg(error.message);
    } else {
      setMsg(nextState ? 'Corporate bank account enabled for checkout.' : 'Corporate bank account paused.');
      await queryClient.invalidateQueries({ queryKey: ['admin-finance-nrs'] });
    }
  };

  const handleOpenSignedReceipt = async (submissionId: string) => {
    setMsg(null);
    try {
      const res = await fetchSignedPrivateDownloadUrl({
        table: 'payment_submissions',
        recordId: submissionId,
      });
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to open signed receipt.');
    }
  };

  const handleReviewTranche = async (
    tranche: {
      id: string;
      order_id: string;
      amount_kobo: number;
      transfer_session_id: string;
      orders?: { order_number?: string; buyer_user_id?: string } | null;
    },
    decision: 'confirmed' | 'rejected'
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const customNote = (trancheNotesById[tranche.id] ?? '').trim();
    const finalNote =
      customNote ||
      (decision === 'confirmed'
        ? 'Matched against corporate bank alert'
        : 'Transfer not verified against bank alert. Please upload a clearer receipt.');

    setBusyId(tranche.id);
    setMsg(null);
    const { data: res, error } = await supabase.rpc('review_payment_submission', {
      p_submission_id: tranche.id,
      p_decision: decision,
      p_notes: finalNote,
    });
    setBusyId(null);
    if (error) {
      setMsg(error.message);
    } else {
      let emailNotice = '';
      const buyerId = tranche.orders?.buyer_user_id;
      const orderNum = tranche.orders?.order_number || 'your order';
      if (buyerId) {
        const emailRes = await sendTransactionalAlertEmail({
          recipientUserId: buyerId,
          templateKey: 'payment_reviewed',
          subject:
            decision === 'confirmed'
              ? `MyElectrade: Payment Confirmed (${orderNum})`
              : `MyElectrade: Payment Proof Rejected (${orderNum})`,
          badgeLabel: decision === 'confirmed' ? 'Payment Confirmed' : 'Transfer Proof Rejected',
          heading:
            decision === 'confirmed'
              ? `Transfer Verified for ${orderNum}`
              : `Transfer Proof Needs Attention (${orderNum})`,
          message:
            decision === 'confirmed'
              ? `Amount: ${formatNairaFromKobo(Number(tranche.amount_kobo))}\nSession ID: ${tranche.transfer_session_id}\nOrder Status: ${res.order_status}${res.invoice_number ? `\nInvoice Issued: ${res.invoice_number}` : ''}`
              : `Transfer session ${tranche.transfer_session_id} (${formatNairaFromKobo(Number(tranche.amount_kobo))}) was rejected.\n\nReason: ${finalNote}`,
          ctaLabel: 'Open Order Ledger',
          ctaPath: `/app/orders/${tranche.order_id}`,
        });
        emailNotice = emailRes.sent ? ' Email alert sent.' : '';
      }

      setMsg(
        decision === 'confirmed'
          ? `Transfer confirmed. Order status: ${formatOrderStatus(String(res.order_status))}${res.invoice_number ? `, issued ${res.invoice_number}` : ''}.${emailNotice}`
          : `Transfer proof declined.${emailNotice}`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-finance-nrs'] });
    }
  };

  const handleAddBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    const { error } = await supabase.from('payment_accounts').insert({
      bank_name: bankName.trim(),
      account_name: accountName.trim(),
      account_number: accountNumber.trim(),
      channel_code: 'corporate_bank_transfer',
    });
    if (error) {
      setMsg(error.message);
    } else {
      setBankName('');
      setAccountName('');
      setAccountNumber('');
      setMsg('Corporate settlement bank account added.');
      await queryClient.invalidateQueries({ queryKey: ['admin-finance-nrs'] });
    }
  };

  const handleIssueCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user || !cnInvoiceId) return;
    const inv = (data?.invoices ?? []).find((i: { id: string }) => i.id === cnInvoiceId) as
      | { id: string; order_id: string; vat_rate_bps: number }
      | undefined;
    if (!inv) return;

    const subKobo = nairaInputToKobo(cnSubtotalNaira);
    const vatKobo = inv.vat_rate_bps === 750 ? Math.round((subKobo * 75) / 1000) : 0;
    const { error } = await supabase.from('fiscal_credit_notes').insert({
      original_invoice_id: inv.id,
      order_id: inv.order_id,
      reason: cnReason.trim(),
      subtotal_reversal_kobo: subKobo,
      vat_reversal_kobo: vatKobo,
      total_reversal_kobo: subKobo + vatKobo,
      issued_by: user.id,
    });
    if (error) {
      setMsg(error.message);
    } else {
      setCnInvoiceId('');
      setCnSubtotalNaira('');
      setCnReason('');
      setMsg('Sequential immutable Fiscal VAT Credit Note issued.');
      await queryClient.invalidateQueries({ queryKey: ['admin-finance-nrs'] });
    }
  };

  const handleExportVatCsv = () => {
    const header = 'InvoiceNumber,DateOfSupply,BuyerName,SubtotalNGN,VATNGN,TotalNGN,NRSStatus\n';
    const rows = (data?.invoices ?? [])
      .map(
        (i: Record<string, string | number>) =>
          `${i.invoice_number},${i.date_of_supply},"${String(i.buyer_legal_name).replace(/"/g, '""')}",${(Number(i.subtotal_kobo) / 100).toFixed(2)},${(Number(i.vat_kobo) / 100).toFixed(2)},${(Number(i.total_kobo) / 100).toFixed(2)},${i.nrs_status}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `myelectrade_nrs_vat_register_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs = useMemo(() => {
    const list: Array<{ id: string; label: string; badge?: number }> = [];
    if (canConfirmPay) list.push({ id: 'transfers', label: 'Pending Transfers', badge: data?.pendingTranches.length ?? 0 });
    if (canReadOrders) list.push({ id: 'orders', label: 'All Orders', badge: data?.allOrders.length ?? 0 });
    if (canReadOrders) list.push({ id: 'group_buy', label: 'Group Buy Pools', badge: data?.groupPools.length ?? 0 });
    if (canReadInvoices) list.push({ id: 'invoices', label: 'Invoices & Credit Notes', badge: data?.invoices.length ?? 0 });
    if (canManageBanks) list.push({ id: 'banks', label: 'Bank Accounts', badge: data?.accounts.length ?? 0 });
    return list;
  }, [canConfirmPay, canReadOrders, canReadInvoices, canManageBanks, data]);

  const effectiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'orders');

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Orders, Transfers & VAT Invoices"
        subtitle="Verify bank transfer receipts, manage order holds, issue VAT credit notes, and control settlement accounts."
        actions={
          canReadInvoices ? (
            <Button variant="secondary" size="sm" onClick={handleExportVatCsv}>
              <Download className="h-4 w-4" />
              <span>Export VAT Register (CSV)</span>
            </Button>
          ) : undefined
        }
      />

      {tabs.length > 0 && (
        <TabBar tabs={tabs} activeId={effectiveTab} onChange={setActiveTab} />
      )}

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}

      {/* Pending Multi-Tranche Proofs */}
      {canConfirmPay && effectiveTab === 'transfers' && (
      <SectionCard
        title={`Pending Bank Transfers (${data?.pendingTranches.length ?? 0})`}
        description="Inspect uploaded bank receipts and verify each transfer against your corporate settlement account alerts."
      >
        {(data?.pendingTranches ?? []).length === 0 ? (
          <p className="text-sm text-ink-muted">No pending transfer proofs in queue.</p>
        ) : (
          <div className="divide-y divide-line">
            {(data?.pendingTranches ?? []).map((t: Record<string, unknown>) => {
              const tid = String(t.id);
              const rawOrder = t.orders as
                | { order_number?: string; buyer_user_id?: string }
                | Array<{ order_number?: string; buyer_user_id?: string }>
                | null;
              const orderMeta = Array.isArray(rawOrder) ? (rawOrder[0] ?? null) : rawOrder;
              const tranchePayload = {
                id: tid,
                order_id: String(t.order_id),
                amount_kobo: Number(t.amount_kobo),
                transfer_session_id: String(t.transfer_session_id),
                orders: orderMeta,
              };
              return (
                <div key={tid} className="space-y-3 py-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-ink">
                        {String(t.sender_bank)} ({String(t.sender_name)})
                        {orderMeta?.order_number ? ` · ${orderMeta.order_number}` : ''}
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-xs text-ink-muted">
                        Ref: {String(t.transfer_session_id)} · {String(t.original_filename)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular font-bold text-accent">
                        {formatNairaFromKobo(Number(t.amount_kobo))}
                      </span>
                      <Button variant="ghost" size="sm" onClick={() => void handleOpenSignedReceipt(tid)}>
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Receipt</span>
                      </Button>
                      {canConfirmPay && (
                        <>
                          <Button
                            size="sm"
                            loading={busyId === tid}
                            onClick={() => void handleReviewTranche(tranchePayload, 'confirmed')}
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Confirm</span>
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            loading={busyId === tid}
                            onClick={() => void handleReviewTranche(tranchePayload, 'rejected')}
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Decline</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {canConfirmPay && (
                    <input
                      type="text"
                      value={trancheNotesById[tid] ?? ''}
                      onChange={(e) =>
                        setTrancheNotesById((prev) => ({ ...prev, [tid]: e.target.value }))
                      }
                      placeholder="Optional bank alert note or rejection reason (sent to buyer)"
                      className={INPUT_CLASS}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      )}

      {/* All Wholesale Orders & Exception Handling Desk */}
      {canReadOrders && effectiveTab === 'orders' && (
        <SectionCard
          title={`All Wholesale Orders (${filteredOrders.length})`}
          description="Search orders across every status, extend 60-minute holds when bank transfers delay, or cancel unpaid orders."
          headerAction={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Order # or buyer email"
                  className={`${INPUT_CLASS} pl-9`}
                />
              </div>
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value)}
                className={`${SELECT_CLASS} w-44`}
              >
                <option value="all">All Statuses</option>
                <option value="awaiting_payment">Awaiting Payment</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="payment_review">Payment Review</option>
                <option value="paid">Paid</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
                <option value="dispatched">Dispatched</option>
              </select>
            </div>
          }
        >
          {filteredOrders.length === 0 ? (
            <p className="text-sm text-ink-muted">No orders match this filter.</p>
          ) : (
            <div className="divide-y divide-line text-sm">
              {filteredOrders.map((o: Record<string, unknown>) => {
                const oid = String(o.id);
                const status = String(o.status);
                const paidKobo = Number(o.paid_kobo ?? 0);
                const totalKobo = Number(o.total_kobo ?? 0);
                const buyerRaw = o.buyer as
                  | { full_name?: string; email?: string }
                  | Array<{ full_name?: string; email?: string }>
                  | null;
                const buyer = Array.isArray(buyerRaw) ? buyerRaw[0] : buyerRaw;
                const canExtend =
                  canManageOrders &&
                  ['awaiting_payment', 'partially_paid', 'payment_review', 'expired'].includes(status);
                const canCancel =
                  canManageOrders &&
                  ['awaiting_payment', 'expired'].includes(status) &&
                  paidKobo === 0;

                return (
                  <div key={oid} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-sm font-bold text-ink">
                          {String(o.order_number)}
                        </span>
                        <StatusBadge
                          tone={
                            status === 'paid' || status === 'dispatched'
                              ? 'success'
                              : status === 'cancelled' || status === 'expired'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {formatOrderStatus(status)}
                        </StatusBadge>
                      </div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        {buyer?.full_name || 'Buyer'} ({buyer?.email || 'N/A'}) · Paid{' '}
                        <span className="font-mono-tabular font-semibold text-ink">
                          {formatNairaFromKobo(paidKobo)}
                        </span>{' '}
                        of <span className="font-mono-tabular">{formatNairaFromKobo(totalKobo)}</span>
                        {o.hold_expires_at ? ` · Hold until ${new Date(String(o.hold_expires_at)).toLocaleString('en-NG')}` : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canExtend && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyId === oid}
                          onClick={() => void handleOrderException(oid, 'extend_hold')}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          <span>Extend Hold +2h</span>
                        </Button>
                      )}
                      {canCancel && (
                        <Button
                          size="sm"
                          variant="danger"
                          loading={busyId === oid}
                          onClick={() => void handleOrderException(oid, 'cancel_order')}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Cancel Unpaid</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Immutable Sequential VAT Invoices & Credit Notes */}
      {canReadInvoices && effectiveTab === 'invoices' && (
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          title={`Issued VAT Invoices (${data?.invoices.length ?? 0})`}
          description="Sequential tax invoices issued upon full order payment."
        >
          {(data?.invoices ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No invoices issued yet.</p>
          ) : (
            <div className="max-h-96 divide-y divide-line overflow-y-auto text-sm">
              {(data?.invoices ?? []).map((inv: Record<string, string | number>) => (
                <div key={String(inv.id)} className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-2.5">
                    <FileText className="h-4 w-4 text-accent shrink-0" />
                    <div>
                      <div className="font-mono-tabular font-semibold text-ink">{String(inv.invoice_number)}</div>
                      <div className="text-xs text-ink-muted">
                        {String(inv.buyer_legal_name)} · {String(inv.date_of_supply)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono-tabular text-xs">
                      <div className="font-semibold text-ink">{formatNairaFromKobo(Number(inv.total_kobo))}</div>
                      <div className="text-ink-muted">VAT: {formatNairaFromKobo(Number(inv.vat_kobo))}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        openPrintableTaxInvoice({
                          invoiceNumber: String(inv.invoice_number),
                          dateOfSupply: String(inv.date_of_supply),
                          supplierLegalName: String(inv.supplier_legal_name || 'MyElectrade Nigeria Limited'),
                          supplierCac: inv.supplier_cac ? String(inv.supplier_cac) : null,
                          supplierTin: inv.supplier_tin ? String(inv.supplier_tin) : null,
                          buyerLegalName: String(inv.buyer_legal_name),
                          buyerAddress: inv.buyer_address ? String(inv.buyer_address) : null,
                          buyerTin: inv.buyer_tin ? String(inv.buyer_tin) : null,
                          subtotalKobo: Number(inv.subtotal_kobo),
                          vatRateBps: Number(inv.vat_rate_bps ?? 750),
                          vatKobo: Number(inv.vat_kobo),
                          totalKobo: Number(inv.total_kobo),
                        })
                      }
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Print</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={`VAT Credit Notes (${data?.creditNotes.length ?? 0})`}
          description="Issue sequential credit notes for returns, short picks, or approved invoice adjustments."
        >
          {hasPermission('finance:credit_note:issue') && (
            <form onSubmit={handleIssueCreditNote} className="mb-5 space-y-3 border-b border-line pb-5">
              <select
                required
                value={cnInvoiceId}
                onChange={(e) => setCnInvoiceId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">Select Original Invoice (MET-INV-...)</option>
                {(data?.invoices ?? []).map((inv: Record<string, string | number>) => (
                  <option key={String(inv.id)} value={String(inv.id)}>
                    {String(inv.invoice_number)} ({String(inv.buyer_legal_name)})
                  </option>
                ))}
              </select>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={cnSubtotalNaira}
                  onChange={(e) => setCnSubtotalNaira(e.target.value)}
                  placeholder="Net Reversal (NGN)"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
                <input
                  type="text"
                  required
                  value={cnReason}
                  onChange={(e) => setCnReason(e.target.value)}
                  placeholder="Reason (e.g., Short-pick 1 unit)"
                  className={INPUT_CLASS}
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">
                Issue Credit Note
              </Button>
            </form>
          )}
          {(data?.creditNotes ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No credit notes issued yet.</p>
          ) : (
            <div className="divide-y divide-line text-sm">
              {(data?.creditNotes ?? []).map((cn: Record<string, string | number>) => (
                <div key={String(cn.id)} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-mono-tabular font-semibold text-ink">{String(cn.credit_note_number)}</div>
                    <div className="text-xs text-ink-muted">{String(cn.reason)}</div>
                  </div>
                  <span className="font-mono-tabular font-semibold text-red-600">
                    -{formatNairaFromKobo(Number(cn.total_reversal_kobo))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
      )}

      {/* Group Buy Pools Oversight */}
      {canReadOrders && effectiveTab === 'group_buy' && (
        <SectionCard
          title={`Group Buy Pools (${data?.groupPools.length ?? 0})`}
          description="Track active 3-unit Group Buy pools. When a pool hits 3/3 slots, individual buyer orders are created automatically with 60-minute transfer holds."
        >
          {(data?.groupPools ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No Group Buy pools created yet.</p>
          ) : (
            <div className="divide-y divide-line">
              {(data?.groupPools ?? []).map((p: Record<string, unknown>) => {
                const prodRaw = p.products as { brand?: string; title?: string } | Array<{ brand?: string; title?: string }> | null;
                const prod = Array.isArray(prodRaw) ? prodRaw[0] : prodRaw;
                const varRaw = p.product_variants as
                  | { sku?: string; storage_label?: string; color_label?: string; grade?: string }
                  | Array<{ sku?: string; storage_label?: string; color_label?: string; grade?: string }>
                  | null;
                const v = Array.isArray(varRaw) ? varRaw[0] : varRaw;
                const members = (p.group_buy_members as Array<{
                  id: string;
                  member_display_name: string;
                  qty: number;
                  status: string;
                  delivery_risk_mode: string;
                }>) ?? [];
                const status = String(p.status);
                return (
                  <div key={String(p.id)} className="space-y-2 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Users className="h-4 w-4 text-accent" />
                          <span className="font-mono-tabular text-sm font-bold text-ink">
                            {String(p.pool_code)}
                          </span>
                          <StatusBadge
                            tone={
                              status === 'completed'
                                ? 'success'
                                : status === 'open'
                                  ? 'info'
                                  : 'neutral'
                            }
                          >
                            {status} ({String(p.filled_units)}/{String(p.target_units)})
                          </StatusBadge>
                          <span className="text-xs text-ink-muted">
                            {p.is_public ? 'Public' : 'Invite Only'}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-medium text-ink">
                          {prod?.brand} {prod?.title}{' '}
                          <span className="text-xs text-ink-muted">
                            ({v?.sku} / {v?.storage_label} / {v?.color_label} / {v?.grade})
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-xs text-ink-muted">
                        <div className="font-mono-tabular font-semibold text-ink">
                          {formatNairaFromKobo(Number(p.unit_price_snapshot_kobo))} / unit
                        </div>
                        <div>
                          {status === 'open'
                            ? formatPoolCountdown(String(p.expires_at))
                            : new Date(String(p.created_at)).toLocaleDateString('en-NG')}
                        </div>
                      </div>
                    </div>

                    {members.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {members.map((m) => (
                          <span
                            key={m.id}
                            className="rounded-md border border-line bg-surface-soft px-2.5 py-1 text-xs text-ink-muted"
                          >
                            <strong className="text-ink">{m.member_display_name}</strong>: {m.qty}u ({m.status})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Protected Corporate Settlement Bank Accounts (Owner Only) */}
      {canManageBanks && effectiveTab === 'banks' && (
        <SectionCard
          title={`Settlement Bank Accounts (${data?.accounts.length ?? 0})`}
          description="Corporate bank accounts shown to buyers during checkout. Pause any account immediately if needed."
        >
          <form onSubmit={handleAddBankAccount} className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Bank Name"
              className={INPUT_CLASS}
            />
            <input
              type="text"
              required
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Corporate Account Name"
              className={INPUT_CLASS}
            />
            <input
              type="text"
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="10-Digit NUBAN"
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
            <Button type="submit" size="sm">
              Add Settlement Account
            </Button>
          </form>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {(data?.accounts ?? []).map((a: Record<string, string | boolean>) => {
              const aid = String(a.id);
              const active = Boolean(a.is_active && a.is_live_enabled);
              return (
                <div key={aid} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-soft p-3.5 text-sm">
                  <div>
                    <div className="font-semibold text-ink">
                      {String(a.bank_name)} · <span className="font-mono-tabular">{String(a.account_number)}</span>
                    </div>
                    <div className="text-xs text-ink-muted">{String(a.account_name)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={active ? 'success' : 'neutral'}>
                      {active ? 'Live' : 'Paused'}
                    </StatusBadge>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={busyId === aid}
                      onClick={() => void handleToggleBankAccount(aid, active)}
                    >
                      <Power className="h-3.5 w-3.5" />
                      <span>{active ? 'Pause' : 'Enable'}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}
    </div>
  );
};
