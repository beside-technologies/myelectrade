import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  Download,
  FileDown,
  MessageSquareShare,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  UserMinus,
  Users,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type {
  DeliveryRiskMode,
  OrderItemRow,
  OrderRow,
  PaymentAccountRow,
  PaymentSubmissionRow,
  ProductVariantRow,
} from '../../lib/database.types.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../../lib/money.ts';
import { canCheckoutDirectly, unitsNeededForDirectCheckout } from '../../lib/groupBuy.ts';
import {
  formatAccountType,
  formatDeliveryMode,
  formatDocumentType,
  formatKybStatus,
  formatOrderStatus,
  formatPaymentStatus,
  formatRmaStatus,
  formatShipmentStatus,
} from '../../lib/formatLabels.ts';
import { computeProfileCompletion } from '../../lib/authValidation.ts';
import { buildWhatsAppCartMessage, openPrintableProFormaInvoice } from '../../lib/pfi.ts';
import { openPrintablePaymentReceipt, openPrintableTaxInvoice } from '../../lib/printableDocs.ts';
import { uploadSignedCloudinaryAsset } from '../../lib/cloudinaryClient.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useCart } from '../../context/CartContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge.tsx';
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

function orderStatusTone(status: string): StatusTone {
  if (status === 'paid' || status === 'fulfilled' || status === 'delivered') return 'success';
  if (status === 'awaiting_payment' || status === 'partially_paid' || status === 'payment_review') return 'warning';
  if (status === 'expired' || status === 'cancelled' || status === 'disputed') return 'danger';
  return 'info';
}

