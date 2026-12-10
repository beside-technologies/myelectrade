import { getSupabaseClient } from './supabase.ts';

export type MarketingSegmentCode =
  | 'all_subscribed'
  | 'verified_resellers'
  | 'vip_buyers'
  | 'dormant_30d'
  | 'restock_waitlist'
  | 'account_dealer'
  | 'account_corporate'
  | 'account_individual';

export const MARKETING_SEGMENT_LABELS: Record<MarketingSegmentCode, { label: string; description: string }> = {
  all_subscribed: {
    label: 'All Subscribed Buyers',
    description: 'Every opted-in, non-bounced account on MyElectrade',
  },
  verified_resellers: {
    label: 'CAC-Verified Businesses',
    description: 'Approved dealers and corporates with 50-unit hold limits',
  },
  vip_buyers: {
    label: 'VIP High-Spend Buyers (NGN 5M+)',
    description: 'Auto-tagged accounts with NGN 5,000,000+ paid lifetime volume',
  },
  dormant_30d: {
    label: 'Dormant Buyers (30+ Days Silent)',
    description: 'Past buyers who have not placed a new order in over 30 days',
  },
  restock_waitlist: {
    label: 'Active Restock Waitlist',
    description: 'Buyers who submitted an open stock demand request',
  },
  account_dealer: {
    label: 'Wholesale Resellers',
    description: 'Accounts registered under the Wholesale Reseller profile',
  },
  account_corporate: {
    label: 'Corporate Buyers',
    description: 'Enterprise and institutional procurement accounts',
  },
  account_individual: {
    label: 'Individual Buyers',
    description: 'Direct personal/small-batch electronics buyers',
  },
};

export interface BuyerScoreResult {
  score: number; // 0-100
  tier: 'VIP / HOT' | 'WARM' | 'NURTURE' | 'DORMANT';
  isVip: boolean;
  isDormant: boolean;
  paymentReliabilityPct: number;
  recommendation: string;
}

/**
 * Pure 0-100 Wholesale Buyer Health & Readiness Score
 * Signals:
 * - Paid order frequency (up to 35 pts)
 * - Payment reliability % (up to 25 pts)
 * - Recency of last order or support activity <= 30 days (up to 20 pts)
 * - KYB Verified business + High LTV VIP volume >= NGN 5M (up to 20 pts)
 */
export function scoreWholesaleBuyer(input: {
  totalNonCancelledOrders: number;
  paidOrders: number;
  totalPaidKobo: number;
  lastOrderAtIso: string | null;
  kybVerified: boolean;
  engagementScore?: number;
  nowMs?: number;
}): BuyerScoreResult {
  const nowMs = input.nowMs ?? Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  let score = 0;

  // 1. Purchase frequency (up to 35 pts)
  score += Math.min(35, input.paidOrders * 7);

  // 2. Payment reliability (up to 25 pts)
  const paymentReliabilityPct =
    input.totalNonCancelledOrders > 0
      ? Math.round((input.paidOrders / input.totalNonCancelledOrders) * 100)
      : 0;
  if (input.totalNonCancelledOrders > 0) {
    score += Math.round((paymentReliabilityPct / 100) * 25);
  }

  // 3. Recency & email engagement (up to 20 pts)
  let daysSinceLastOrder: number | null = null;
  if (input.lastOrderAtIso) {
    daysSinceLastOrder = Math.max(
      0,
      Math.floor((nowMs - new Date(input.lastOrderAtIso).getTime()) / dayMs)
    );
    if (daysSinceLastOrder <= 14) score += 20;
    else if (daysSinceLastOrder <= 30) score += 14;
    else if (daysSinceLastOrder <= 60) score += 6;
  } else if ((input.engagementScore ?? 0) > 0) {
    score += Math.min(12, Math.round((input.engagementScore ?? 0) / 5));
  }

  // 4. Verified Business + VIP LTV bonus (up to 20 pts)
  const isVip = input.totalPaidKobo >= 500_000_000; // NGN 5,000,000+
  if (input.kybVerified) score += 10;
  if (isVip) score += 10;

  score = Math.min(100, Math.max(0, score));
  const isDormant = input.paidOrders > 0 && daysSinceLastOrder !== null && daysSinceLastOrder > 30;

  const tier: BuyerScoreResult['tier'] =
    score >= 75 ? 'VIP / HOT' : score >= 50 ? 'WARM' : isDormant ? 'DORMANT' : 'NURTURE';

  const recommendation =
    tier === 'VIP / HOT'
      ? 'Priority stock allocation & first-look container broadcasts'
      : tier === 'DORMANT'
        ? 'Trigger win-back call or targeted price-drop promo'
        : tier === 'WARM'
          ? 'Follow up with volume tier pricing or CAC upgrade'
          : 'Complete onboarding & send introductory wholesale catalog';

  return {
    score,
    tier,
    isVip,
    isDormant,
    paymentReliabilityPct,
    recommendation,
  };
}

export function computeCampaignMetrics(input: {
  recipientCount: number;
  deliveredCount: number;
  openedCount: number;
  clickedCount: number;
  bouncedCount: number;
  spendKobo: number;
  attributedRevenueKobo: number;
  conversions: number;
}) {
  const denom = Math.max(1, input.deliveredCount || input.recipientCount);
  const openRatePct = input.recipientCount > 0 ? (input.openedCount / denom) * 100 : 0;
  const clickRatePct = input.recipientCount > 0 ? (input.clickedCount / denom) * 100 : 0;
  const bounceRatePct = input.recipientCount > 0 ? (input.bouncedCount / Math.max(1, input.recipientCount)) * 100 : 0;
  const roiPct =
    input.attributedRevenueKobo > 0 && input.spendKobo > 0
      ? ((input.attributedRevenueKobo - input.spendKobo) / input.spendKobo) * 100
      : 0;
  const cpaKobo =
    input.conversions > 0 && input.spendKobo > 0
      ? Math.round(input.spendKobo / input.conversions)
      : 0;

  return { openRatePct, clickRatePct, bounceRatePct, roiPct, cpaKobo };
}

export async function triggerMarketingBroadcast(input: {
  campaignId: string;
  mode: 'test' | 'broadcast';
  testEmail?: string;
}): Promise<{ sent: boolean; recipients?: number; emailsSent?: number; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { sent: false, error: 'Supabase not configured' };

  try {
    const { data, error } = await supabase.functions.invoke('send-marketing-broadcast', {
      body: input,
    });
    if (error) {
      return { sent: false, error: error.message || 'Broadcast failed' };
    }
    const payload = (data ?? {}) as {
      sent?: boolean;
      recipients?: number;
      emailsSent?: number;
      error?: string;
    };
    if (payload.error) {
      return { sent: false, error: payload.error };
    }
    return {
      sent: Boolean(payload.sent),
      recipients: payload.recipients,
      emailsSent: payload.emailsSent,
    };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Broadcast request failed',
    };
  }
}
