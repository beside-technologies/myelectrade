import type { DeliveryRiskMode } from './database.types.ts';
import { formatNairaFromKobo } from './money.ts';

export const MIN_DIRECT_ORDER_UNITS = 3;
export const GROUP_BUY_TARGET_UNITS = 3;

export const DELIVERY_FEE_KOBO_BY_MODE: Record<DeliveryRiskMode, number> = {
  hub_pickup: 0,
  lagos_bonded_delivery: 500_000,
  interstate_buyer_risk: 1_200_000,
  interstate_insured: 1_500_000,
};

export function canCheckoutDirectly(totalUnits: number): boolean {
  return Number.isInteger(totalUnits) && totalUnits >= MIN_DIRECT_ORDER_UNITS;
}

export function unitsNeededForDirectCheckout(totalUnits: number): number {
  return Math.max(0, MIN_DIRECT_ORDER_UNITS - Math.max(0, totalUnits));
}

export function buildGroupBuyInviteUrl(poolCode: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://myelectrade.com');
  return `${base.replace(/\/$/, '')}/group-buy/${encodeURIComponent(poolCode.trim().toUpperCase())}`;
}

export function buildGroupBuyWhatsAppMessage(input: {
  productTitle: string;
  specLabel: string;
  unitPriceKobo: number;
  remainingSlots: number;
  poolCode: string;
  inviteUrl: string;
}): string {
  const slotWord = input.remainingSlots === 1 ? '1 slot left' : `${input.remainingSlots} slots left`;
  return [
    `Join my MyElectrade Group Buy (${input.poolCode}) so we hit the 3-unit wholesale minimum together:`,
    `${input.productTitle} (${input.specLabel})`,
    `Price: ${formatNairaFromKobo(input.unitPriceKobo)} / unit (${slotWord})`,
    `No upfront transfer required until all 3 slots fill. Everyone gets their own order, invoice, IMEI warranty, and delivery.`,
    `Join here: ${input.inviteUrl}`,
  ].join('\n');
}

export function formatPoolCountdown(expiresAtIso: string, nowMs = Date.now()): string {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expired';
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}d ${remHours}h left`;
  }
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}
