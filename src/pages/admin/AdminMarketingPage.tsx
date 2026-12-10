import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Flame,
  Mail,
  Megaphone,
  MessageSquare,
  Plus,
  Power,
  Send,
  Tag,
  Target,
  TestTube2,
  Users,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { formatNairaFromKobo, nairaInputToKobo } from '../../lib/money.ts';
import {
  computeCampaignMetrics,
  MARKETING_SEGMENT_LABELS,
  scoreWholesaleBuyer,
  triggerMarketingBroadcast,
  type MarketingSegmentCode,
} from '../../lib/marketing.ts';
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
  TEXTAREA_CLASS,
} from '../../components/ui/FormControls.tsx';

export const AdminMarketingPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canManageMarketing = hasPermission('crm:marketing:manage');
  const [activeTab, setActiveTab] = useState<'overview' | 'broadcasts' | 'promos' | 'scoring'>('overview');

  // New Broadcast Campaign Form
  const [campName, setCampName] = useState('');
  const [campSegment, setCampSegment] = useState<MarketingSegmentCode>('all_subscribed');
  const [campSubject, setCampSubject] = useState('');
  const [campPreview, setCampPreview] = useState('');
  const [campBody, setCampBody] = useState('');
  const [campCtaLabel, setCampCtaLabel] = useState('View Live Wholesale Stock');
  const [campCtaPath, setCampCtaPath] = useState('/catalog');
  const [campBudgetNaira, setCampBudgetNaira] = useState('0');
  const [campInApp, setCampInApp] = useState(true);
  const [savingCamp, setSavingCamp] = useState(false);

  // Test Email & Broadcast Sending State
  const [testEmailByCampId, setTestEmailByCampId] = useState<Record<string, string>>({});
  const [busyCampId, setBusyCampId] = useState<string | null>(null);

  // New Promo Code Form
  const [promoCode, setPromoCode] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoType, setPromoType] = useState<'percentage' | 'fixed_kobo'>('percentage');
  const [promoValue, setPromoValue] = useState('2.5');
  const [promoMinOrderNaira, setPromoMinOrderNaira] = useState('500000');
  const [promoMaxUses, setPromoMaxUses] = useState('50');
  const [promoExpiresAt, setPromoExpiresAt] = useState('');
  const [promoCampaignId, setPromoCampaignId] = useState('');
  const [savingPromo, setSavingPromo] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-marketing-hub'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return null;

      const [campsRes, promosRes, profilesRes, ordersRes, waitlistRes, productsRes] = await Promise.all([
        supabase
          .from('marketing_campaigns')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('promo_codes')
          .select('*, marketing_campaigns(name)')
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('profiles')
          .select('id, email, full_name, phone, account_type, marketing_opt_in, marketing_bounced, engagement_score, organizations!owner_user_id(legal_name, kyb_status)')
          .order('created_at', { ascending: false })
          .limit(400),
        supabase
          .from('orders')
          .select('id, buyer_user_id, total_kobo, paid_kobo, status, attributed_campaign_id, created_at')
          .limit(600),
        supabase
          .from('stock_demand_requests')
          .select('user_id')
          .eq('status', 'open'),
        supabase
          .from('products')
          .select('id, slug, title')
          .eq('is_published', true)
          .order('title'),
      ]);

      return {
        campaigns: campsRes.data ?? [],
        promos: promosRes.data ?? [],
        profiles: profilesRes.data ?? [],
        orders: ordersRes.data ?? [],
        waitlists: waitlistRes.data ?? [],
        products: productsRes.data ?? [],
      };
    },
  });

  // Compute live Buyer Scores (0-100) + Smart Segment Counts
  const { scoredBuyers, segmentCounts, campaignRevenueMap } = useMemo(() => {
    const ordersByBuyer = new Map<
      string,
      { nonCancelled: number; paid: number; paidKobo: number; lastOrderIso: string | null }
    >();
    const campRev = new Map<string, { revenueKobo: number; conversions: number }>();

    for (const o of (data?.orders ?? []) as Array<Record<string, unknown>>) {
      const uid = String(o.buyer_user_id);
      const status = String(o.status);
      const isCancelled = status === 'cancelled' || status === 'expired';
      const isPaid = ['paid', 'partially_fulfilled', 'fulfilled'].includes(status);

      const cur = ordersByBuyer.get(uid) ?? { nonCancelled: 0, paid: 0, paidKobo: 0, lastOrderIso: null };
      if (!isCancelled) cur.nonCancelled += 1;
      if (isPaid) {
        cur.paid += 1;
        cur.paidKobo += Number(o.paid_kobo || 0);
      }
      const created = String(o.created_at);
      if (!cur.lastOrderIso || new Date(created).getTime() > new Date(cur.lastOrderIso).getTime()) {
        cur.lastOrderIso = created;
      }
      ordersByBuyer.set(uid, cur);

      if (o.attributed_campaign_id && isPaid) {
        const cid = String(o.attributed_campaign_id);
        const cStat = campRev.get(cid) ?? { revenueKobo: 0, conversions: 0 };
        cStat.revenueKobo += Number(o.paid_kobo || 0);
        cStat.conversions += 1;
        campRev.set(cid, cStat);
      }
    }

    const waitlistSet = new Set(
      (data?.waitlists ?? []).map((w: { user_id: string | null }) => w.user_id).filter(Boolean)
    );

    const counts: Record<MarketingSegmentCode, number> = {
      all_subscribed: 0,
      verified_resellers: 0,
      vip_buyers: 0,
      dormant_30d: 0,
      restock_waitlist: 0,
      account_dealer: 0,
      account_corporate: 0,
      account_individual: 0,
    };

    const buyers = (data?.profiles ?? []).map((p: Record<string, unknown>) => {
      const uid = String(p.id);
      const orgs = (p.organizations as Array<{ legal_name: string; kyb_status: string }> | null) ?? [];
      const kybVerified = orgs.some((o) => o.kyb_status === 'verified');
      const ord = ordersByBuyer.get(uid) ?? { nonCancelled: 0, paid: 0, paidKobo: 0, lastOrderIso: null };
      const score = scoreWholesaleBuyer({
        totalNonCancelledOrders: ord.nonCancelled,
        paidOrders: ord.paid,
        totalPaidKobo: ord.paidKobo,
        lastOrderAtIso: ord.lastOrderIso,
        kybVerified,
        engagementScore: Number(p.engagement_score || 0),
      });

      const optedIn = p.marketing_opt_in !== false && !p.marketing_bounced;
      if (optedIn) {
        counts.all_subscribed += 1;
        if (kybVerified) counts.verified_resellers += 1;
        if (score.isVip) counts.vip_buyers += 1;
        if (score.isDormant) counts.dormant_30d += 1;
        if (waitlistSet.has(uid)) counts.restock_waitlist += 1;
        if (p.account_type === 'dealer') counts.account_dealer += 1;
        if (p.account_type === 'corporate') counts.account_corporate += 1;
        if (p.account_type === 'individual') counts.account_individual += 1;
      }

      return {
        id: uid,
        name: String(p.full_name || p.email),
        email: String(p.email),
        accountType: String(p.account_type || 'dealer'),
        orgName: orgs[0]?.legal_name || null,
        kybVerified,
        paidKobo: ord.paidKobo,
        paidOrders: ord.paid,
        lastOrderIso: ord.lastOrderIso,
        optedIn,
        ...score,
      };
    });

    buyers.sort((a, b) => b.score - a.score || b.paidKobo - a.paidKobo);
    return { scoredBuyers: buyers, segmentCounts: counts, campaignRevenueMap: campRev };
  }, [data]);

  const aggregateStats = useMemo(() => {
    const camps = (data?.campaigns ?? []) as Array<Record<string, unknown>>;
    const sentCamps = camps.filter((c) => c.status === 'sent');
    const recipients = sentCamps.reduce((s, c) => s + Number(c.recipient_count || 0), 0);
    const delivered = sentCamps.reduce((s, c) => s + Number(c.delivered_count || 0), 0);
    const opened = sentCamps.reduce((s, c) => s + Number(c.opened_count || 0), 0);
    const clicked = sentCamps.reduce((s, c) => s + Number(c.clicked_count || 0), 0);
    const bounced = sentCamps.reduce((s, c) => s + Number(c.bounced_count || 0), 0);
    const spendKobo = camps.reduce(
      (s, c) => s + Number(c.actual_spend_kobo || c.budget_kobo || 0),
      0
    );
    let attributedRevenueKobo = 0;
    let conversions = 0;
    for (const v of campaignRevenueMap.values()) {
      attributedRevenueKobo += v.revenueKobo;
      conversions += v.conversions;
    }

    return {
      sentCount: sentCamps.length,
      attributedRevenueKobo,
      ...computeCampaignMetrics({
        recipientCount: recipients,
        deliveredCount: delivered,
        openedCount: opened,
        clickedCount: clicked,
        bouncedCount: bounced,
        spendKobo,
        attributedRevenueKobo,
        conversions,
      }),
    };
  }, [data?.campaigns, campaignRevenueMap]);

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    setSavingCamp(true);
    setMsg(null);
    setErrMsg(null);

    const { error } = await supabase.from('marketing_campaigns').insert({
      name: campName.trim(),
      subject: campSubject.trim(),
      preview_text: campPreview.trim() || null,
      body_text: campBody.trim(),
      cta_label: campCtaLabel.trim() || 'View Live Wholesale Stock',
      cta_path: campCtaPath.trim() || '/catalog',
      target_segment: campSegment,
      send_in_app_alert: campInApp,
      budget_kobo: nairaInputToKobo(campBudgetNaira || '0'),
      created_by: user.id,
    });
    setSavingCamp(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      setCampName('');
      setCampSubject('');
      setCampPreview('');
      setCampBody('');
      setCampBudgetNaira('0');
      setMsg('Broadcast draft saved. Send a test email to yourself first, then click Broadcast Now.');
      await queryClient.invalidateQueries({ queryKey: ['admin-marketing-hub'] });
    }
  };

  const handleRunBroadcast = async (campaignId: string, mode: 'test' | 'broadcast') => {
    setBusyCampId(campaignId);
    setMsg(null);
    setErrMsg(null);

    const res = await triggerMarketingBroadcast({
      campaignId,
      mode,
      testEmail: mode === 'test' ? (testEmailByCampId[campaignId] || user?.email || '').trim() : undefined,
    });
    setBusyCampId(null);

    if (!res.sent) {
      setErrMsg(res.error || 'Unable to execute broadcast.');
    } else if (mode === 'test') {
      setMsg(`Test email sent to ${(testEmailByCampId[campaignId] || user?.email || '').trim()}. Check your inbox to preview.`);
    } else {
      setMsg(`Broadcast complete: delivered to ${res.recipients ?? 0} segmented buyers (${res.emailsSent ?? 0} emails dispatched).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-marketing-hub'] });
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    setSavingPromo(true);
    setMsg(null);
    setErrMsg(null);

    const cleanCode = (promoCode.trim() || `MET-${Math.random().toString(36).slice(2, 8)}`).toUpperCase();
    const numericVal =
      promoType === 'percentage'
        ? Math.min(5000, Math.max(10, Math.round((parseFloat(promoValue) || 0) * 100))) // bps
        : nairaInputToKobo(promoValue);

    const { error } = await supabase.from('promo_codes').insert({
      code: cleanCode,
      description: promoDesc.trim(),
      discount_type: promoType,
      discount_value: numericVal,
      min_order_kobo: nairaInputToKobo(promoMinOrderNaira || '0'),
      max_uses: promoMaxUses.trim() ? Math.max(1, parseInt(promoMaxUses, 10)) : null,
      expires_at: promoExpiresAt ? new Date(promoExpiresAt).toISOString() : null,
      campaign_id: promoCampaignId || null,
      created_by: user.id,
    });
    setSavingPromo(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      setPromoCode('');
      setPromoDesc('');
      setMsg(`Promo code ${cleanCode} created.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-marketing-hub'] });
    }
  };

  const handleTogglePromo = async (promoId: string, currentlyActive: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { error } = await supabase
      .from('promo_codes')
      .update({ is_active: !currentlyActive, updated_at: new Date().toISOString() })
      .eq('id', promoId);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(currentlyActive ? 'Promo code paused.' : 'Promo code activated.');
      await queryClient.invalidateQueries({ queryKey: ['admin-marketing-hub'] });
    }
  };

  const hotCount = scoredBuyers.filter((b) => b.tier === 'VIP / HOT').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Marketing, Broadcasts & Buyer Scoring"
        subtitle="Announce fresh stock arrivals to segmented resellers via mail.myelectrade.com, manage promo codes, and track buyer health scores."
      />

      <TabBar
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as typeof activeTab)}
        tabs={[
          { id: 'overview', label: 'Segments & ROI', badge: segmentCounts.all_subscribed },
          { id: 'broadcasts', label: 'Stock Broadcasts', badge: data?.campaigns.length ?? 0 },
          { id: 'promos', label: 'Promo Codes', badge: data?.promos.length ?? 0 },
          { id: 'scoring', label: 'Buyer Scoring (0-100)', badge: hotCount },
        ]}
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      {/* 1. SEGMENTS & CAMPAIGN ROI OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Opted-In Audience</span>
                <Users className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
                {segmentCounts.all_subscribed}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                {segmentCounts.verified_resellers} verified · {segmentCounts.vip_buyers} VIP
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Sent Broadcasts</span>
                <Megaphone className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
                {aggregateStats.sentCount}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                Bounce rate: {aggregateStats.bounceRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Open &amp; Click Rate</span>
                <Mail className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
                {aggregateStats.openRatePct.toFixed(1)}%
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                Click rate: {aggregateStats.clickRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Attributed Revenue</span>
                <Target className="h-4 w-4 text-accent" />
              </div>
              <div className="mt-2 font-mono-tabular text-xl font-bold text-accent">
                {formatNairaFromKobo(aggregateStats.attributedRevenueKobo)}
              </div>
              <div className="mt-1 text-xs text-ink-muted">
                ROI: {aggregateStats.roiPct.toFixed(0)}%
              </div>
            </div>
          </div>

          <SectionCard
            title="Live Wholesale Smart Segments"
            description="Segments update automatically from buyer orders, CAC verification status, and restock demand requests."
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(Object.keys(MARKETING_SEGMENT_LABELS) as MarketingSegmentCode[]).map((code) => {
                const meta = MARKETING_SEGMENT_LABELS[code];
                return (
                  <div key={code} className="flex flex-col justify-between rounded-xl border border-line bg-surface-soft p-4">
                    <div>
                      <div className="text-xs font-semibold text-ink">{meta.label}</div>
                      <div className="mt-1 text-[11px] text-ink-muted">{meta.description}</div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
                      <span className="font-mono-tabular text-lg font-bold text-accent">
                        {segmentCounts[code]}
                      </span>
                      {canManageMarketing && (
                        <button
                          type="button"
                          onClick={() => {
                            setCampSegment(code);
                            setActiveTab('broadcasts');
                          }}
                          className="text-xs font-semibold text-ink hover:text-accent"
                        >
                          Target -&gt;
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* 2. STOCK-ARRIVAL EMAIL & IN-APP BROADCASTS */}
      {activeTab === 'broadcasts' && (
        <div className="space-y-6">
          {canManageMarketing && (
            <SectionCard
              title="Draft Stock-Arrival or Clearance Broadcast"
              description="Compose a branded MyElectrade email (sent via mail.myelectrade.com) plus optional in-app Notification Center alert. Always send a test email to yourself before broadcasting."
            >
              <form onSubmit={handleCreateCampaign} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="lg:col-span-2">
                    <label className={LABEL_CLASS}>Internal Campaign Name</label>
                    <input
                      type="text"
                      required
                      value={campName}
                      onChange={(e) => setCampName(e.target.value)}
                      placeholder="e.g., Dec Container Arrival - iPhone 15 Pro Max Grade A+"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Target Buyer Segment</label>
                    <select
                      value={campSegment}
                      onChange={(e) => setCampSegment(e.target.value as MarketingSegmentCode)}
                      className={SELECT_CLASS}
                    >
                      {(Object.keys(MARKETING_SEGMENT_LABELS) as MarketingSegmentCode[]).map((code) => (
                        <option key={code} value={code}>
                          {MARKETING_SEGMENT_LABELS[code].label} ({segmentCounts[code]})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Campaign Budget (NGN)</label>
                    <input
                      type="text"
                      value={campBudgetNaira}
                      onChange={(e) => setCampBudgetNaira(e.target.value)}
                      placeholder="0"
                      className={`${INPUT_CLASS} font-mono-tabular`}
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>Email Subject Line</label>
                    <input
                      type="text"
                      required
                      value={campSubject}
                      onChange={(e) => setCampSubject(e.target.value)}
                      placeholder="Fresh Lot Cleared: 120x iPhone 15 Pro Max 256GB Ready for Dispatch"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Inbox Preview Text</label>
                    <input
                      type="text"
                      value={campPreview}
                      onChange={(e) => setCampPreview(e.target.value)}
                      placeholder="40-point QA passed, Factory Unlocked, step-ladder bulk pricing live"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label className={LABEL_CLASS}>Message Body</label>
                  <textarea
                    rows={4}
                    required
                    value={campBody}
                    onChange={(e) => setCampBody(e.target.value)}
                    placeholder="Share model list, cosmetic grades, SIM specs, starting bulk price, and pickup/cargo availability..."
                    className={TEXTAREA_CLASS}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className={LABEL_CLASS}>Button Label</label>
                    <input
                      type="text"
                      value={campCtaLabel}
                      onChange={(e) => setCampCtaLabel(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Destination Store Link</label>
                    <select
                      value={campCtaPath}
                      onChange={(e) => setCampCtaPath(e.target.value)}
                      className={SELECT_CLASS}
                    >
                      <option value="/catalog">Full Wholesale Store (/catalog)</option>
                      <option value="/catalog?category=smartphones">Smartphones (/catalog?category=smartphones)</option>
                      <option value="/catalog?category=laptops">Laptops (/catalog?category=laptops)</option>
                      <option value="/catalog?category=tablets">Tablets (/catalog?category=tablets)</option>
                      <option value="/catalog?category=accessories">Accessories (/catalog?category=accessories)</option>
                      {(data?.products ?? []).map((pr: { id: string; slug: string; title: string }) => (
                        <option key={pr.id} value={`/catalog/${pr.slug}`}>
                          Product: {pr.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface-soft px-3.5 py-2.5 text-xs font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={campInApp}
                        onChange={(e) => setCampInApp(e.target.checked)}
                      />
                      <span>Also send In-App Notification Bell alert</span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="submit" loading={savingCamp}>
                    <Plus className="h-4 w-4" />
                    <span>Save Broadcast Draft</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard title={`Broadcast Campaigns (${data?.campaigns.length ?? 0})`}>
            {(data?.campaigns ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No broadcast campaigns drafted yet.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {(data?.campaigns ?? []).map((c: Record<string, unknown>) => {
                  const cid = String(c.id);
                  const status = String(c.status);
                  const seg = String(c.target_segment) as MarketingSegmentCode;
                  const rev = campaignRevenueMap.get(cid);
                  return (
                    <div key={cid} className="space-y-3 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">{String(c.name)}</span>
                            <StatusBadge tone={status === 'sent' ? 'success' : status === 'failed' ? 'danger' : 'warning'}>
                              {status.toUpperCase()}
                            </StatusBadge>
                            <StatusBadge tone="neutral">
                              {MARKETING_SEGMENT_LABELS[seg]?.label || seg}
                            </StatusBadge>
                          </div>
                          <div className="mt-1 text-ink-muted">Subject: {String(c.subject)}</div>
                          {status === 'sent' && (
                            <div className="mt-1 font-mono-tabular text-ink-muted">
                              Sent: {String(c.recipient_count)} · Opened: {String(c.opened_count)} · Clicked:{' '}
                              {String(c.clicked_count)} · Bounced: {String(c.bounced_count)}
                              {rev ? ` · Attributed: ${formatNairaFromKobo(rev.revenueKobo)}` : ''}
                            </div>
                          )}
                        </div>

                        {canManageMarketing && status === 'draft' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="email"
                              value={testEmailByCampId[cid] ?? user?.email ?? ''}
                              onChange={(ev) =>
                                setTestEmailByCampId((prev) => ({ ...prev, [cid]: ev.target.value }))
                              }
                              placeholder="Test email"
                              className="w-48 rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs"
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busyCampId === cid}
                              onClick={() => void handleRunBroadcast(cid, 'test')}
                            >
                              <TestTube2 className="h-3.5 w-3.5" />
                              <span>Send Test</span>
                            </Button>
                            <Button
                              size="sm"
                              loading={busyCampId === cid}
                              onClick={() => void handleRunBroadcast(cid, 'broadcast')}
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Broadcast Now</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 3. WHOLESALE PROMO CODES */}
      {activeTab === 'promos' && (
        <div className="space-y-6">
          {canManageMarketing && (
            <SectionCard
              title="Create Wholesale Promo Code"
              description="Issue usage-capped, expiring discount codes for trade shows, clearance drops, or dormant buyer win-back campaigns."
            >
              <form onSubmit={handleCreatePromo} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className={LABEL_CLASS}>Promo Code (Auto if blank)</label>
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="MET-VIP-50K"
                    className={`${INPUT_CLASS} font-mono-tabular uppercase`}
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className={LABEL_CLASS}>Description</label>
                  <input
                    type="text"
                    required
                    value={promoDesc}
                    onChange={(e) => setPromoDesc(e.target.value)}
                    placeholder="December Container Launch Promo"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Discount Type</label>
                  <select
                    value={promoType}
                    onChange={(e) => setPromoType(e.target.value as typeof promoType)}
                    className={SELECT_CLASS}
                  >
                    <option value="percentage">Percentage Off (%)</option>
                    <option value="fixed_kobo">Fixed Amount Off (NGN)</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>
                    {promoType === 'percentage' ? 'Discount % (e.g. 2.5)' : 'Discount Amount (NGN)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={promoValue}
                    onChange={(e) => setPromoValue(e.target.value)}
                    className={`${INPUT_CLASS} font-mono-tabular`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Minimum Order (NGN)</label>
                  <input
                    type="text"
                    value={promoMinOrderNaira}
                    onChange={(e) => setPromoMinOrderNaira(e.target.value)}
                    className={`${INPUT_CLASS} font-mono-tabular`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Max Uses &amp; Expiry</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      value={promoMaxUses}
                      onChange={(e) => setPromoMaxUses(e.target.value)}
                      placeholder="50"
                      className={`${INPUT_CLASS} font-mono-tabular w-20`}
                    />
                    <input
                      type="date"
                      value={promoExpiresAt}
                      onChange={(e) => setPromoExpiresAt(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Link to Campaign (Optional)</label>
                  <select
                    value={promoCampaignId}
                    onChange={(e) => setPromoCampaignId(e.target.value)}
                    className={SELECT_CLASS}
                  >
                    <option value="">Standalone Promo</option>
                    {(data?.campaigns ?? []).map((c: { id: string; name: string }) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end sm:col-span-2 lg:col-span-4">
                  <Button type="submit" loading={savingPromo}>
                    <Tag className="h-4 w-4" />
                    <span>Create Promo Code</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard title={`Active & Paused Promo Codes (${data?.promos.length ?? 0})`}>
            {(data?.promos ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No promo codes created yet.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {(data?.promos ?? []).map((p: Record<string, unknown>) => {
                  const pid = String(p.id);
                  const active = Boolean(p.is_active);
                  const labelVal =
                    p.discount_type === 'percentage'
                      ? `${(Number(p.discount_value) / 100).toFixed(1)}% off`
                      : `${formatNairaFromKobo(Number(p.discount_value))} off`;
                  return (
                    <div key={pid} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular text-sm font-bold text-ink">{String(p.code)}</span>
                          <StatusBadge tone="info">{labelVal}</StatusBadge>
                          <StatusBadge tone={active ? 'success' : 'neutral'}>
                            {active ? 'Active' : 'Paused'}
                          </StatusBadge>
                        </div>
                        <div className="mt-0.5 text-ink-muted">
                          {String(p.description)} · Min order {formatNairaFromKobo(Number(p.min_order_kobo || 0))} ·
                          Used {String(p.uses_count)}/{p.max_uses ? String(p.max_uses) : 'Unlimited'}
                        </div>
                      </div>
                      {canManageMarketing && (
                        <Button size="sm" variant="ghost" onClick={() => void handleTogglePromo(pid, active)}>
                          <Power className="h-3.5 w-3.5" />
                          <span>{active ? 'Pause' : 'Activate'}</span>
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 4. BUYER LEAD SCORING (0-100) */}
      {activeTab === 'scoring' && (
        <SectionCard
          title={`Wholesale Buyer Intelligence & Scoring (${scoredBuyers.length})`}
          description="Automatic 0-100 buyer score combining paid order frequency, payment reliability, recency, CAC verification, and VIP volume."
        >
          {scoredBuyers.length === 0 ? (
            <p className="text-sm text-ink-muted">No buyer accounts registered yet.</p>
          ) : (
            <div className="divide-y divide-line text-xs">
              {scoredBuyers.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular inline-flex items-center gap-1 rounded-md bg-surface-soft px-2 py-0.5 text-xs font-bold text-ink">
                        <Flame className={`h-3.5 w-3.5 ${b.score >= 75 ? 'text-accent' : 'text-ink-muted'}`} />
                        <span>{b.score} / 100</span>
                      </span>
                      <span className="text-sm font-semibold text-ink">{b.name}</span>
                      <StatusBadge
                        tone={
                          b.tier === 'VIP / HOT'
                            ? 'success'
                            : b.tier === 'DORMANT'
                              ? 'danger'
                              : b.tier === 'WARM'
                                ? 'info'
                                : 'neutral'
                        }
                      >
                        {b.tier}
                      </StatusBadge>
                      {b.orgName && <span className="text-ink-muted">({b.orgName})</span>}
                    </div>
                    <div className="mt-1 text-ink-muted">
                      Paid LTV: <strong className="font-mono-tabular text-ink">{formatNairaFromKobo(b.paidKobo)}</strong> ·{' '}
                      {b.paidOrders} paid orders · Reliability {b.paymentReliabilityPct}% · Next: {b.recommendation}
                    </div>
                  </div>
                  <Link to={`/admin/messages?buyer=${b.id}`}>
                    <Button size="sm" variant="secondary">
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>Message</span>
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
};
