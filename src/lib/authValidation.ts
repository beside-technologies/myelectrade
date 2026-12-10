import { z } from 'zod';
import type { OrganizationRow, ProfileRow } from './database.types.ts';

const PENDING_OTP_KEY = 'myelectrade_pending_otp_email';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid work or dealer email address.');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the exact 6-digit verification code sent to your email.');

// Stage 1 (Compulsory): Fast onboarding requires only Account Type + Direct Phone/WhatsApp
export const onboardingStep1Schema = z.object({
  accountType: z.enum(['dealer', 'corporate', 'individual']),
  phone: z
    .string()
    .trim()
    .min(10, 'Enter a valid phone or WhatsApp number (at least 10 digits).')
    .max(20, 'Phone number is too long.'),
});

// Stages 2 & 3 (Optional): Account-type specific fields that can be skipped and completed in /app/account
export const onboardingOptionalSchema = z.object({
  fullName: z.string().trim().max(120).optional().or(z.literal('')),
  whatsappPhone: z.string().trim().max(20).optional().or(z.literal('')),
  city: z.string().trim().max(80).optional().or(z.literal('')),
  state: z.string().trim().max(80).optional().or(z.literal('')),
  businessName: z.string().trim().max(150).optional().or(z.literal('')),
  businessAddress: z.string().trim().max(240).optional().or(z.literal('')),
  cacNumber: z.string().trim().max(40).optional().or(z.literal('')),
  tin: z.string().trim().max(40).optional().or(z.literal('')),
});

export interface ProfileCompletionSummary {
  completedCount: number;
  totalCount: number;
  percent: number;
  isComplete: boolean;
  missingLabels: string[];
}

export function computeProfileCompletion(
  profile: ProfileRow | null,
  organization: OrganizationRow | null
): ProfileCompletionSummary {
  if (!profile) {
    return {
      completedCount: 0,
      totalCount: 3,
      percent: 0,
      isComplete: false,
      missingLabels: ['Account Type & Phone', 'Full Name', 'Delivery City & State'],
    };
  }

  const hasPhone = Boolean(profile.phone && profile.phone.trim().length >= 10);
  const hasName = Boolean(profile.full_name && profile.full_name.trim().length >= 2);
  const hasLocation = Boolean(
    profile.city && profile.city.trim().length >= 2 && profile.state && profile.state.trim().length >= 2
  );

  let checks: Array<{ done: boolean; label: string }>;

  if (profile.account_type === 'individual') {
    checks = [
      { done: hasPhone, label: 'Direct Phone / WhatsApp' },
      { done: hasName, label: 'Full Name' },
      { done: hasLocation, label: 'Delivery City & State' },
    ];
  } else if (profile.account_type === 'corporate') {
    checks = [
      { done: hasPhone, label: 'Work Phone' },
      { done: hasName, label: 'Procurement Contact Name' },
      { done: hasLocation, label: 'Office City & State' },
      {
        done: Boolean(organization?.legal_name && organization?.business_address),
        label: 'Registered Legal Company Name & Address',
      },
      {
        done: Boolean(organization?.cac_number && organization?.tin),
        label: 'CAC RC Number & NRS TIN',
      },
    ];
  } else {
    // dealer
    checks = [
      { done: hasPhone, label: 'Direct Phone / WhatsApp' },
      { done: hasName, label: 'Owner / Buyer Name' },
      { done: hasLocation, label: 'Shop City & State' },
      {
        done: Boolean((organization?.trading_name || organization?.legal_name) && organization?.business_address),
        label: 'Shop Trading Name & Address',
      },
    ];
  }

  const completedCount = checks.filter((c) => c.done).length;
  const totalCount = checks.length;
  const missingLabels = checks.filter((c) => !c.done).map((c) => c.label);

  return {
    completedCount,
    totalCount,
    percent: Math.round((completedCount / totalCount) * 100),
    isComplete: missingLabels.length === 0,
    missingLabels,
  };
}

export function savePendingOtpEmail(email: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PENDING_OTP_KEY, email.trim().toLowerCase());
  } catch {
    // ignore storage restriction
  }
}

export function readPendingOtpEmail(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(PENDING_OTP_KEY) ?? '';
  } catch {
    return '';
  }
}

export function clearPendingOtpEmail(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_OTP_KEY);
  } catch {
    // ignore storage restriction
  }
}