export const DealerDashboardPage: React.FC = () => {
  const { profile, organization } = useAuth();
  const { summary } = useCart();

  const { data: orders = [], isLoading } = useQuery<OrderRow[]>({
    queryKey: ['dealer-orders-summary'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(8);
      return (data ?? []) as OrderRow[];
    },
  });

  const openUnpaid = orders.filter((o) =>
    ['awaiting_payment', 'partially_paid', 'payment_review'].includes(o.status)
  );
  const completion = computeProfileCompletion(profile, organization);
  const needsCacVerification =
    profile?.account_type !== 'individual' && organization?.kyb_status !== 'verified';

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={`Welcome, ${profile?.full_name || profile?.email || 'Buyer'}`}
        subtitle={
          organization
            ? `${organization.legal_name} (${formatKybStatus(organization.kyb_status)})`
            : formatAccountType(profile?.account_type)
        }
        actions={
          <>
            <Link to="/catalog">
              <Button size="sm">Browse Catalog</Button>
            </Link>
            <Link to="/app/cart">
              <Button variant="secondary" size="sm">
                Cart ({summary.totalUnits})
              </Button>
            </Link>
          </>
        }
      />

      {(!completion.isComplete || needsCacVerification) && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-accent/25 bg-tint/60 p-5 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-ink">
              {needsCacVerification
                ? 'Verify your business to unlock higher stock-hold limits'
                : `Your profile is ${completion.percent}% complete`}
            </div>
            <p className="text-sm text-ink-muted">
              {needsCacVerification
                ? 'Upload your CAC registration certificate or TIN document to raise your instant unpaid stock-hold limit to 50 units and 5 active orders (custom limits up to 5,000 available via support).'
                : `Missing details: ${completion.missingLabels.join(', ')}.`}
            </p>
          </div>
          <Link to={needsCacVerification ? '/app/account?tab=verification' : '/app/account'} className="shrink-0">
            <Button size="sm" variant="accent">
              {needsCacVerification ? 'Upload CAC Document' : 'Complete Profile'}
            </Button>
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
          <div className="text-xs font-medium text-ink-muted">Active Unpaid Orders</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
            {openUnpaid.length} / {profile?.max_open_unpaid_orders ?? 2}
          </div>
          <div className="mt-1 text-xs text-ink-muted">Concurrent order limit</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
          <div className="text-xs font-medium text-ink-muted">Instant Stock-Hold Limit</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
            {profile?.max_hold_units ?? 10}{' '}
            <span className="text-sm font-medium text-ink-muted">units</span>
          </div>
          <div className="mt-1 text-xs text-ink-muted">
            {organization?.kyb_status === 'verified' ? (
              <>
                Unpaid hold cap. Need more?{' '}
                <Link to="/app/messages" className="font-medium text-accent hover:underline">
                  Request up to 5,000
                </Link>
              </>
            ) : (
              <>
                Unpaid hold cap. Verify CAC for 50, or{' '}
                <Link to="/app/messages" className="font-medium text-accent hover:underline">
                  request higher bulk limits
                </Link>
              </>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
          <div className="text-xs font-medium text-ink-muted">Current Cart Value</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-accent">
            {formatNairaFromKobo(summary.grandTotalKobo)}
          </div>
          <div className="mt-1 text-xs text-ink-muted">
            {summary.totalUnits} {summary.totalUnits === 1 ? 'unit' : 'units'} selected
          </div>
        </div>
      </div>

      <SectionCard
        title="Recent Orders"
        headerAction={
          <Link to="/app/orders" className="text-sm font-medium text-accent hover:underline">
            View all orders
          </Link>
        }
      >
        {isLoading ? (
          <StateBlock mode="loading" title="Loading orders" />
        ) : orders.length === 0 ? (
          <StateBlock
            mode="empty"
            title="No orders placed yet"
            description="Browse the live catalog to build your first wholesale order or generate a 6-hour pro-forma invoice."
            action={
              <Link to="/catalog">
                <Button size="sm">Browse Catalog</Button>
              </Link>
            }
          />
        ) : (
          <div className="divide-y divide-line">
            {orders.map((order) => (
              <Link
                key={order.id}
                to={`/app/orders/${order.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-3.5 transition-colors hover:bg-surface-soft"
              >
                <div>
                  <div className="font-mono-tabular text-sm font-semibold text-ink">
                    {order.order_number}
                  </div>
                  <div className="mt-0.5 text-xs text-ink-muted">
                    {new Date(order.created_at).toLocaleDateString('en-NG', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    {' · '}
                    {formatDeliveryMode(order.delivery_risk_mode)}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-tabular text-sm font-semibold text-ink">
                    {formatNairaFromKobo(order.total_kobo)}
                  </span>
                  <StatusBadge tone={orderStatusTone(order.status)}>
                    {formatOrderStatus(order.status)}
                  </StatusBadge>
                </div>
              </Link>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};

export const DealerCartCheckoutPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, organization } = useAuth();
  const { items, summary, removeVariant, clearCart } = useCart();

  const [deliveryMode, setDeliveryMode] = useState<DeliveryRiskMode>('hub_pickup');
  const [selectedPickupHubId, setSelectedPickupHubId] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState(
    organization?.business_address ||
      [profile?.city, profile?.state].filter(Boolean).join(', ')
  );
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [priceDriftTotal, setPriceDriftTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: activeHubs } = useQuery({
    queryKey: ['active-pickup-warehouses'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('warehouses')
        .select('id, code, name, city, state, address, is_central_hub')
        .eq('is_active', true)
        .order('is_central_hub', { ascending: false })
        .order('name', { ascending: true });
      return (data ?? []) as Array<{
        id: string;
        code: string;
        name: string;
        city: string;
        state: string;
        address: string;
        is_central_hub: boolean;
      }>;
    },
  });

  const chosenHub =
    (activeHubs ?? []).find((h) => h.id === selectedPickupHubId) ??
    (activeHubs ?? [])[0] ??
    null;

  const shippingFeeKobo = useMemo(() => {
    if (deliveryMode === 'hub_pickup') return 0;
    if (deliveryMode === 'lagos_bonded_delivery') return 500_000;
    if (deliveryMode === 'interstate_buyer_risk') return 1_200_000;
    return 1_500_000;
  }, [deliveryMode]);

  const expectedGrandTotalKobo = priceDriftTotal ?? summary.grandTotalKobo + shippingFeeKobo;

  const handlePlaceOrder = async () => {
    setError(null);
    if (!canCheckoutDirectly(summary.totalUnits)) {
      const missing = unitsNeededForDirectCheckout(summary.totalUnits);
      setError(
        `Direct wholesale checkout requires at least 3 total units. Add ${missing} more ${
          missing === 1 ? 'unit' : 'units'
        } of any product, or use Group Buy for 1 or 2 units.`
      );
      return;
    }
    if (!policyAccepted) {
      setError('Please accept the delivery terms and unboxing policy before placing your order.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !user) return;

    setSubmitting(true);
    try {
      const resolvedAddress =
        deliveryMode === 'hub_pickup'
          ? chosenHub
            ? `Hub Pickup: ${chosenHub.name} (${chosenHub.city}, ${chosenHub.state})`
            : 'Hub Pickup: Primary Fulfillment Hub'
          : deliveryAddress;

      const { data, error: rpcErr } = await supabase.rpc('create_wholesale_order', {
        p_idempotency_key: `ord_${user.id.slice(0, 8)}_${Date.now()}`,
        p_organization_id: organization?.id ?? null,
        p_items: items.map((i) => ({ variant_id: i.variant.id, qty: i.qty })),
        p_expected_total_kobo: expectedGrandTotalKobo,
        p_delivery_risk_mode: deliveryMode,
        p_delivery_address: resolvedAddress,
        p_shipping_fee_kobo: shippingFeeKobo,
      });

      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }

      if (data?.status === 'PRICE_CHANGED') {
        setPriceDriftTotal(Number(data.current_total_kobo));
        setError(
          `Catalog pricing updated while reviewing your cart. The current total is ${formatNairaFromKobo(
            Number(data.current_total_kobo)
          )}. Review and click Confirm Order again to continue.`
        );
        return;
      }

      if (data?.order_id) {
        clearCart();
        navigate(`/app/orders/${data.order_id}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <StateBlock
          mode="empty"
          title="Your wholesale cart is empty"
          description="Choose quantities on any product page to build an order or export a 6-hour pro-forma invoice."
          action={
            <Link to="/catalog">
              <Button>Browse Catalog</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Cart & Checkout"
        subtitle="Placing an order reserves your stock for 60 minutes and unlocks corporate bank transfer details."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                openPrintableProFormaInvoice({
                  pfiNumber: `MET-PFI-${Date.now().toString().slice(-6)}`,
                  buyerName: organization?.legal_name || profile?.full_name || user?.email || 'Buyer',
                  buyerPhone: profile?.phone || undefined,
                  validUntilIso: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
                  summary,
                })
              }
            >
              <FileDown className="h-4 w-4" />
              <span>Export Pro-Forma Invoice</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const msg = buildWhatsAppCartMessage({
                  summary,
                  buyerName: organization?.legal_name || profile?.full_name || undefined,
                });
                window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
              }}
            >
              <MessageSquareShare className="h-4 w-4" />
              <span>Share on WhatsApp</span>
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <SectionCard title={`Selected Items (${summary.totalUnits} units)`}>
            <div className="divide-y divide-line">
              {summary.lines.map((line) => (
                <div key={line.variant.id} className="flex items-start justify-between gap-4 py-3.5">
                  <div>
                    <div className="text-sm font-semibold text-ink">{line.productTitle}</div>
                    <div className="mt-0.5 text-xs text-ink-muted">
                      {line.variant.storage_label} · {line.variant.color_label} · {line.variant.grade} · {line.variant.sim_spec}
                    </div>
                    <div className="mt-1 font-mono-tabular text-xs text-accent">
                      {line.qty} units at {formatNairaFromKobo(line.effectiveUnitPriceKobo)} ({line.tierName})
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tabular text-sm font-semibold text-ink">
                      {formatNairaFromKobo(line.lineTotalKobo)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeVariant(line.variant.id)}
                      aria-label={`Remove ${line.variant.sku}`}
                      className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-soft hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="Delivery Option">
            <div className="space-y-2.5">
              {(
                [
                  {
                    value: 'hub_pickup',
                    title: 'Warehouse Hub Pickup (Free)',
                    desc: 'Collect in person or send an authorized runner using your one-time 6-digit pickup PIN.',
                  },
                  {
                    value: 'lagos_bonded_delivery',
                    title: 'Local Hub Bonded Dispatch (NGN 5,000)',
                    desc: 'Same-day or next-business-day local courier delivery within your chosen hub city.',
                  },
                  {
                    value: 'interstate_buyer_risk',
                    title: 'Interstate Cargo (NGN 12,000)',
                    desc: 'Standard waybill cargo with packing photos before handover.',
                  },
                  {
                    value: 'interstate_insured',
                    title: 'Insured Interstate Cargo (NGN 15,000)',
                    desc: 'Tracked cargo with transit insurance coverage.',
                  },
                ] as Array<{ value: DeliveryRiskMode; title: string; desc: string }>
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors ${
                    deliveryMode === opt.value
                      ? 'border-accent bg-tint/40'
                      : 'border-line bg-surface hover:border-line-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="deliveryMode"
                    checked={deliveryMode === opt.value}
                    onChange={() => setDeliveryMode(opt.value)}
                    className="mt-1"
                  />
                  <div>
                    <div className="text-sm font-semibold text-ink">{opt.title}</div>
                    <div className="mt-0.5 text-xs text-ink-muted">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {deliveryMode === 'hub_pickup' && (activeHubs ?? []).length > 0 && (
              <div className="mt-4">
                <label className={LABEL_CLASS}>Select Pickup Hub Location</label>
                <select
                  value={chosenHub?.id ?? ''}
                  onChange={(e) => setSelectedPickupHubId(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {(activeHubs ?? []).map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.city}, {h.state})
                    </option>
                  ))}
                </select>
                {chosenHub?.address && (
                  <p className="mt-1.5 text-xs text-ink-muted">Pickup address: {chosenHub.address}</p>
                )}
              </div>
            )}

            {deliveryMode !== 'hub_pickup' && (
              <div className="mt-4">
                <label className={LABEL_CLASS}>Delivery Address</label>
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Enter full street address and state"
                  className={INPUT_CLASS}
                />
              </div>
            )}
          </SectionCard>
        </div>

        <div className="lg:col-span-5">
          <SectionCard title="Order Summary" className="sticky top-6">
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="font-mono-tabular font-medium text-ink">
                  {formatNairaFromKobo(summary.subtotalKobo)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">VAT (7.5%)</dt>
                <dd className="font-mono-tabular font-medium text-ink">
                  {formatNairaFromKobo(summary.vatKobo)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Delivery</dt>
                <dd className="font-mono-tabular font-medium text-ink">
                  {formatNairaFromKobo(shippingFeeKobo)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-base font-bold text-ink">
                <dt>Total Due</dt>
                <dd className="font-mono-tabular">{formatNairaFromKobo(expectedGrandTotalKobo)}</dd>
              </div>
            </dl>

            <label className="mt-5 flex items-start gap-2.5 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={policyAccepted}
                onChange={(e) => setPolicyAccepted(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I accept the wholesale trade terms, delivery risk mode selected above, and the
                untampered warranty seal policy.
              </span>
            </label>

            {!canCheckoutDirectly(summary.totalUnits) && (
              <div className="mt-4 space-y-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="font-semibold">
                  3-Unit Minimum for Direct Checkout ({unitsNeededForDirectCheckout(summary.totalUnits)} more{' '}
                  {unitsNeededForDirectCheckout(summary.totalUnits) === 1 ? 'unit' : 'units'} needed)
                </div>
                <p className="leading-relaxed opacity-90">
                  Mix any products in your cart to reach 3 total units, or start a 3-unit Group Buy pool so other buyers fill the remaining slots.
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <Link to="/catalog">
                    <Button size="sm" variant="secondary">
                      Add More Items
                    </Button>
                  </Link>
                  <Link
                    to={
                      items.length === 1
                        ? `/group-buy?variant=${items[0].variant.id}&qty=${Math.min(2, items[0].qty)}`
                        : '/group-buy'
                    }
                  >
                    <Button size="sm" variant="accent">
                      <Users className="h-3.5 w-3.5" />
                      <span>Use Group Buy</span>
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4">
                <FeedbackBanner tone="error">{error}</FeedbackBanner>
              </div>
            )}

            <Button
              type="button"
              size="lg"
              className="mt-5 w-full"
              disabled={!canCheckoutDirectly(summary.totalUnits)}
              loading={submitting}
              onClick={() => void handlePlaceOrder()}
            >
              Confirm Order &amp; Reserve Stock
            </Button>

            <div className="mt-4 flex items-start gap-2 text-xs text-ink-muted">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Stock stays reserved for 60 minutes while you complete your corporate bank transfer.
              </span>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
};

export const DealerOrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const { setVariantQuantity } = useCart();
  const [statusTab, setStatusTab] = useState<'all' | 'in_progress' | 'completed' | 'closed'>('all');
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [reorderMsg, setReorderMsg] = useState<string | null>(null);

  const { data: orders = [], isLoading, error } = useQuery<OrderRow[]>({
    queryKey: ['dealer-orders-all'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data, error: err } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });
      if (err) throw new Error(err.message);
      return (data ?? []) as OrderRow[];
    },
  });

  const inProgressCount = useMemo(
    () =>
      orders.filter((o) =>
        ['awaiting_payment', 'payment_review', 'partially_paid', 'paid', 'partially_fulfilled'].includes(o.status)
      ).length,
    [orders]
  );
  const completedCount = useMemo(
    () => orders.filter((o) => o.status === 'fulfilled').length,
    [orders]
  );
  const closedCount = useMemo(
    () => orders.filter((o) => ['expired', 'cancelled', 'disputed'].includes(o.status)).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    if (statusTab === 'in_progress') {
      return orders.filter((o) =>
        ['awaiting_payment', 'payment_review', 'partially_paid', 'paid', 'partially_fulfilled'].includes(o.status)
      );
    }
    if (statusTab === 'completed') {
      return orders.filter((o) => o.status === 'fulfilled');
    }
    if (statusTab === 'closed') {
      return orders.filter((o) => ['expired', 'cancelled', 'disputed'].includes(o.status));
    }
    return orders;
  }, [orders, statusTab]);

  const handleReorderOrder = async (orderId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setReorderingId(orderId);
    setReorderMsg(null);
    try {
      const { data: orderItems, error: oiErr } = await supabase
        .from('order_items')
        .select('variant_id, title_snapshot, qty')
        .eq('order_id', orderId);
      if (oiErr) throw new Error(oiErr.message);

      const variantIds = Array.from(
        new Set((orderItems ?? []).map((i: { variant_id: string }) => i.variant_id))
      );
      if (variantIds.length === 0) {
        setReorderMsg('No reorderable items were found on this order.');
        return;
      }

      const { data: liveVariants, error: varErr } = await supabase
        .from('product_variants')
        .select(
          'id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active, products(title)'
        )
        .in('id', variantIds)
        .eq('is_active', true);
      if (varErr) throw new Error(varErr.message);

      const byId = new Map<string, ProductVariantRow & { products?: { title: string } | null }>();
      for (const v of (liveVariants ?? []) as unknown as Array<ProductVariantRow & { products?: { title: string } | null }>) {
        byId.set(v.id, v);
      }

      let addedLines = 0;
      let skippedLines = 0;
      for (const item of (orderItems ?? []) as Array<{ variant_id: string; title_snapshot: string; qty: number }>) {
        const live = byId.get(item.variant_id);
        if (!live || live.available_qty <= 0) {
          skippedLines += 1;
          continue;
        }
        const safeQty = Math.min(item.qty, live.available_qty);
        setVariantQuantity(live, live.products?.title || item.title_snapshot, safeQty);
        addedLines += 1;
      }

      if (addedLines === 0) {
        setReorderMsg('None of the items from this past order are currently in stock.');
        return;
      }
      if (skippedLines > 0) {
        setReorderMsg(`Loaded ${addedLines} in-stock item(s) into your cart (${skippedLines} out of stock).`);
      }
      navigate('/app/cart');
    } catch (err) {
      setReorderMsg(err instanceof Error ? err.message : 'Unable to reload past order.');
    } finally {
      setReorderingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Orders & Transfers"
        subtitle="Track order status, submit bank transfer receipts, reorder past lots in one click, and download serial manifests."
      />

      {reorderMsg && <FeedbackBanner tone="info">{reorderMsg}</FeedbackBanner>}

      {orders.length > 0 && (
        <TabBar
          activeId={statusTab}
          onChange={(id) => setStatusTab(id as typeof statusTab)}
          tabs={[
            { id: 'all', label: 'All Orders', badge: orders.length },
            { id: 'in_progress', label: 'In Progress', badge: inProgressCount },
            { id: 'completed', label: 'Completed', badge: completedCount },
            { id: 'closed', label: 'Expired / Cancelled', badge: closedCount },
          ]}
        />
      )}

      {isLoading ? (
        <StateBlock mode="loading" title="Loading orders" />
      ) : error ? (
        <StateBlock
          mode="error"
          title="Could not load orders"
          description={error instanceof Error ? error.message : ''}
        />
      ) : filteredOrders.length === 0 ? (
        <StateBlock
          mode="empty"
          title={orders.length === 0 ? 'No orders yet' : 'No orders in this tab'}
          description={
            orders.length === 0
              ? 'Your wholesale orders and bank transfer histories will appear here.'
              : 'Switch tabs above to view your other orders.'
          }
          action={
            orders.length === 0 ? (
              <Link to="/catalog">
                <Button size="sm">Browse Catalog</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => (
            <div
              key={order.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
            >
              <Link to={`/app/orders/${order.id}`} className="min-w-0 flex-1">
                <div className="font-mono-tabular text-sm font-semibold text-ink hover:text-accent">
                  {order.order_number}
                </div>
                <div className="mt-1 text-xs text-ink-muted">
                  Placed{' '}
                  {new Date(order.created_at).toLocaleDateString('en-NG', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                  {' / '}Paid {formatNairaFromKobo(order.paid_kobo)} of{' '}
                  {formatNairaFromKobo(order.total_kobo)}
                </div>
              </Link>
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge tone={orderStatusTone(order.status)}>
                  {formatOrderStatus(order.status)}
                </StatusBadge>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={reorderingId === order.id}
                  onClick={() => void handleReorderOrder(order.id)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reorder</span>
                </Button>
                <Link to={`/app/orders/${order.id}`}>
                  <Button size="sm" variant="secondary">
                    Open
                  </Button>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const DealerOrderDetailPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile, organization } = useAuth();
  const { setVariantQuantity } = useCart();

  const [reordering, setReordering] = useState(false);
  const [senderBank, setSenderBank] = useState('');
  const [senderName, setSenderName] = useState('');
  const [amountNaira, setAmountNaira] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['dealer-order-detail', orderId],
    enabled: Boolean(orderId),
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !orderId) return null;
      const [orderRes, itemsRes, subsRes, accountsRes, shipmentsRes, invRes] = await Promise.all([
        supabase
          .from('orders')
          .select(
            'id, order_number, buyer_user_id, organization_id, subtotal_kobo, shipping_fee_kobo, vat_kobo, store_credit_applied_kobo, total_kobo, paid_kobo, delivery_risk_mode, delivery_address, status, hold_expires_at, hold_priority_granted, paid_at, created_at'
          )
          .eq('id', orderId)
          .maybeSingle(),
        supabase
          .from('order_items')
          .select('id, order_id, variant_id, sku_snapshot, title_snapshot, spec_snapshot, qty, picked_qty, unit_price_kobo, line_total_kobo, tier_applied')
          .eq('order_id', orderId),
        supabase
          .from('payment_submissions')
          .select('id, order_id, sender_bank, sender_name, amount_kobo, transfer_session_id, original_filename, status, review_notes, created_at')
          .eq('order_id', orderId)
          .order('created_at', { ascending: false }),
        supabase
          .from('payment_accounts')
          .select('id, bank_name, account_name, account_number, currency, channel_code, is_active, is_live_enabled')
          .eq('is_active', true)
          .eq('is_live_enabled', true),
        supabase
          .from('shipments')
          .select(
            'id, shipment_number, status, fulfillment_type, carrier_name, waybill_number, shipment_pickup_secrets(pickup_pin_display_for_buyer), shipment_items(id, serialized_units(imei_1, serial_no, seal_id, battery_health_pct))'
          )
          .eq('order_id', orderId)
          .order('created_at', { ascending: false }),
        supabase
          .from('invoices')
          .select('invoice_number, date_of_supply, supplier_legal_name, supplier_cac, supplier_tin, buyer_legal_name, buyer_address, buyer_tin, subtotal_kobo, vat_rate_bps, vat_kobo, total_kobo')
          .eq('order_id', orderId)
          .maybeSingle(),
      ]);
      if (orderRes.error) throw new Error(orderRes.error.message);
      return {
        order: orderRes.data as OrderRow | null,
        items: (itemsRes.data ?? []) as OrderItemRow[],
        submissions: (subsRes.data ?? []) as PaymentSubmissionRow[],
        accounts: (accountsRes.data ?? []) as PaymentAccountRow[],
        invoice: invRes.data ?? null,
        shipments: (shipmentsRes.data ?? []) as unknown as Array<{
          id: string;
          shipment_number: string;
          status: string;
          fulfillment_type: string;
          carrier_name: string | null;
          waybill_number: string | null;
          shipment_pickup_secrets?:
            | { pickup_pin_display_for_buyer?: string | null }
            | Array<{ pickup_pin_display_for_buyer?: string | null }>
            | null;
          shipment_items?: Array<{
            id: string;
            serialized_units?:
              | {
                  imei_1: string | null;
                  serial_no: string | null;
                  seal_id: string | null;
                  battery_health_pct: number | null;
                }
              | Array<{
                  imei_1: string | null;
                  serial_no: string | null;
                  seal_id: string | null;
                  battery_health_pct: number | null;
                }>
              | null;
          }>;
        }>,
      };
    },
  });

  const handleSubmitTranche = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    setFormErr(null);

    if (!data?.order || !user || !proofFile) {
      setFormErr('Please attach your bank transfer receipt image or PDF before submitting.');
      return;
    }

    const amountKobo = nairaInputToKobo(amountNaira);
    if (amountKobo <= 0) {
      setFormErr('Enter a valid Naira amount.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setUploading(true);
    try {
      const asset = await uploadSignedCloudinaryAsset({
        purpose: 'payment_proof',
        recordId: data.order.id,
        file: proofFile,
      });

      const { error: insErr } = await supabase.from('payment_submissions').insert({
        order_id: data.order.id,
        submitted_by: user.id,
        payment_account_id: data.accounts[0]?.id ?? null,
        sender_bank: senderBank.trim(),
        sender_name: senderName.trim(),
        amount_kobo: amountKobo,
        transfer_session_id: sessionId.trim().toUpperCase(),
        cloudinary_public_id: asset.publicId,
        cloudinary_resource_type: asset.resourceType === 'raw' ? 'raw' : 'image',
        original_filename: asset.originalFilename,
      });

      if (insErr) {
        setFormErr(
          insErr.message.includes('transfer_session_id')
            ? 'This transfer session ID has already been submitted.'
            : insErr.message
        );
        return;
      }

      setSenderBank('');
      setSenderName('');
      setAmountNaira('');
      setSessionId('');
      setProofFile(null);
      setFormMsg('Transfer receipt submitted for verification.');
      await queryClient.invalidateQueries({ queryKey: ['dealer-order-detail', orderId] });
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to upload transfer receipt.');
    } finally {
      setUploading(false);
    }
  };

  const handleReorderThisOrder = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !data?.items?.length) return;
    setReordering(true);
    setFormErr(null);
    setFormMsg(null);
    try {
      const variantIds = Array.from(new Set(data.items.map((i) => i.variant_id)));
      const { data: liveVariants, error: varErr } = await supabase
        .from('product_variants')
        .select(
          'id, product_id, sku, storage_label, color_label, sim_spec, network_lock, grade, packaging_type, unit_price_kobo, available_qty, is_warranty_eligible, is_mixed_clearance_lot, is_active, products(title)'
        )
        .in('id', variantIds)
        .eq('is_active', true);
      if (varErr) throw new Error(varErr.message);

      const byId = new Map<string, ProductVariantRow & { products?: { title: string } | null }>();
      for (const v of (liveVariants ?? []) as unknown as Array<ProductVariantRow & { products?: { title: string } | null }>) {
        byId.set(v.id, v);
      }

      let added = 0;
      for (const item of data.items) {
        const live = byId.get(item.variant_id);
        if (!live || live.available_qty <= 0) continue;
        setVariantQuantity(live, live.products?.title || item.title_snapshot, Math.min(item.qty, live.available_qty));
        added += 1;
      }

      if (added === 0) {
        setFormErr('None of the items from this order are currently in stock.');
        return;
      }
      navigate('/app/cart');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Unable to reorder items.');
    } finally {
      setReordering(false);
    }
  };

  const handleExportManifestCsv = () => {
    if (!data?.order) return;
    const header = 'OrderNumber,SKU,Title,Specification,OrderedQty,PickedQty,UnitPriceNGN\n';
    const rows = data.items
      .map(
        (i) =>
          `${data.order!.order_number},"${i.sku_snapshot}","${i.title_snapshot}","${i.spec_snapshot}",${i.qty},${i.picked_qty},${(i.unit_price_kobo / 100).toFixed(2)}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.order.order_number}_manifest.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading) return <StateBlock mode="loading" title="Loading order details" />;
  if (error || !data?.order) {
    return (
      <StateBlock
        mode="error"
        title="Order not found"
        description={error instanceof Error ? error.message : 'Unable to locate this order.'}
      />
    );
  }

  const { order, items, submissions, accounts, shipments, invoice } = data;
  const remainingKobo = Math.max(0, order.total_kobo - order.paid_kobo);
  const canSubmitProof = ['awaiting_payment', 'partially_paid', 'payment_review'].includes(order.status);
  const confirmedSub = submissions.find((s) => s.status === 'confirmed') ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={`Order ${order.order_number}`}
        subtitle={
          order.hold_expires_at && canSubmitProof
            ? `${formatDeliveryMode(order.delivery_risk_mode)} · Reserved until ${new Date(order.hold_expires_at).toLocaleString('en-NG')}`
            : formatDeliveryMode(order.delivery_risk_mode)
        }
        actions={
          <>
            <StatusBadge tone={orderStatusTone(order.status)}>
              {formatOrderStatus(order.status)}
            </StatusBadge>
            {invoice && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  openPrintableTaxInvoice({
                    invoiceNumber: String(invoice.invoice_number),
                    orderNumber: order.order_number,
                    dateOfSupply: String(invoice.date_of_supply),
                    supplierLegalName: String(invoice.supplier_legal_name || 'MyElectrade Nigeria Limited'),
                    supplierCac: invoice.supplier_cac ? String(invoice.supplier_cac) : null,
                    supplierTin: invoice.supplier_tin ? String(invoice.supplier_tin) : null,
                    buyerLegalName: String(invoice.buyer_legal_name),
                    buyerAddress: invoice.buyer_address ? String(invoice.buyer_address) : null,
                    buyerTin: invoice.buyer_tin ? String(invoice.buyer_tin) : null,
                    subtotalKobo: Number(invoice.subtotal_kobo),
                    vatRateBps: Number(invoice.vat_rate_bps ?? 750),
                    vatKobo: Number(invoice.vat_kobo),
                    totalKobo: Number(invoice.total_kobo),
                    items: items.map((i) => ({
                      title: i.title_snapshot,
                      spec: i.spec_snapshot,
                      qty: i.qty,
                      unitPriceKobo: i.unit_price_kobo,
                      lineTotalKobo: i.line_total_kobo,
                    })),
                  })
                }
              >
                <Printer className="h-4 w-4" />
                <span>Tax Invoice</span>
              </Button>
            )}
            {confirmedSub && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  openPrintablePaymentReceipt({
                    orderNumber: order.order_number,
                    buyerName: organization?.legal_name || profile?.full_name || user?.email || 'Buyer',
                    amountKobo: confirmedSub.amount_kobo,
                    senderBank: confirmedSub.sender_bank,
                    senderName: confirmedSub.sender_name,
                    transferRef: confirmedSub.transfer_session_id,
                    confirmedAt: confirmedSub.created_at,
                  })
                }
              >
                <Printer className="h-4 w-4" />
                <span>Receipt</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" loading={reordering} onClick={() => void handleReorderThisOrder()}>
              <RotateCcw className="h-4 w-4" />
              <span>Reorder</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportManifestCsv}>
              <Download className="h-4 w-4" />
              <span>Export CSV Manifest</span>
            </Button>
          </>
        }
      />

      {canSubmitProof && (
        <SectionCard
          title="Corporate Bank Transfer Details"
          description="Pay in one transfer or split across multiple tranches. Upload each receipt below."
        >
          {accounts.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Corporate bank settlement details are not active yet. Message our support desk for assistance.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {accounts.map((acc) => (
                <div key={acc.id} className="rounded-lg border border-line bg-surface-soft p-4">
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <Building2 className="h-3.5 w-3.5 text-accent" />
                    <span>{acc.bank_name}</span>
                  </div>
                  <div className="mt-1.5 font-mono-tabular text-xl font-bold text-ink">
                    {acc.account_number}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-accent">{acc.account_name}</div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 grid gap-3 rounded-lg border border-line bg-surface-soft p-4 sm:grid-cols-3">
            <div>
              <div className="text-xs text-ink-muted">Order Total</div>
              <div className="mt-0.5 font-mono-tabular text-base font-bold text-ink">
                {formatNairaFromKobo(order.total_kobo)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-muted">Confirmed Paid</div>
              <div className="mt-0.5 font-mono-tabular text-base font-bold text-accent">
                {formatNairaFromKobo(order.paid_kobo)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-muted">Balance Remaining</div>
              <div className="mt-0.5 font-mono-tabular text-base font-bold text-ink">
                {formatNairaFromKobo(remainingKobo)}
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmitTranche} className="mt-5 space-y-4 border-t border-line pt-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLASS}>Sender Bank</label>
                <input
                  type="text"
                  required
                  value={senderBank}
                  onChange={(e) => setSenderBank(e.target.value)}
                  placeholder="e.g., GTBank, Access, Zenith"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Sender Account Name</label>
                <input
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Exact name on the sending account"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Amount Transferred (NGN)</label>
                <input
                  type="text"
                  required
                  value={amountNaira}
                  onChange={(e) => setAmountNaira(e.target.value)}
                  placeholder="e.g., 1500000"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Transfer Session ID / Reference</label>
                <input
                  type="text"
                  required
                  value={sessionId}
                  onChange={(e) => setSessionId(e.target.value)}
                  placeholder="Unique bank receipt reference"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
            </div>

            <FileUploadField
              id="payment-proof-upload"
              label="Transfer Receipt"
              hint="JPG, PNG, WebP, or PDF up to 10 MB"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              file={proofFile}
              onChange={setProofFile}
            />

            {formErr && <FeedbackBanner tone="error">{formErr}</FeedbackBanner>}
            {formMsg && <FeedbackBanner tone="success">{formMsg}</FeedbackBanner>}

            <div className="flex justify-end">
              <Button type="submit" loading={uploading}>
                <Upload className="h-4 w-4" />
                <span>Submit Payment Receipt</span>
              </Button>
            </div>
          </form>
        </SectionCard>
      )}

      <SectionCard title={`Submitted Payments (${submissions.length})`}>
        {submissions.length === 0 ? (
          <p className="text-sm text-ink-muted">No transfer receipts uploaded for this order yet.</p>
        ) : (
          <div className="divide-y divide-line">
            {submissions.map((sub) => (
              <div key={sub.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <div>
                  <div className="text-sm font-semibold text-ink">
                    {sub.sender_bank} ({sub.sender_name})
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-xs text-ink-muted">
                    Ref: {sub.transfer_session_id} · {sub.original_filename}
                  </div>
                  {sub.review_notes && (
                    <div className="mt-1 text-xs text-ink-muted">Note: {sub.review_notes}</div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-tabular text-sm font-semibold text-ink">
                    {formatNairaFromKobo(sub.amount_kobo)}
                  </span>
                  <StatusBadge
                    tone={
                      sub.status === 'confirmed'
                        ? 'success'
                        : sub.status === 'rejected'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {formatPaymentStatus(sub.status)}
                  </StatusBadge>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Order Items">
        <div className="divide-y divide-line">
          {items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div>
                <div className="text-sm font-semibold text-ink">{item.title_snapshot}</div>
                <div className="mt-0.5 text-xs text-ink-muted">
                  <span className="font-mono-tabular">{item.sku_snapshot}</span> · {item.spec_snapshot}
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <div className="text-sm font-semibold text-ink">
                  {item.qty} units ({item.picked_qty} packed)
                </div>
                <div className="text-xs text-accent">{formatNairaFromKobo(item.line_total_kobo)}</div>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      {shipments.length > 0 && (
        <SectionCard title="Shipments, Pickup PIN & Serialized Devices">
          <div className="space-y-4">
            {shipments.map((sh) => {
              const secretObj = Array.isArray(sh.shipment_pickup_secrets)
                ? sh.shipment_pickup_secrets[0]
                : sh.shipment_pickup_secrets;
              const activePin = secretObj?.pickup_pin_display_for_buyer;
              return (
                <div key={sh.id} className="rounded-lg border border-line bg-surface-soft p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-mono-tabular text-sm font-semibold text-ink">
                        {sh.shipment_number}
                      </div>
                      <div className="text-xs text-ink-muted">
                        {formatDeliveryMode(sh.fulfillment_type)}
                        {sh.carrier_name ? ` · ${sh.carrier_name}` : ''}
                        {sh.waybill_number ? ` · Waybill ${sh.waybill_number}` : ''}
                      </div>
                    </div>
                    <StatusBadge tone="info">{formatShipmentStatus(sh.status)}</StatusBadge>
                  </div>
                  {activePin && (
                    <div className="mt-3 rounded-lg border border-accent/40 bg-tint p-4">
                      <div className="text-xs font-semibold text-accent">
                        One-Time Hub Pickup PIN (Share only with your authorized runner)
                      </div>
                      <div className="mt-1 font-mono-tabular text-2xl font-bold tracking-[0.25em] text-ink">
                        {activePin}
                      </div>
                    </div>
                  )}
                  {(sh.shipment_items ?? []).length > 0 && (
                    <div className="mt-3 divide-y divide-line rounded-lg border border-line bg-surface text-xs">
                      {(sh.shipment_items ?? []).map((si) => {
                        const unit = Array.isArray(si.serialized_units)
                          ? si.serialized_units[0]
                          : si.serialized_units;
                        return (
                          <div key={si.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 font-mono-tabular">
                            <span className="font-semibold text-ink">
                              {unit?.imei_1 || unit?.serial_no || 'Accessory Item'}
                            </span>
                            <span className="text-ink-muted">
                              Seal: {unit?.seal_id || 'Pending'} · Battery: {unit?.battery_health_pct ?? 'N/A'}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SectionCard>
      )}
    </div>
  );
};

export const DealerWarrantyPage: React.FC = () => {
  const { user, organization } = useAuth();
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [issue, setIssue] = useState('');
  const [activationLockOff, setActivationLockOff] = useState(false);
  const [sealIntact, setSealIntact] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: claims = [], isLoading, refetch } = useQuery({
    queryKey: ['dealer-warranty-claims'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('warranty_claims')
        .select('id, rma_number, issue_description, resolution_notes, status, created_at')
        .order('created_at', { ascending: false });
      return data ?? [];
    },
  });

  const { data: eligibleOrders = [] } = useQuery({
    queryKey: ['dealer-warranty-orders', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('orders')
        .select(
          'id, order_number, created_at, shipments(shipment_items(unit_id, serialized_units(id, imei_1, serial_no, seal_id)))'
        )
        .in('status', ['paid', 'partially_fulfilled', 'fulfilled', 'dispatched', 'delivered'])
        .order('created_at', { ascending: false })
        .limit(40);
      return (data ?? []) as unknown as Array<{
        id: string;
        order_number: string;
        created_at: string;
        shipments?: Array<{
          shipment_items?: Array<{
            unit_id: string | null;
            serialized_units?:
              | { id: string; imei_1: string | null; serial_no: string | null; seal_id: string | null }
              | Array<{ id: string; imei_1: string | null; serial_no: string | null; seal_id: string | null }>
              | null;
          }>;
        }>;
      }>;
    },
  });

  const orderUnits = useMemo(() => {
    const ord = eligibleOrders.find((o) => o.id === selectedOrderId);
    if (!ord) return [];
    const list: Array<{ id: string; label: string }> = [];
    for (const sh of ord.shipments ?? []) {
      for (const si of sh.shipment_items ?? []) {
        const u = Array.isArray(si.serialized_units) ? si.serialized_units[0] : si.serialized_units;
        if (u?.id) {
          list.push({
            id: u.id,
            label: `${u.imei_1 || u.serial_no || u.id}${u.seal_id ? ` (Seal ${u.seal_id})` : ''}`,
          });
        }
      }
    }
    return list;
  }, [eligibleOrders, selectedOrderId]);

  const handleOpenRma = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setStatusErr(null);
    if (!activationLockOff || !sealIntact) {
      setStatusErr('Confirm both the intact warranty seal and that Activation Lock is turned off.');
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase || !user || !selectedOrderId || !selectedUnitId) {
      setStatusErr('Select an order and device IMEI from your fulfilled orders.');
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.from('warranty_claims').insert({
      order_id: selectedOrderId,
      unit_id: selectedUnitId,
      buyer_user_id: user.id,
      organization_id: organization?.id ?? null,
      issue_description: issue.trim(),
    });
    setSubmitting(false);
    if (error) {
      setStatusErr(error.message);
    } else {
      setStatusMsg('Warranty claim submitted to our QA inspection team.');
      setIssue('');
      setSelectedUnitId('');
      await refetch();
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Warranty Claims"
        subtitle="Coverage: Grade A+ (90 days), Grade A (60 days), Grade B (30 days). Grade D clearance units carry no warranty."
      />

      <SectionCard title="Submit a Warranty Claim">
        <form onSubmit={handleOpenRma} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLASS}>Order Number</label>
              <select
                required
                value={selectedOrderId}
                onChange={(e) => {
                  setSelectedOrderId(e.target.value);
                  setSelectedUnitId('');
                }}
                className={SELECT_CLASS}
              >
                <option value="">Select a fulfilled order</option>
                {eligibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_number}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Device IMEI / Serial Number</label>
              <select
                required
                value={selectedUnitId}
                disabled={!selectedOrderId}
                onChange={(e) => setSelectedUnitId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">
                  {selectedOrderId
                    ? orderUnits.length > 0
                      ? 'Select device from order'
                      : 'No dispatched devices found on this order'
                    : 'Choose an order first'}
                </option>
                {orderUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Hardware Issue Description</label>
            <textarea
              rows={3}
              required
              value={issue}
              onChange={(e) => setIssue(e.target.value)}
              placeholder="Describe the hardware issue observed during inspection..."
              className={TEXTAREA_CLASS}
            />
          </div>

          <div className="space-y-2.5 text-sm text-ink-muted">
            <label className="flex items-center gap-2.5">
              <input type="checkbox" checked={sealIntact} onChange={(e) => setSealIntact(e.target.checked)} />
              <span>The holographic warranty seal sticker is intact and untampered.</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={activationLockOff}
                onChange={(e) => setActivationLockOff(e.target.checked)}
              />
              <span>Activation Lock (Find My iPhone, iCloud, Google FRP, MDM) is completely turned off.</span>
            </label>
          </div>

          {statusErr && <FeedbackBanner tone="error">{statusErr}</FeedbackBanner>}
          {statusMsg && <FeedbackBanner tone="success">{statusMsg}</FeedbackBanner>}

          <div className="flex justify-end">
            <Button type="submit" loading={submitting}>
              Submit Claim
            </Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={`Claim History (${claims.length})`}>
        {isLoading ? (
          <StateBlock mode="loading" title="Loading warranty history" />
        ) : claims.length === 0 ? (
          <p className="text-sm text-ink-muted">No warranty claims recorded yet.</p>
        ) : (
          <div className="divide-y divide-line">
            {claims.map((c: Record<string, string | null>) => (
              <div key={String(c.id)} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                <div>
                  <div className="font-mono-tabular text-sm font-semibold text-ink">{c.rma_number}</div>
                  <div className="mt-0.5 text-xs text-ink-muted">{c.issue_description}</div>
                  {c.resolution_notes && (
                    <div className="mt-1 text-xs font-medium text-ink">
                      QA Note: {c.resolution_notes}
                    </div>
                  )}
                </div>
                <StatusBadge tone="info">{formatRmaStatus(String(c.status))}</StatusBadge>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};

export const DealerAccountPage: React.FC = () => {
  const { user, profile, organization, refreshAccountData, signOutAllDevices } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [editFullName, setEditFullName] = useState(profile?.full_name ?? '');
  const [editPhone, setEditPhone] = useState(profile?.phone ?? '');
  const [editWhatsapp, setEditWhatsapp] = useState(profile?.whatsapp_phone ?? '');
  const [editCity, setEditCity] = useState(profile?.city ?? '');
  const [editState, setEditState] = useState(profile?.state ?? '');
  const [editAccountType, setEditAccountType] = useState<'dealer' | 'corporate' | 'individual'>(
    profile?.account_type ?? 'dealer'
  );
  const [orgLegalName, setOrgLegalName] = useState(organization?.legal_name ?? '');
  const [orgTradingName, setOrgTradingName] = useState(organization?.trading_name ?? '');
  const [orgAddress, setOrgAddress] = useState(organization?.business_address ?? '');
  const [orgCac, setOrgCac] = useState(organization?.cac_number ?? '');
  const [orgTin, setOrgTin] = useState(organization?.tin ?? '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [repName, setRepName] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [repIdLast4, setRepIdLast4] = useState('');
  const [kybDocType, setKybDocType] = useState<'cac_certificate' | 'tin_certificate' | 'director_id'>('cac_certificate');
  const [kybBusinessNameInput, setKybBusinessNameInput] = useState(
    organization?.legal_name || organization?.trading_name || ''
  );
  const [kybFile, setKybFile] = useState<File | null>(null);
  const [uploadingKyb, setUploadingKyb] = useState(false);
  const initialTab = searchParams.get('tab');
  const [accountTab, setAccountTab] = useState<'profile' | 'verification' | 'runners'>(
    initialTab === 'verification' || initialTab === 'runners' ? initialTab : 'profile'
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const completion = computeProfileCompletion(profile, organization);
  const isAccountTypeLocked = organization?.kyb_status === 'verified';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    setSavingProfile(true);
    setMsg(null);
    setErrMsg(null);

    const effectiveAccountType = isAccountTypeLocked
      ? (profile?.account_type ?? editAccountType)
      : editAccountType;

    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        full_name: editFullName.trim() || null,
        phone: editPhone.trim() || null,
        whatsapp_phone: editWhatsapp.trim() || editPhone.trim() || null,
        city: editCity.trim() || null,
        state: editState.trim() || null,
        account_type: effectiveAccountType,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (profErr) {
      setSavingProfile(false);
      setErrMsg(profErr.message);
      return;
    }

    if (editAccountType !== 'individual') {
      const effectiveName = (orgLegalName.trim() || orgTradingName.trim());
      if (organization) {
        const { error: orgUpdErr } = await supabase
          .from('organizations')
          .update({
            legal_name: effectiveName || organization.legal_name,
            trading_name: orgTradingName.trim() || effectiveName || organization.trading_name,
            business_address: orgAddress.trim() || null,
            cac_number: orgCac.trim() || null,
            tin: orgTin.trim() || null,
            city: editCity.trim() || null,
            state: editState.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', organization.id);
        if (orgUpdErr) {
          setSavingProfile(false);
          setErrMsg(orgUpdErr.message);
          return;
        }
      } else if (effectiveName) {
        const { error: orgErr } = await supabase.from('organizations').insert({
          owner_user_id: user.id,
          legal_name: effectiveName,
          trading_name: orgTradingName.trim() || effectiveName,
          business_address: orgAddress.trim() || null,
          cac_number: orgCac.trim() || null,
          tin: orgTin.trim() || null,
          city: editCity.trim() || null,
          state: editState.trim() || null,
        });
        if (orgErr) {
          setSavingProfile(false);
          setErrMsg(orgErr.message);
          return;
        }
      }
    }

    await refreshAccountData();
    setSavingProfile(false);
    setMsg('Account settings saved.');
  };

  const handleUploadKyb = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    setMsg(null);
    setErrMsg(null);

    if (!supabase || !user) return;
    if (!kybFile) {
      setErrMsg('Please select your CAC certificate, TIN certificate, or Director ID file first.');
      return;
    }

    setUploadingKyb(true);
    try {
      let targetOrgId = organization?.id ?? null;

      // Auto-create organization if user skipped Step 3 during onboarding
      if (!targetOrgId) {
        const resolvedName = (
          kybBusinessNameInput.trim() ||
          orgLegalName.trim() ||
          orgTradingName.trim()
        );
        if (!resolvedName) {
          throw new Error('Enter your registered business or shop name before uploading your document.');
        }

        const { data: createdOrg, error: orgCreateErr } = await supabase
          .from('organizations')
          .insert({
            owner_user_id: user.id,
            legal_name: resolvedName,
            trading_name: resolvedName,
            cac_number: orgCac.trim() || null,
            tin: orgTin.trim() || null,
            business_address: orgAddress.trim() || null,
            city: editCity.trim() || null,
            state: editState.trim() || null,
          })
          .select('id')
          .single();

        if (orgCreateErr || !createdOrg) {
          throw new Error(orgCreateErr?.message ?? 'Unable to create your business profile.');
        }
        targetOrgId = createdOrg.id;
        setOrgLegalName(resolvedName);
        setOrgTradingName(resolvedName);
      }

      if (!targetOrgId) {
        throw new Error('Unable to resolve your business profile.');
      }

      const asset = await uploadSignedCloudinaryAsset({
        purpose: 'kyb_document',
        recordId: targetOrgId,
        file: kybFile,
      });

      const { error } = await supabase.from('kyb_submissions').insert({
        organization_id: targetOrgId,
        submitted_by: user.id,
        document_type: kybDocType,
        cloudinary_public_id: asset.publicId,
        cloudinary_resource_type: asset.resourceType === 'raw' ? 'raw' : 'image',
        original_filename: asset.originalFilename,
      });
      if (error) throw new Error(error.message);

      setKybFile(null);
      setMsg('Verification document submitted. Our team will review it and alert you here and by email.');
      await refreshAccountData();
      await queryClient.invalidateQueries({ queryKey: ['dealer-kyb-history'] });
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to upload verification document.');
    } finally {
      setUploadingKyb(false);
    }
  };

  const { data: pickupReps = [] } = useQuery({
    queryKey: ['dealer-pickup-reps', organization?.id],
    enabled: Boolean(organization?.id),
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !organization) return [];
      const { data } = await supabase
        .from('authorized_pickup_reps')
        .select('id, full_name, phone, id_type, id_last4, is_active, created_at')
        .eq('organization_id', organization.id)
        .order('created_at', { ascending: false });
      return data ?? [];
    },
  });

  const { data: kybHistory = [] } = useQuery({
    queryKey: ['dealer-kyb-history', organization?.id],
    enabled: Boolean(organization?.id),
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !organization) return [];
      const { data } = await supabase
        .from('kyb_submissions')
        .select('id, document_type, original_filename, status, review_notes, created_at')
        .eq('organization_id', organization.id)
        .order('created_at', { ascending: false });
      return data ?? [];
    },
  });

  const handleAddRep = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !organization || !user) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.from('authorized_pickup_reps').insert({
      organization_id: organization.id,
      full_name: repName.trim(),
      phone: repPhone.trim(),
      id_type: 'NIN',
      id_last4: repIdLast4.trim().slice(-4),
      created_by: user.id,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setRepName('');
      setRepPhone('');
      setRepIdLast4('');
      setMsg('Authorized pickup representative added.');
      await queryClient.invalidateQueries({ queryKey: ['dealer-pickup-reps', organization.id] });
    }
  };

  const handleRevokeRep = async (repId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase || !organization) return;
    await supabase
      .from('authorized_pickup_reps')
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq('id', repId);
    await queryClient.invalidateQueries({ queryKey: ['dealer-pickup-reps', organization.id] });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Account & Verification"
        subtitle="Update your profile, upload CAC verification documents, and manage authorized pickup runners."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void signOutAllDevices()}>
            Sign Out All Devices
          </Button>
        }
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      <TabBar
        activeId={accountTab}
        onChange={(id) => {
          const next = id as 'profile' | 'verification' | 'runners';
          setAccountTab(next);
          setSearchParams(next === 'profile' ? {} : { tab: next }, { replace: true });
        }}
        tabs={[
          { id: 'profile', label: 'Profile & Business', badge: `${completion.percent}%` },
          {
            id: 'verification',
            label: 'CAC Verification',
            badge: organization?.kyb_status === 'verified' ? 'Verified' : undefined,
          },
          ...(editAccountType !== 'individual'
            ? [{ id: 'runners', label: 'Pickup Runners', badge: pickupReps.filter((r: Record<string, unknown>) => Boolean(r.is_active)).length }]
            : []),
        ]}
      />

      {accountTab === 'profile' && (
      <SectionCard
        title="Profile & Business Details"
        description={profile?.email}
        badge={
          <StatusBadge tone={completion.isComplete ? 'success' : 'warning'}>
            {completion.percent}% Complete
          </StatusBadge>
        }
      >
        <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={LABEL_CLASS}>Account Type</label>
            <select
              value={editAccountType}
              disabled={isAccountTypeLocked}
              onChange={(e) => setEditAccountType(e.target.value as 'dealer' | 'corporate' | 'individual')}
              className={SELECT_CLASS}
            >
              <option value="dealer">Wholesale Reseller</option>
              <option value="corporate">Corporate Buyer</option>
              <option value="individual">Individual Buyer</option>
            </select>
            {isAccountTypeLocked && (
              <p className="mt-1.5 text-xs text-ink-muted">
                Locked after business verification. Contact our support desk if you need to change entity type.
              </p>
            )}
          </div>
          <div>
            <label className={LABEL_CLASS}>Full Name</label>
            <input
              type="text"
              value={editFullName}
              onChange={(e) => setEditFullName(e.target.value)}
              placeholder="Your full name"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Phone Number</label>
            <input
              type="tel"
              required
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>WhatsApp Number</label>
            <input
              type="tel"
              value={editWhatsapp}
              onChange={(e) => setEditWhatsapp(e.target.value)}
              placeholder="Same as phone if blank"
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>City</label>
            <input
              type="text"
              value={editCity}
              onChange={(e) => setEditCity(e.target.value)}
              placeholder="Enter city"
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>State</label>
            <input
              type="text"
              value={editState}
              onChange={(e) => setEditState(e.target.value)}
              placeholder="Enter state"
              className={INPUT_CLASS}
            />
          </div>

          {editAccountType === 'dealer' && (
            <>
              <div>
                <label className={LABEL_CLASS}>Shop or Trading Name</label>
                <input
                  type="text"
                  value={orgTradingName || orgLegalName}
                  onChange={(e) => {
                    setOrgTradingName(e.target.value);
                    setOrgLegalName(e.target.value);
                    setKybBusinessNameInput(e.target.value);
                  }}
                  placeholder="e.g., Prime Phones Wholesale"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>CAC Registration Number (Optional)</label>
                <input
                  type="text"
                  value={orgCac}
                  onChange={(e) => setOrgCac(e.target.value)}
                  placeholder="BN-XXXXXXX or RC-XXXXXXX"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Shop Address</label>
                <input
                  type="text"
                  value={orgAddress}
                  onChange={(e) => setOrgAddress(e.target.value)}
                  placeholder="Enter shop or plaza street address"
                  className={INPUT_CLASS}
                />
              </div>
            </>
          )}

          {editAccountType === 'corporate' && (
            <>
              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Registered Company Name (For VAT Invoices)</label>
                <input
                  type="text"
                  value={orgLegalName}
                  onChange={(e) => {
                    setOrgLegalName(e.target.value);
                    setKybBusinessNameInput(e.target.value);
                  }}
                  placeholder="e.g., Apex Systems Nigeria Limited"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>CAC RC Number</label>
                <input
                  type="text"
                  value={orgCac}
                  onChange={(e) => setOrgCac(e.target.value)}
                  placeholder="RC-XXXXXXX"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Tax Identification Number (TIN)</label>
                <input
                  type="text"
                  value={orgTin}
                  onChange={(e) => setOrgTin(e.target.value)}
                  placeholder="XXXXXXXX-0001"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Corporate Billing Address</label>
                <input
                  type="text"
                  value={orgAddress}
                  onChange={(e) => setOrgAddress(e.target.value)}
                  placeholder="Head office street address"
                  className={INPUT_CLASS}
                />
              </div>
            </>
          )}

          <div className="flex justify-end pt-2 sm:col-span-2">
            <Button type="submit" loading={savingProfile}>
              Save Profile Changes
            </Button>
          </div>
        </form>
      </SectionCard>
      )}

      {/* ALWAYS VISIBLE BUSINESS VERIFICATION (CAC / TIN / DIRECTOR ID) */}
      {accountTab === 'verification' && (
      <SectionCard
        title="Business Verification (CAC & Tax Documents)"
        description="Upload your CAC certificate, TIN certificate, or director ID to verify your business and raise your instant unpaid stock-hold limit to 50 units (custom limits up to 5,000 available via support)."
        badge={
          <StatusBadge
            tone={
              organization?.kyb_status === 'verified'
                ? 'success'
                : organization?.kyb_status === 'rejected'
                  ? 'danger'
                  : 'warning'
            }
          >
            {formatKybStatus(organization?.kyb_status ?? 'unverified')}
          </StatusBadge>
        }
      >
        {editAccountType === 'individual' ? (
          <div className="rounded-lg border border-line bg-surface-soft p-4 text-sm text-ink-muted">
            Business document verification is available for Wholesale Reseller and Corporate Buyer
            accounts. Switch your Account Type above and save to upload your CAC certificate.
          </div>
        ) : (
          <>
            <form onSubmit={handleUploadKyb} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {!organization && (
                  <div>
                    <label className={LABEL_CLASS}>Business or Shop Name</label>
                    <input
                      type="text"
                      required
                      value={kybBusinessNameInput}
                      onChange={(e) => setKybBusinessNameInput(e.target.value)}
                      placeholder="Enter your registered business name"
                      className={INPUT_CLASS}
                    />
                  </div>
                )}
                <div className={!organization ? '' : 'sm:col-span-2'}>
                  <label className={LABEL_CLASS}>Document Type</label>
                  <select
                    value={kybDocType}
                    onChange={(e) =>
                      setKybDocType(e.target.value as 'cac_certificate' | 'tin_certificate' | 'director_id')
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="cac_certificate">CAC Registration Certificate</option>
                    <option value="tin_certificate">Tax Identification Certificate (TIN)</option>
                    <option value="director_id">Director Government ID</option>
                  </select>
                </div>
              </div>

              <FileUploadField
                id="cac-kyb-upload"
                label="Upload Document"
                hint="PDF, JPG, PNG, or WebP up to 10 MB"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                file={kybFile}
                onChange={setKybFile}
              />

              <div className="flex justify-end">
                <Button type="submit" loading={uploadingKyb}>
                  <Upload className="h-4 w-4" />
                  <span>Submit Document for Review</span>
                </Button>
              </div>
            </form>

            {kybHistory.length > 0 && (
              <div className="mt-6 border-t border-line pt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Submitted Documents
                </h3>
                <div className="mt-2 divide-y divide-line">
                  {kybHistory.map((doc: Record<string, string | null>) => (
                    <div key={String(doc.id)} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <div className="text-sm font-medium text-ink">
                          {formatDocumentType(String(doc.document_type))}
                        </div>
                        <div className="text-xs text-ink-muted">{String(doc.original_filename)}</div>
                        {doc.review_notes && (
                          <div className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
                            Reviewer note: {doc.review_notes}
                          </div>
                        )}
                      </div>
                      <StatusBadge
                        tone={
                          doc.status === 'approved'
                            ? 'success'
                            : doc.status === 'rejected'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {formatKybStatus(String(doc.status))}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </SectionCard>
      )}

      {accountTab === 'runners' && editAccountType !== 'individual' && (
        <SectionCard
          title={
            editAccountType === 'corporate'
              ? 'Authorized Procurement Pickup Representatives'
              : 'Authorized Hub Pickup Runners'
          }
          description="Only listed representatives with your one-time 6-digit PIN can collect packed orders."
        >
          {!organization ? (
            <p className="text-sm text-ink-muted">
              Save your business or shop name above to add authorized pickup representatives.
            </p>
          ) : (
            <>
              <form onSubmit={handleAddRep} className="grid gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={repName}
                  onChange={(e) => setRepName(e.target.value)}
                  placeholder="Full name"
                  className={INPUT_CLASS}
                />
                <input
                  type="tel"
                  required
                  value={repPhone}
                  onChange={(e) => setRepPhone(e.target.value)}
                  placeholder="Phone number"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={repIdLast4}
                  onChange={(e) => setRepIdLast4(e.target.value)}
                  placeholder="Last 4 of NIN"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
                <Button type="submit">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Authorize</span>
                </Button>
              </form>

              {pickupReps.length > 0 && (
                <div className="mt-5 divide-y divide-line border-t border-line pt-2">
                  {pickupReps.map((rep: Record<string, string | boolean>) => (
                    <div key={String(rep.id)} className="flex items-center justify-between py-3">
                      <div>
                        <div className="text-sm font-medium text-ink">{String(rep.full_name)}</div>
                        <div className="font-mono-tabular text-xs text-ink-muted">
                          {String(rep.phone)} · NIN ending {String(rep.id_last4)}
                        </div>
                      </div>
                      {rep.is_active ? (
                        <Button variant="ghost" size="sm" onClick={() => void handleRevokeRep(String(rep.id))}>
                          <UserMinus className="h-3.5 w-3.5 text-red-600" />
                          <span className="text-red-600">Revoke</span>
                        </Button>
                      ) : (
                        <StatusBadge tone="danger">Revoked</StatusBadge>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </SectionCard>
      )}
    </div>
  );
};
