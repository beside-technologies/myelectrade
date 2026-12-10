import React, { useState } from 'react';
import { CheckCircle2, Search, ShieldCheck, XCircle } from 'lucide-react';
import { classifyHardwareIdentifier } from '../../lib/imei.ts';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import { Button } from '../../components/ui/Button.tsx';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

interface VerifyResult {
  verified: boolean;
  model?: string;
  storage?: string;
  color?: string;
  grade?: string;
  sim_spec?: string;
  network_lock?: string;
  seal_status?: string;
  warranty_status?: string;
  dispatched_month_year?: string | null;
}

export const VerifyDevicePage: React.FC = () => {
  const [identifier, setIdentifier] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResult | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    const parsed = classifyHardwareIdentifier(identifier);
    if (parsed.kind === 'invalid') {
      setError(parsed.error ?? 'Invalid IMEI or serial number.');
      return;
    }

    if (!isSupabaseConfigured()) {
      setError('Connect your Supabase backend to run live serialized registry lookups.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setLoading(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('verify-device', {
        body: {
          identifier: parsed.normalized,
          turnstileToken,
        },
      });
      if (fnErr) {
        setError(fnErr.message);
      } else if (data?.error) {
        setError(data.error);
      } else {
        setResult(data as VerifyResult);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete verification.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-tint px-3 py-1 text-xs font-medium text-accent">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Public Authenticity Check</span>
        </div>
        <h1 className="mt-4 text-2xl font-bold text-ink sm:text-3xl">
          Verify Device IMEI or Serial Number
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Confirm that a smartphone, laptop, or tablet was supplied by MyElectrade and check its
          active warranty coverage. Buyer details and pricing remain completely private.
        </p>

        <form onSubmit={handleVerify} className="mt-6 space-y-4">
          <div>
            <label htmlFor="hardware-id" className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
              15-Digit IMEI or Full Serial Number
            </label>
            <div className="mt-1.5 flex flex-col gap-3 sm:flex-row">
              <input
                id="hardware-id"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. 354829104829104 or C02X1234ABCD"
                className="font-mono-tabular flex-1 rounded-brand border border-line-strong bg-surface-soft px-4 py-2.5 text-sm text-ink"
                required
              />
              <Button type="submit" loading={loading}>
                <Search className="h-4 w-4" />
                <span>Verify Device</span>
              </Button>
            </div>
          </div>

          <TurnstileWidget onToken={setTurnstileToken} />
        </form>

        {error && (
          <div className="mt-5 rounded-brand border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {result && (
          <div className="mt-6 rounded-brand border border-line-strong bg-surface-soft p-5">
            {result.verified ? (
              <div>
                <div className="flex items-center gap-2 text-accent">
                  <CheckCircle2 className="h-5 w-5" />
                  <span className="text-base font-bold">Verified MyElectrade Hardware</span>
                </div>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-md border border-line bg-surface p-3">
                    <dt className="text-xs text-ink-muted">Model &amp; Spec</dt>
                    <dd className="mt-1 font-semibold text-ink">
                      {result.model} ({result.storage} / {result.color})
                    </dd>
                  </div>
                  <div className="rounded-md border border-line bg-surface p-3">
                    <dt className="text-xs text-ink-muted">Cosmetic Grade</dt>
                    <dd className="mt-1 font-semibold text-ink">{result.grade}</dd>
                  </div>
                  <div className="rounded-lg border border-line bg-surface p-3.5">
                    <dt className="text-xs text-ink-muted">SIM &amp; Network Status</dt>
                    <dd className="mt-1 font-semibold text-ink">
                      {result.sim_spec} ({result.network_lock})
                    </dd>
                  </div>
                  <div className="rounded-lg border border-line bg-surface p-3.5">
                    <dt className="text-xs text-ink-muted">Warranty Seal &amp; Coverage</dt>
                    <dd className="mt-1 font-semibold text-accent">
                      {result.seal_status} · {result.warranty_status}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 text-ink">
                <XCircle className="mt-0.5 h-5 w-5 text-red-600 shrink-0" />
                <div>
                  <div className="font-bold">No matching dispatched record found</div>
                  <p className="mt-1 text-xs text-ink-muted">
                    This identifier is not listed among dispatched MyElectrade Lagos Hub inventory.
                    Confirm all 15 digits (dial *#06# on phones) or contact your dealer.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
