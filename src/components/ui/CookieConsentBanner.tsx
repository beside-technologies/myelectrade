import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import {
  OPEN_COOKIE_SETTINGS_EVENT,
  readCookieConsent,
  saveCookieConsent,
  type CookieConsentState,
} from '../../lib/cookieConsent.ts';
import { Button } from './Button.tsx';

export const CookieConsentBanner: React.FC = () => {
  const [saved, setSaved] = useState<CookieConsentState | null>(() => readCookieConsent());
  const [open, setOpen] = useState<boolean>(() => readCookieConsent() === null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [preferences, setPreferences] = useState<boolean>(() => saved?.preferences ?? true);
  const [analytics, setAnalytics] = useState<boolean>(() => saved?.analytics ?? true);

  useEffect(() => {
    const handleOpen = () => {
      const current = readCookieConsent();
      setSaved(current);
      setPreferences(current?.preferences ?? true);
      setAnalytics(current?.analytics ?? true);
      setCustomizeOpen(true);
      setOpen(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
  }, []);

  if (!open) return null;

  const commit = (nextPrefs: boolean, nextAnalytics: boolean) => {
    const next = saveCookieConsent({ preferences: nextPrefs, analytics: nextAnalytics });
    setSaved(next);
    setPreferences(next.preferences);
    setAnalytics(next.analytics);
    setCustomizeOpen(false);
    setOpen(false);
  };

  return (
    <aside
      role="dialog"
      aria-label="Cookie and storage preferences"
      className="no-print fixed inset-x-3 bottom-3 z-50 rounded-xl border border-line-strong bg-surface p-4 shadow-xl sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-md sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Cookie &amp; Storage Notice</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            We use essential browser storage for your sign-in session, wholesale cart, and
            Cloudflare bot protection. Optional storage remembers your display theme and helps us
            improve storefront speed. Read our{' '}
            <Link to="/privacy" className="font-medium text-accent hover:underline">
              Privacy Notice
            </Link>
            .
          </p>
        </div>
        {saved && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close cookie preferences"
            className="rounded-lg p-1 text-ink-muted hover:bg-surface-soft hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {customizeOpen && (
        <div className="mt-3.5 space-y-2.5 border-t border-line pt-3.5 text-xs">
          <div className="flex items-start justify-between gap-3 rounded-lg bg-surface-soft p-2.5">
            <div>
              <div className="font-semibold text-ink">Essential Storage</div>
              <div className="text-[11px] text-ink-muted">
                Sign-in authentication, wholesale cart items, and Turnstile bot protection.
              </div>
            </div>
            <span className="shrink-0 font-mono-tabular text-[11px] font-semibold text-accent">
              Always On
            </span>
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-line p-2.5">
            <div>
              <div className="font-semibold text-ink">Display Preferences</div>
              <div className="text-[11px] text-ink-muted">
                Remembers light/dark theme and your guide layout choice.
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences}
              onChange={(e) => setPreferences(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-600"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-line p-2.5">
            <div>
              <div className="font-semibold text-ink">Performance &amp; Storefront Insights</div>
              <div className="text-[11px] text-ink-muted">
                Helps us understand catalog usage and improve checkout reliability.
              </div>
            </div>
            <input
              type="checkbox"
              checked={analytics}
              onChange={(e) => setAnalytics(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-600"
            />
          </label>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCustomizeOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{customizeOpen ? 'Hide options' : 'Customize'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => commit(false, false)}>
            Essential Only
          </Button>
          {customizeOpen ? (
            <Button size="sm" onClick={() => commit(preferences, analytics)}>
              Save Choices
            </Button>
          ) : (
            <Button size="sm" onClick={() => commit(true, true)}>
              Accept All
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
};
