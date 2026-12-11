import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  LogOut,
  MessageSquareShare,
  Plus,
  Users,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import type { DeliveryRiskMode, ProductCategory } from '../../lib/database.types.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import {
  buildGroupBuyInviteUrl,
  buildGroupBuyWhatsAppMessage,
  DELIVERY_FEE_KOBO_BY_MODE,
  formatPoolCountdown,
} from '../../lib/groupBuy.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
} from '../../components/ui/FormControls.tsx';

interface PoolJoinedRow {
  id: string;
  pool_code: string;
  product_id: string;
  variant_id: string;
  creator_user_id: string;
  creator_display_name: string;
  target_units: number;
  filled_units: number;
  unit_price_snapshot_kobo: number;
  is_public: boolean;
  status: 'open' | 'completed' | 'expired' | 'cancelled';
  expires_at: string;
  completed_at: string | null;
  created_at: string;
  products?: {
    title: string;
    brand: string;
    slug: string;
    category: ProductCategory;
    product_media?: Array<{ cloudinary_url: string; media_role: string }>;
  } | null;
  product_variants?: {
    sku: string;
    storage_label: string;
    color_label: string;
    sim_spec: string;
    grade: string;
    packaging_type: string;
    unit_price_kobo: number;
    available_qty: number;
  } | null;
}

interface MyMembershipRow {
  id: string;
  pool_id: string;
  qty: number;
  status: 'committed' | 'order_created' | 'left' | 'expired';
  order_id: string | null;
  delivery_risk_mode: DeliveryRiskMode;
  group_buy_pools: PoolJoinedRow | null;
}

interface StartableVariantRow {
  id: string;
  sku: string;
  storage_label: string;
  color_label: string;
  sim_spec: string;
  grade: string;
  unit_price_kobo: number;
  available_qty: number;
  products: { id: string; title: string; brand: string; is_published: boolean } | null;
}

const CATEGORY_FALLBACK_IMG: Record<string, string> = {
  smartphones: '/store/cat-smartphones.jpg',
  laptops: '/store/cat-laptops.jpg',
  tablets: '/store/cat-tablets.jpg',
  accessories: '/store/cat-accessories.jpg',
};

const DELIVERY_OPTIONS: Array<{ value: DeliveryRiskMode; label: string; feeLabel: string }> = [
  { value: 'hub_pickup', label: 'Warehouse Hub Pickup', feeLabel: 'Free' },
  { value: 'lagos_bonded_delivery', label: 'Local Hub Bonded Dispatch', feeLabel: 'NGN 5,000' },
  { value: 'interstate_buyer_risk', label: 'Interstate Cargo', feeLabel: 'NGN 12,000' },
  { value: 'interstate_insured', label: 'Insured Interstate Cargo', feeLabel: 'NGN 15,000' },
];

