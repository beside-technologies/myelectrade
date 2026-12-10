import { describe, expect, it } from 'vitest';
import {
  computeProfileCompletion,
  onboardingStep1Schema,
  otpCodeSchema,
} from '../src/lib/authValidation.ts';
import type { OrganizationRow, ProfileRow } from '../src/lib/database.types.ts';

const sampleProfile = (overrides: Partial<ProfileRow> = {}): ProfileRow => ({
  id: 'u-1',
  email: 'dealer@myelectrade.com',
  full_name: null,
  phone: '08031234567',
  whatsapp_phone: '08031234567',
  city: null,
  state: null,
  account_type: 'dealer',
  max_open_unpaid_orders: 2,
  max_hold_units: 10,
  hold_priority_suspended_until: null,
  onboarding_completed_at: '2026-12-09T12:00:00Z',
  created_at: '2026-12-09T12:00:00Z',
  updated_at: '2026-12-09T12:00:00Z',
  ...overrides,
});

const sampleOrg = (overrides: Partial<OrganizationRow> = {}): OrganizationRow => ({
  id: 'org-1',
  owner_user_id: 'u-1',
  legal_name: 'Prime Gadgets Lagos Ltd',
  trading_name: 'Prime Gadgets',
  cac_number: 'RC-1234567',
  tin: '12345678-0001',
  business_address: 'Suite 14, Pepple Street, Computer Village, Ikeja',
  city: 'Ikeja',
  state: 'Lagos',
  kyb_status: 'unverified',
  avg_reorder_interval_days: null,
  last_order_at: null,
  created_at: '2026-12-09T12:00:00Z',
  ...overrides,
});

describe('Strict 6-digit OTP, fast onboarding, and account-type profile completion', () => {
  it('accepts strictly 6-digit OTP codes and rejects 8-digit or malformed codes', () => {
    expect(otpCodeSchema.safeParse('482916').success).toBe(true);
    expect(otpCodeSchema.safeParse('48291612').success).toBe(false);
    expect(otpCodeSchema.safeParse('48291').success).toBe(false);
  });

  it('requires only Account Type and valid phone in Stage 1 onboarding', () => {
    expect(
      onboardingStep1Schema.safeParse({ accountType: 'dealer', phone: '08031234567' }).success
    ).toBe(true);
    expect(
      onboardingStep1Schema.safeParse({ accountType: 'dealer', phone: '12345' }).success
    ).toBe(false);
  });

  it('uses a 3-item personal checklist for individual accounts (no business/CAC/TIN clutter)', () => {
    const partial = computeProfileCompletion(sampleProfile({ account_type: 'individual' }), null);
    expect(partial.totalCount).toBe(3);
    expect(partial.missingLabels).toEqual(['Full Name', 'Delivery City & State']);

    const full = computeProfileCompletion(
      sampleProfile({ account_type: 'individual', full_name: 'Chidi Okafor', city: 'Yaba', state: 'Lagos' }),
      null
    );
    expect(full.isComplete).toBe(true);
    expect(full.percent).toBe(100);
  });

  it('uses a 4-item shop checklist for dealer accounts and a 5-item CAC/TIN checklist for corporate accounts', () => {
    const dealerComplete = computeProfileCompletion(
      sampleProfile({ account_type: 'dealer', full_name: 'Tunde Balogun', city: 'Ikeja', state: 'Lagos' }),
      sampleOrg({ cac_number: null, tin: null })
    );
    expect(dealerComplete.totalCount).toBe(4);
    expect(dealerComplete.isComplete).toBe(true);

    const corpMissingTax = computeProfileCompletion(
      sampleProfile({ account_type: 'corporate', full_name: 'Ngozi Eze', city: 'VI', state: 'Lagos' }),
      sampleOrg({ cac_number: null, tin: null })
    );
    expect(corpMissingTax.totalCount).toBe(5);
    expect(corpMissingTax.isComplete).toBe(false);
    expect(corpMissingTax.missingLabels).toEqual(['CAC RC Number & NRS TIN']);

    const corpFull = computeProfileCompletion(
      sampleProfile({ account_type: 'corporate', full_name: 'Ngozi Eze', city: 'VI', state: 'Lagos' }),
      sampleOrg()
    );
    expect(corpFull.isComplete).toBe(true);
  });
});
