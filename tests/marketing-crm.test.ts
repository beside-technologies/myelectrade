import { describe, expect, it } from 'vitest';
import { computeCampaignMetrics, scoreWholesaleBuyer } from '../src/lib/marketing.ts';

describe('Wholesale Marketing, Buyer Intelligence Scoring & Campaign ROI', () => {
  it('scores a verified high-spend repeat dealer as VIP / HOT', () => {
    const nowMs = new Date('2026-12-10T00:00:00Z').getTime();
    const res = scoreWholesaleBuyer({
      totalNonCancelledOrders: 6,
      paidOrders: 6,
      totalPaidKobo: 850_000_000, // NGN 8.5M
      lastOrderAtIso: new Date(nowMs - 5 * 24 * 60 * 60 * 1000).toISOString(),
      kybVerified: true,
      nowMs,
    });
    expect(res.score).toBe(100);
    expect(res.tier).toBe('VIP / HOT');
    expect(res.isVip).toBe(true);
    expect(res.isDormant).toBe(false);
    expect(res.paymentReliabilityPct).toBe(100);
  });

  it('flags a past buyer who has been silent for 45 days as DORMANT', () => {
    const nowMs = new Date('2026-12-10T00:00:00Z').getTime();
    const res = scoreWholesaleBuyer({
      totalNonCancelledOrders: 2,
      paidOrders: 1,
      totalPaidKobo: 120_000_000,
      lastOrderAtIso: new Date(nowMs - 45 * 24 * 60 * 60 * 1000).toISOString(),
      kybVerified: false,
      nowMs,
    });
    expect(res.isDormant).toBe(true);
    expect(res.tier).toBe('DORMANT');
    expect(res.recommendation).toContain('win-back');
  });

  it('computes open rate, click rate, bounce rate, ROI, and CPA accurately', () => {
    const metrics = computeCampaignMetrics({
      recipientCount: 100,
      deliveredCount: 98,
      openedCount: 49,
      clickedCount: 20,
      bouncedCount: 2,
      spendKobo: 5_000_000, // NGN 50k
      attributedRevenueKobo: 55_000_000, // NGN 550k
      conversions: 5,
    });
    expect(metrics.openRatePct).toBeCloseTo(50, 1);
    expect(metrics.bounceRatePct).toBeCloseTo(2, 1);
    expect(metrics.roiPct).toBeCloseTo(1000, 1);
    expect(metrics.cpaKobo).toBe(1_000_000);
  });
});