export const GroupBuyPage: React.FC = () => {
  const { poolCode } = useParams<{ poolCode?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile, organization } = useAuth();
  const configured = isSupabaseConfigured();

  const preselectVariantId = searchParams.get('variant') ?? '';
  const preselectQty = searchParams.get('qty') === '2' ? 2 : 1;

  const [showCreateForm, setShowCreateForm] = useState(Boolean(preselectVariantId));
  const [startVariantId, setStartVariantId] = useState(preselectVariantId);
  const [startQty, setStartQty] = useState<1 | 2>(preselectQty);
  const [startIsPublic, setStartIsPublic] = useState(true);

  const [joinQty, setJoinQty] = useState<1 | 2>(1);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryRiskMode>('hub_pickup');
  const [selectedHubId, setSelectedHubId] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(
    organization?.business_address ||
      [profile?.city, profile?.state].filter(Boolean).join(', ')
  );

  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['group-buy-hub', poolCode ?? '', user?.id ?? 'anon'],
    enabled: configured,
    staleTime: 20_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return {
          featuredPool: null as PoolJoinedRow | null,
          openPools: [] as PoolJoinedRow[],
          myMemberships: [] as MyMembershipRow[],
          startableVariants: [] as StartableVariantRow[],
          hubs: [] as Array<{ id: string; name: string; city: string; state: string; address: string }>,
        };
      }

      const poolSelect =
        'id, pool_code, product_id, variant_id, creator_user_id, creator_display_name, target_units, filled_units, unit_price_snapshot_kobo, is_public, status, expires_at, completed_at, created_at, products(title, brand, slug, category, product_media(cloudinary_url, media_role)), product_variants(sku, storage_label, color_label, sim_spec, grade, packaging_type, unit_price_kobo, available_qty)';

      const [featuredRes, openRes, myRes, variantsRes, hubsRes] = await Promise.all([
        poolCode
          ? supabase
              .from('group_buy_pools')
              .select(poolSelect)
              .eq('pool_code', poolCode.trim().toUpperCase())
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabase
          .from('group_buy_pools')
          .select(poolSelect)
          .eq('status', 'open')
          .eq('is_public', true)
          .gt('expires_at', new Date().toISOString())
          .order('filled_units', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(30),
        user
          ? supabase
              .from('group_buy_members')
              .select(`id, pool_id, qty, status, order_id, delivery_risk_mode, group_buy_pools(${poolSelect})`)
              .eq('user_id', user.id)
              .in('status', ['committed', 'order_created'])
              .order('joined_at', { ascending: false })
              .limit(20)
          : Promise.resolve({ data: [] }),
        supabase
          .from('product_variants')
          .select('id, sku, storage_label, color_label, sim_spec, grade, unit_price_kobo, available_qty, products!inner(id, title, brand, is_published)')
          .eq('is_active', true)
          .eq('products.is_published', true)
          .gte('available_qty', 3)
          .order('created_at', { ascending: false })
          .limit(80),
        supabase
          .from('warehouses')
          .select('id, name, city, state, address')
          .eq('is_active', true)
          .order('is_central_hub', { ascending: false })
          .order('name'),
      ]);

      return {
        featuredPool: (featuredRes.data ?? null) as unknown as PoolJoinedRow | null,
        openPools: (openRes.data ?? []) as unknown as PoolJoinedRow[],
        myMemberships: (myRes.data ?? []) as unknown as MyMembershipRow[],
        startableVariants: (variantsRes.data ?? []) as unknown as StartableVariantRow[],
        hubs: (hubsRes.data ?? []) as Array<{ id: string; name: string; city: string; state: string; address: string }>,
      };
    },
  });

  const activeHub =
    (data?.hubs ?? []).find((h) => h.id === selectedHubId) ?? (data?.hubs ?? [])[0] ?? null;

  const resolveDeliveryAddress = (): string => {
    if (deliveryMode === 'hub_pickup') {
      return activeHub
        ? `Hub Pickup: ${activeHub.name} (${activeHub.city}, ${activeHub.state})`
        : 'Hub Pickup: Primary Fulfillment Hub';
    }
    return deliveryAddress.trim() || [profile?.city, profile?.state].filter(Boolean).join(', ') || 'Delivery Address Pending';
  };

  const myJoinedPoolIds = useMemo(
    () => new Set((data?.myMemberships ?? []).map((m) => m.pool_id)),
    [data?.myMemberships]
  );

  const handleCopyInvite = (code: string) => {
    const url = buildGroupBuyInviteUrl(code);
    void navigator.clipboard.writeText(url);
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode(null), 2200);
  };

  const handleShareWhatsApp = (pool: PoolJoinedRow) => {
    const remaining = Math.max(0, pool.target_units - pool.filled_units);
    const spec = pool.product_variants
      ? `${pool.product_variants.storage_label} / ${pool.product_variants.color_label} / ${pool.product_variants.grade}`
      : 'Wholesale Spec';
    const text = buildGroupBuyWhatsAppMessage({
      productTitle: `${pool.products?.brand ?? ''} ${pool.products?.title ?? 'Electronics'}`.trim(),
      specLabel: spec,
      unitPriceKobo: pool.product_variants?.unit_price_kobo ?? pool.unit_price_snapshot_kobo,
      remainingSlots: remaining,
      poolCode: pool.pool_code,
      inviteUrl: buildGroupBuyInviteUrl(pool.pool_code),
    });
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleStartPool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/app/sign-in', { state: { from: `/group-buy${startVariantId ? `?variant=${startVariantId}&qty=${startQty}` : ''}` } });
      return;
    }
    if (!startVariantId) {
      setErrorMsg('Select a product option to start a 3-unit Group Buy pool.');
      return;
    }
    if (deliveryMode !== 'hub_pickup' && !deliveryAddress.trim()) {
      setErrorMsg('Enter your delivery street address and state.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);

    const { data: res, error } = await supabase.rpc('start_group_buy_pool', {
      p_variant_id: startVariantId,
      p_qty: startQty,
      p_delivery_risk_mode: deliveryMode,
      p_delivery_address: resolveDeliveryAddress(),
      p_shipping_fee_kobo: DELIVERY_FEE_KOBO_BY_MODE[deliveryMode],
      p_organization_id: organization?.id ?? null,
      p_is_public: startIsPublic,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    setShowCreateForm(false);
    setFeedback(`Group Buy pool ${res.pool_code} is open for 48 hours. Share the link below to fill the remaining ${3 - startQty} slot(s).`);
    await queryClient.invalidateQueries({ queryKey: ['group-buy-hub'] });
    navigate(`/group-buy/${res.pool_code}`, { replace: true });
  };

  const handleJoinPool = async (pool: PoolJoinedRow) => {
    if (!user) {
      navigate('/app/sign-in', { state: { from: `/group-buy/${pool.pool_code}` } });
      return;
    }
    const remainingSlots = Math.max(1, pool.target_units - pool.filled_units);
    const chosenQty = Math.min(joinQty, remainingSlots) as 1 | 2;
    if (deliveryMode !== 'hub_pickup' && !deliveryAddress.trim()) {
      setErrorMsg('Enter your delivery address before joining this pool.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);

    const { data: res, error } = await supabase.rpc('join_group_buy_pool', {
      p_pool_code: pool.pool_code,
      p_qty: chosenQty,
      p_delivery_risk_mode: deliveryMode,
      p_delivery_address: resolveDeliveryAddress(),
      p_shipping_fee_kobo: DELIVERY_FEE_KOBO_BY_MODE[deliveryMode],
      p_organization_id: organization?.id ?? null,
    });
    setBusy(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ['group-buy-hub'] });

    if (res?.status === 'completed') {
      if (res.my_order_id) {
        navigate(`/app/orders/${res.my_order_id}`, { replace: true });
        return;
      }
    }

    setFeedback(`Joined pool ${pool.pool_code} (${res.filled_units} of ${res.target_units} slots filled).`);
  };

  const handleLeavePool = async (poolId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedback(null);
    const { error } = await supabase.rpc('leave_group_buy_pool', { p_pool_id: poolId });
    setBusy(false);
    if (error) {
      setErrorMsg(error.message);
    } else {
      setFeedback('You left the open Group Buy pool. No payment was taken.');
      await queryClient.invalidateQueries({ queryKey: ['group-buy-hub'] });
    }
  };

  const renderDeliveryFields = () => (
    <div className="space-y-3 rounded-lg border border-line bg-surface-soft p-3.5 text-xs">
      <div className="font-semibold text-ink">Your Own Delivery Preference (Independent of Other Members)</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {DELIVERY_OPTIONS.map((opt) => (
          <label
            key={opt.value}
            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
              deliveryMode === opt.value
                ? 'border-accent bg-tint/40 font-semibold text-ink'
                : 'border-line bg-surface text-ink-muted'
            }`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name="gbDeliveryMode"
                checked={deliveryMode === opt.value}
                onChange={() => setDeliveryMode(opt.value)}
              />
              <span>{opt.label}</span>
            </span>
            <span className="font-mono-tabular">{opt.feeLabel}</span>
          </label>
        ))}
      </div>
      {deliveryMode === 'hub_pickup' && (data?.hubs ?? []).length > 0 && (
        <div>
          <label className={LABEL_CLASS}>Preferred Pickup Hub</label>
          <select
            value={activeHub?.id ?? ''}
            onChange={(e) => setSelectedHubId(e.target.value)}
            className={SELECT_CLASS}
          >
            {(data?.hubs ?? []).map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.city}, {h.state})
              </option>
            ))}
          </select>
        </div>
      )}
      {deliveryMode !== 'hub_pickup' && (
        <div>
          <label className={LABEL_CLASS}>Your Delivery Address</label>
          <input
            type="text"
            value={deliveryAddress}
            onChange={(e) => setDeliveryAddress(e.target.value)}
            placeholder="Street address, city, and state"
            className={INPUT_CLASS}
          />
        </div>
      )}
    </div>
  );

  const featuredPool = data?.featuredPool ?? null;
  const featuredRemaining = featuredPool
    ? Math.max(0, featuredPool.target_units - featuredPool.filled_units)
    : 0;
  const alreadyInFeatured = featuredPool ? myJoinedPoolIds.has(featuredPool.id) : false;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      {/* Clean Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-line pb-6 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <div className="text-xs font-medium text-accent">Buy Together / 3-Unit Wholesale Minimum</div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Group Buy Pools
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Direct wholesale checkout starts at 3 total units (mix any products). Only need 1 or 2
            units? Join an open 3-unit pool below or start one and share the link. Nobody transfers
            money until all 3 slots fill, and every member gets their own order, invoice, IMEI
            warranty, and delivery.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setShowCreateForm((v) => !v)}>
            <Plus className="h-4 w-4" />
            <span>{showCreateForm ? 'Close Form' : 'Start a Group Buy'}</span>
          </Button>
          <Link to="/catalog">
            <Button size="sm" variant="secondary">
              Browse Full Store
            </Button>
          </Link>
        </div>
      </div>

      {/* 3-Step Plain Explanation */}
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          {
            step: '1',
            title: 'Claim 1 or 2 slots',
            desc: 'Join an open pool or start one for any stocked device. Zero upfront transfer.',
          },
          {
            step: '2',
            title: 'Fill to 3 units in 48 hours',
            desc: 'Share your invite link on WhatsApp or let other MyElectrade shoppers grab the open slot.',
          },
          {
            step: '3',
            title: 'Separate orders & warranties',
            desc: 'Once 3/3 fills, each buyer gets their own order, 60-minute transfer hold, invoice, and Pickup PIN.',
          },
        ].map((item) => (
          <div key={item.step} className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-tint font-mono-tabular text-xs font-bold text-accent">
                {item.step}
              </span>
              <span className="text-xs font-semibold text-ink">{item.title}</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{item.desc}</p>
          </div>
        ))}
      </div>

      {feedback && (
        <div className="mt-5">
          <FeedbackBanner tone="success">{feedback}</FeedbackBanner>
        </div>
      )}
      {errorMsg && (
        <div className="mt-5">
          <FeedbackBanner tone="error">{errorMsg}</FeedbackBanner>
        </div>
      )}

      {/* DIRECT INVITE / FEATURED POOL CARD (/group-buy/:poolCode) */}
      {poolCode && (
        <section className="mt-6 rounded-xl border-2 border-accent/40 bg-surface p-5 shadow-card">
          {isLoading ? (
            <StateBlock mode="loading" title="Loading Group Buy invite..." />
          ) : !featuredPool ? (
            <StateBlock
              mode="empty"
              title={`Pool ${poolCode.toUpperCase()} not found`}
              description="This invite link may have expired or been cancelled. Browse active pools below or start a new one."
              action={
                <Link to="/group-buy">
                  <Button size="sm" variant="secondary">
                    View Open Pools
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  <img
                    src={
                      featuredPool.products?.product_media?.find((m) => m.media_role === 'studio_cover')
                        ?.cloudinary_url ||
                      featuredPool.products?.product_media?.[0]?.cloudinary_url ||
                      CATEGORY_FALLBACK_IMG[featuredPool.products?.category ?? 'smartphones']
                    }
                    alt={featuredPool.products?.title ?? 'Device'}
                    className="h-20 w-20 shrink-0 rounded-lg border border-line object-cover"
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-accent">
                        {featuredPool.pool_code}
                      </span>
                      <StatusBadge
                        tone={
                          featuredPool.status === 'completed'
                            ? 'success'
                            : featuredPool.status === 'open'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {featuredPool.status === 'open'
                          ? `${featuredPool.filled_units} / ${featuredPool.target_units} Slots Filled`
                          : featuredPool.status}
                      </StatusBadge>
                      {featuredPool.status === 'open' && (
                        <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                          <Clock className="h-3.5 w-3.5" />
                          {formatPoolCountdown(featuredPool.expires_at)}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-ink">
                      {featuredPool.products?.brand} {featuredPool.products?.title}
                    </h2>
                    <p className="text-xs text-ink-muted">
                      {featuredPool.product_variants?.storage_label} / {featuredPool.product_variants?.color_label} /{' '}
                      {featuredPool.product_variants?.grade} / {featuredPool.product_variants?.sim_spec}
                    </p>
                    <div className="mt-1.5 font-mono-tabular text-base font-bold text-ink">
                      {formatNairaFromKobo(
                        featuredPool.product_variants?.unit_price_kobo ?? featuredPool.unit_price_snapshot_kobo
                      )}{' '}
                      <span className="text-xs font-normal text-ink-muted">per unit (+ 7.5% VAT)</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleCopyInvite(featuredPool.pool_code)}
                  >
                    {copiedCode === featuredPool.pool_code ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-accent" />
                        <span>Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Invite Link</span>
                      </>
                    )}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => handleShareWhatsApp(featuredPool)}>
                    <MessageSquareShare className="h-3.5 w-3.5" />
                    <span>Share on WhatsApp</span>
                  </Button>
                </div>
              </div>

              {/* Slot Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-ink-muted">
                    Started by <strong className="text-ink">{featuredPool.creator_display_name}</strong>
                  </span>
                  <span className="font-mono-tabular font-semibold text-accent">
                    {featuredRemaining > 0
                      ? `${featuredRemaining} ${featuredRemaining === 1 ? 'slot' : 'slots'} left to complete`
                      : 'Pool completed'}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((featuredPool.filled_units / featuredPool.target_units) * 100))}%`,
                    }}
                  />
                </div>
              </div>

              {/* Join Controls */}
              {featuredPool.status === 'open' && featuredRemaining > 0 && !alreadyInFeatured && (
                <div className="space-y-4 border-t border-line pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-ink">How many units do you want?</span>
                      <div className="inline-flex rounded-lg border border-line bg-surface-soft p-0.5">
                        {([1, 2] as const)
                          .filter((q) => q <= featuredRemaining)
                          .map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => setJoinQty(q)}
                              className={`rounded-md px-3 py-1 font-semibold ${
                                Math.min(joinQty, featuredRemaining) === q
                                  ? 'bg-brand text-brand-ink'
                                  : 'text-ink-muted'
                              }`}
                            >
                              {q} {q === 1 ? 'Unit' : 'Units'}
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>

                  {user ? (
                    <>
                      {renderDeliveryFields()}
                      <div className="flex justify-end">
                        <Button loading={busy} onClick={() => void handleJoinPool(featuredPool)}>
                          <Users className="h-4 w-4" />
                          <span>
                            {Math.min(joinQty, featuredRemaining) === featuredRemaining
                              ? 'Join & Complete Group Buy (Create My Order)'
                              : `Join Pool (${Math.min(joinQty, featuredRemaining)} Unit)`}
                          </span>
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-soft p-4">
                      <span className="text-xs text-ink-muted">
                        Sign in with your 6-digit email code to claim your slot. You will return right back to this pool.
                      </span>
                      <Button
                        size="sm"
                        onClick={() =>
                          navigate('/app/sign-in', { state: { from: `/group-buy/${featuredPool.pool_code}` } })
                        }
                      >
                        Sign In to Join Pool
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {alreadyInFeatured && featuredPool.status === 'open' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-tint/40 p-3.5 text-xs">
                  <span className="font-medium text-ink">
                    You are in this pool. Share the WhatsApp invite link to fill the remaining {featuredRemaining}{' '}
                    {featuredRemaining === 1 ? 'slot' : 'slots'}.
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy}
                    onClick={() => void handleLeavePool(featuredPool.id)}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Leave Pool</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* START A NEW GROUP BUY POOL FORM */}
      {showCreateForm && (
        <section className="mt-6 rounded-xl border border-line bg-surface p-5 shadow-card">
          <h2 className="text-base font-bold text-ink">Start a New 3-Unit Group Buy Pool</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Choose any in-stock device (minimum 3 available units), claim 1 or 2 slots, and get an instant invite link valid for 48 hours.
          </p>

          <form onSubmit={handleStartPool} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Select Device &amp; Variant</label>
                <select
                  required
                  value={startVariantId}
                  onChange={(e) => setStartVariantId(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Choose an in-stock SKU (3+ units available)...</option>
                  {(data?.startableVariants ?? []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.products?.brand} {v.products?.title} ({v.storage_label} / {v.color_label} / {v.grade}) -{' '}
                      {formatNairaFromKobo(v.unit_price_kobo)} [{v.available_qty} in stock]
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Your Units</label>
                <select
                  value={startQty}
                  onChange={(e) => setStartQty(Number(e.target.value) as 1 | 2)}
                  className={SELECT_CLASS}
                >
                  <option value={1}>1 Unit (2 slots open for others)</option>
                  <option value={2}>2 Units (1 slot open for others)</option>
                </select>
              </div>
            </div>

            {renderDeliveryFields()}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={startIsPublic}
                  onChange={(e) => setStartIsPublic(e.target.checked)}
                />
                <span>List publicly on this page so other MyElectrade shoppers can help fill the pool faster</span>
              </label>
              <Button type="submit" loading={busy}>
                <Users className="h-4 w-4" />
                <span>{user ? 'Open 3-Unit Group Buy Pool' : 'Sign In & Start Pool'}</span>
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* MY POOLS (SIGNED-IN BUYERS) */}
      {user && (data?.myMemberships ?? []).length > 0 && (
        <section className="mt-8 space-y-3">
          <h2 className="text-base font-bold text-ink">Your Group Buy Pools</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {(data?.myMemberships ?? []).map((m) => {
              const p = m.group_buy_pools;
              if (!p) return null;
              return (
                <div
                  key={m.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular text-xs font-bold text-accent">
                          {p.pool_code}
                        </span>
                        <StatusBadge tone={p.status === 'completed' ? 'success' : 'info'}>
                          {p.status === 'completed'
                            ? 'Filled: Order Created'
                            : `${p.filled_units}/${p.target_units} Filled`}
                        </StatusBadge>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-ink">
                        {p.products?.brand} {p.products?.title}
                      </div>
                      <div className="text-xs text-ink-muted">
                        Your commitment: {m.qty} {m.qty === 1 ? 'unit' : 'units'} /{' '}
                        {p.product_variants?.storage_label} / {p.product_variants?.grade}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    {m.order_id ? (
                      <Link to={`/app/orders/${m.order_id}`}>
                        <Button size="sm">
                          <span>Open My Order &amp; Pay</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    ) : (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => handleShareWhatsApp(p)}>
                          <MessageSquareShare className="h-3.5 w-3.5" />
                          <span>Invite on WhatsApp</span>
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => handleCopyInvite(p.pool_code)}>
                          <Copy className="h-3.5 w-3.5" />
                          <span>{copiedCode === p.pool_code ? 'Copied' : 'Copy Link'}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busy}
                          onClick={() => void handleLeavePool(p.id)}
                        >
                          Leave
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* OPEN PUBLIC POOLS DIRECTORY */}
      <section className="mt-8 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink">
            Open Public Pools ({data?.openPools.length ?? 0})
          </h2>
          <span className="text-xs text-ink-muted">Join any pool below with 1 or 2 units</span>
        </div>

        {!configured ? (
          <StateBlock
            mode="empty"
            title="Live Group Buy pools connect via Supabase"
            description="Once connected, active buyer pools appear here automatically."
          />
        ) : isLoading ? (
          <StateBlock mode="loading" title="Loading open Group Buy pools..." />
        ) : (data?.openPools ?? []).length === 0 ? (
          <StateBlock
            mode="empty"
            title="No open public pools right now"
            description="Be the first to start a 3-unit Group Buy pool on any stocked phone, laptop, tablet, or accessory."
            action={
              <Button size="sm" onClick={() => setShowCreateForm(true)}>
                <Plus className="h-4 w-4" />
                <span>Start First Group Buy</span>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.openPools ?? []).map((pool) => {
              const remaining = Math.max(0, pool.target_units - pool.filled_units);
              const cover =
                pool.products?.product_media?.find((m) => m.media_role === 'studio_cover')
                  ?.cloudinary_url ||
                pool.products?.product_media?.[0]?.cloudinary_url ||
                CATEGORY_FALLBACK_IMG[pool.products?.category ?? 'smartphones'];

              return (
                <div
                  key={pool.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card"
                >
                  <div className="relative aspect-[16/10] border-b border-line bg-surface-soft">
                    <img
                      src={cover}
                      alt={pool.products?.title ?? 'Product'}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute left-3 top-3">
                      <StatusBadge tone="info">
                        {pool.filled_units} / {pool.target_units} slots filled
                      </StatusBadge>
                    </div>
                    <div className="absolute right-3 top-3 rounded-md bg-surface/95 px-2 py-0.5 font-mono-tabular text-[11px] font-medium text-ink">
                      {formatPoolCountdown(pool.expires_at)}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="text-xs text-ink-muted">
                      Started by {pool.creator_display_name} · {pool.pool_code}
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-ink">
                      {pool.products?.brand} {pool.products?.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {pool.product_variants?.storage_label} / {pool.product_variants?.color_label} /{' '}
                      {pool.product_variants?.grade}
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.min(100, Math.round((pool.filled_units / pool.target_units) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="mt-auto flex items-end justify-between border-t border-line pt-4">
                      <div>
                        <div className="text-[11px] text-ink-muted">
                          {remaining} {remaining === 1 ? 'slot' : 'slots'} left
                        </div>
                        <div className="font-mono-tabular text-base font-bold text-ink">
                          {formatNairaFromKobo(
                            pool.product_variants?.unit_price_kobo ?? pool.unit_price_snapshot_kobo
                          )}
                        </div>
                      </div>
                      <Link to={`/group-buy/${pool.pool_code}`}>
                        <Button size="sm">
                          <span>{myJoinedPoolIds.has(pool.id) ? 'View Pool' : 'Join Pool'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
