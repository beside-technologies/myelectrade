export interface CookieConsentState {
  version: number;
  essential: true;
  preferences: boolean;
  analytics: boolean;
  decidedAt: string;
}

export const COOKIE_CONSENT_STORAGE_KEY = 'myelectrade_cookie_consent_v1';
export const OPEN_COOKIE_SETTINGS_EVENT = 'myelectrade:open-cookie-settings';

export function readCookieConsent(): CookieConsentState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (typeof parsed.decidedAt !== 'string' || parsed.version !== 1) return null;
    return {
      version: 1,
      essential: true,
      preferences: Boolean(parsed.preferences),
      analytics: Boolean(parsed.analytics),
      decidedAt: parsed.decidedAt,
    };
  } catch {
    return null;
  }
}

export function saveCookieConsent(input: {
  preferences: boolean;
  analytics: boolean;
}): CookieConsentState {
  const next: CookieConsentState = {
    version: 1,
    essential: true,
    preferences: input.preferences,
    analytics: input.analytics,
    decidedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
  }
  return next;
}

export function triggerOpenCookieSettings(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COOKIE_SETTINGS_EVENT));
  }
}
