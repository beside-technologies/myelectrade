import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { detectDeviceKind, getDeviceMetadata } from '../src/lib/deviceDetect.ts';
import { ORDERED_ROLE_CODES, ROLE_TEMPLATES } from '../src/lib/rbac.ts';
import {
  createPresetSpecRows,
  DEFAULT_TRACKING_BY_CATEGORY,
  parseProductSummary,
  serializeProductSummary,
  suggestSkuCode,
} from '../src/lib/productSpecs.ts';
import {
  buildGroupBuyInviteUrl,
  buildGroupBuyWhatsAppMessage,
  canCheckoutDirectly,
  formatPoolCountdown,
  unitsNeededForDirectCheckout,
} from '../src/lib/groupBuy.ts';

const ROOT = process.cwd();

describe('Interactive Guide Device Detection, 11-Role Coverage & Product Specs', () => {
  it('classifies mobile phones, tablets, and desktop PCs accurately', () => {
    expect(
      detectDeviceKind({
        width: 390,
        isCoarsePointer: true,
        maxTouchPoints: 5,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      })
    ).toBe('mobile');

    expect(
      detectDeviceKind({
        width: 820,
        isCoarsePointer: true,
        maxTouchPoints: 5,
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)',
      })
    ).toBe('tablet');

    expect(
      detectDeviceKind({
        width: 1180,
        isCoarsePointer: true,
        maxTouchPoints: 5,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      })
    ).toBe('tablet');

    expect(
      detectDeviceKind({
        width: 1440,
        isCoarsePointer: false,
        maxTouchPoints: 0,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      })
    ).toBe('desktop');
  });

  it('returns distinct device labels and contextual tips for mobile, tablet, and desktop', () => {
    const mobile = getDeviceMetadata('mobile');
    const tablet = getDeviceMetadata('tablet');
    const desktop = getDeviceMetadata('desktop');

    expect(mobile.deviceLabel).toBe('Mobile Phone');
    expect(tablet.deviceLabel).toBe('Tablet');
    expect(desktop.deviceLabel).toBe('Desktop PC');

    expect(mobile.navHint).not.toBe(desktop.navHint);
    expect(mobile.uploadHint.toLowerCase()).toContain('camera');
    expect(desktop.uploadHint).toContain('50 MB');
  });

  it('covers all 11 ERP staff roles with full responsibilities, restrictions, and primary guide modules', () => {
    expect(ORDERED_ROLE_CODES).toHaveLength(11);
    const adminGuideSource = fs.readFileSync(
      path.join(ROOT, 'src', 'pages', 'admin', 'AdminGuidePage.tsx'),
      'utf8'
    );

    for (const code of ORDERED_ROLE_CODES) {
      const tpl = ROLE_TEMPLATES[code];
      expect(tpl, `Missing ROLE_TEMPLATES entry for ${code}`).toBeDefined();
      expect(tpl.label.length).toBeGreaterThan(2);
      expect(tpl.keyResponsibilities.length).toBeGreaterThan(0);
      expect(tpl.restrictions.length).toBeGreaterThan(0);
      expect(tpl.canAccessPages.length).toBeGreaterThan(0);
      expect(adminGuideSource, `AdminGuidePage missing module mapping for ${code}`).toContain(
        `${code}:`
      );
    }
  });

  it('wires /guide and /admin/guide routes and navigation entries across all three layouts', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
    const publicLayout = fs.readFileSync(path.join(ROOT, 'src', 'layouts', 'PublicLayout.tsx'), 'utf8');
    const appLayout = fs.readFileSync(path.join(ROOT, 'src', 'layouts', 'AppLayout.tsx'), 'utf8');
    const adminLayout = fs.readFileSync(path.join(ROOT, 'src', 'layouts', 'AdminLayout.tsx'), 'utf8');

    expect(appSrc).toContain('path="/guide"');
    expect(appSrc).toContain('<ClientGuidePage />');
    expect(appSrc).toContain('path="guide"');
    expect(appSrc).toContain('<AdminGuidePage />');

    expect(publicLayout).toContain('to="/guide"');
    expect(appLayout).toContain('to="/guide"');
    expect(adminLayout).toContain("to: '/admin/guide'");
  });

  it('round-trips structured product technical specs and generates clean SKU codes', () => {
    const encoded = serializeProductSummary('Clean flagship wholesale lot.', [
      { label: 'Display', value: '6.7-inch OLED 120Hz' },
      { label: 'Processor', value: 'Apple A17 Pro' },
      { label: 'Empty Row', value: '   ' },
    ]);
    const parsed = parseProductSummary(encoded);
    expect(parsed.overview).toBe('Clean flagship wholesale lot.');
    expect(parsed.specs).toEqual([
      { label: 'Display', value: '6.7-inch OLED 120Hz' },
      { label: 'Processor', value: 'Apple A17 Pro' },
    ]);

    const plain = parseProductSummary('Simple summary without structured specs.');
    expect(plain.overview).toBe('Simple summary without structured specs.');
    expect(plain.specs).toEqual([]);

    expect(createPresetSpecRows('smartphones').length).toBeGreaterThanOrEqual(5);
    expect(DEFAULT_TRACKING_BY_CATEGORY.smartphones).toBe('imei_serialized');
    expect(DEFAULT_TRACKING_BY_CATEGORY.laptops).toBe('serial_only');
    expect(DEFAULT_TRACKING_BY_CATEGORY.accessories).toBe('quantity_only');

    expect(
      suggestSkuCode({
        brand: 'Apple',
        title: 'iPhone 15 Pro Max',
        storage: '256GB',
        color: 'Natural Titanium',
        grade: 'Grade A (Standard Wholesale)',
      })
    ).toBe('APP-IP15PRM-256GB-NAT-GA');
  });

  it('enforces 3-unit direct MOQ helpers and builds Group Buy invite links and countdowns', () => {
    expect(canCheckoutDirectly(0)).toBe(false);
    expect(canCheckoutDirectly(1)).toBe(false);
    expect(canCheckoutDirectly(2)).toBe(false);
    expect(canCheckoutDirectly(3)).toBe(true);
    expect(unitsNeededForDirectCheckout(1)).toBe(2);
    expect(unitsNeededForDirectCheckout(2)).toBe(1);
    expect(unitsNeededForDirectCheckout(5)).toBe(0);

    const url = buildGroupBuyInviteUrl('met-grp-abc123', 'https://myelectrade.com');
    expect(url).toBe('https://myelectrade.com/group-buy/MET-GRP-ABC123');

    const wa = buildGroupBuyWhatsAppMessage({
      productTitle: 'Apple iPhone 15 Pro Max',
      specLabel: '256GB / Grade A',
      unitPriceKobo: 120_000_000,
      remainingSlots: 1,
      poolCode: 'MET-GRP-ABC123',
      inviteUrl: url,
    });
    expect(wa).toContain('1 slot left');
    expect(wa).toContain(url);

    const now = Date.UTC(2026, 11, 11, 12, 0, 0);
    expect(formatPoolCountdown(new Date(now - 60_000).toISOString(), now)).toBe('Expired');
    expect(formatPoolCountdown(new Date(now + 26 * 3600_000).toISOString(), now)).toBe('1d 2h left');
    expect(formatPoolCountdown(new Date(now + 125 * 60_000).toISOString(), now)).toBe('2h 5m left');
  });
});
