import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, Check, KeyRound, Mail, ShieldCheck, Store, User } from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase.ts';
import {
  clearPendingOtpEmail,
  emailSchema,
  onboardingOptionalSchema,
  onboardingStep1Schema,
  otpCodeSchema,
  readPendingOtpEmail,
  savePendingOtpEmail,
} from '../../lib/authValidation.ts';
import type { AccountType } from '../../lib/database.types.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { BrandLogo } from '../../components/ui/BrandLogo.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

export const SignInPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, needsOnboarding } = useAuth();
  const [email, setEmail] = useState(() => readPendingOtpEmail());
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loadingOtp, setLoadingOtp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configured = isSupabaseConfigured();
  const returnTo = (location.state as { from?: string } | null)?.from || '/app';

  useEffect(() => {
    if (user) {
      navigate(needsOnboarding ? '/app/onboarding' : returnTo, { replace: true });
    }
  }, [user, needsOnboarding, navigate, returnTo]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setError('Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY first.');
      return;
    }

    setLoadingOtp(true);
    const { error: err } = await supabase.auth.signInWithOtp({
      email: parsed.data,
      options: {
        shouldCreateUser: true,
        captchaToken: turnstileToken || undefined,
      },
    });
    setLoadingOtp(false);

    if (err) {
      setError(err.message);
      return;
    }

    savePendingOtpEmail(parsed.data);
    navigate('/app/verify', { state: { from: returnTo } });
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <BrandLogo className="h-7 w-auto" />
        <h1 className="mt-6 text-2xl font-bold text-ink">Sign in to MyElectrade</h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Enter your email address and we will send a 6-digit verification code.
        </p>

        {!configured && (
          <div className="mt-4 rounded-brand border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Supabase environment variables are not set yet. Copy <code>.env.example</code> to{' '}
            <code>.env.local</code> to enable live authentication.
          </div>
        )}

        <form onSubmit={handleSendOtp} className="mt-6 space-y-4">
          <div>
            <label htmlFor="signin-email" className="block text-xs font-semibold text-ink-muted">
              Work or Dealer Email
            </label>
            <input
              id="signin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer@company.com"
              required
              className="mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
            />
          </div>

          <TurnstileWidget onToken={setTurnstileToken} />

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <Button type="submit" className="w-full" loading={loadingOtp}>
            <Mail className="h-4 w-4" />
            <span>Send 6-Digit Sign-In Code</span>
          </Button>
        </form>

        <div className="mt-6 flex items-start gap-2.5 border-t border-line pt-4 text-xs text-ink-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <span>
            Passwordless sign-in protected by one-time email codes. New accounts are set up in under a minute.
          </span>
        </div>
      </div>
    </div>
  );
};

export const VerifyOtpPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshAccountData } = useAuth();
  const [email, setEmail] = useState(() => readPendingOtpEmail());
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(60);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const returnTo = (location.state as { from?: string } | null)?.from || '/app';

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedEmail = emailSchema.safeParse(email);
    const parsedCode = otpCodeSchema.safeParse(code);
    if (!parsedEmail.success) {
      setError(parsedEmail.error.issues[0]?.message ?? 'Invalid email.');
      return;
    }
    if (!parsedCode.success) {
      setError(parsedCode.error.issues[0]?.message ?? 'Invalid 6-digit code.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setLoading(true);
    const { error: err } = await supabase.auth.verifyOtp({
      email: parsedEmail.data,
      token: parsedCode.data,
      type: 'email',
    });
    setLoading(false);

    if (err) {
      setError(err.message);
      return;
    }

    clearPendingOtpEmail();
    await refreshAccountData();
    navigate(returnTo, { replace: true });
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setError(null);
    const { error: err } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase() });
    if (err) {
      setError(err.message);
    } else {
      setCooldown(60);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <BrandLogo className="h-7 w-auto" />
        <h1 className="mt-6 text-2xl font-bold text-ink">Enter 6-Digit Code</h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Check your inbox for the 6-digit verification code sent from MyElectrade.
        </p>

        <form onSubmit={handleVerify} className="mt-6 space-y-4">
          <div>
            <label htmlFor="otp-email" className="block text-xs font-semibold text-ink-muted">
              Email Address
            </label>
            <input
              id="otp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="otp-code" className="block text-xs font-semibold text-ink-muted">
              6-Digit Code
            </label>
            <input
              id="otp-code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              required
              className="font-mono-tabular mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-3 text-center text-2xl font-bold tracking-[0.35em]"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}

          <Button type="submit" className="w-full" loading={loading}>
            <KeyRound className="h-4 w-4" />
            <span>Verify &amp; Continue</span>
          </Button>
        </form>

        <div className="mt-5 flex items-center justify-between text-xs text-ink-muted">
          <Link to="/app/sign-in" className="hover:text-ink">
            Use another email
          </Link>
          <button
            type="button"
            disabled={cooldown > 0}
            onClick={handleResend}
            className="font-semibold text-accent disabled:opacity-50"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
        </div>
      </div>
    </div>
  );
};

const ACCOUNT_TYPE_OPTIONS: Array<{
  value: AccountType;
  title: string;
  desc: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    value: 'dealer',
    title: 'Electronics Reseller / Dealer',
    desc: 'Phone shop, Computer Village / regional wholesaler, or retail reseller.',
    Icon: Store,
  },
  {
    value: 'corporate',
    title: 'Corporate / Institutional Buyer',
    desc: 'Company IT procurement, agency, or enterprise hardware buyer.',
    Icon: Building2,
  },
  {
    value: 'individual',
    title: 'Individual Bulk / Sample Buyer',
    desc: 'Single-unit QA inspection or personal multi-device purchase.',
    Icon: User,
  },
];

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile, refreshAccountData } = useAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  // Start unselected so every new user makes a deliberate choice
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [stateName, setStateName] = useState(profile?.state ?? '');
  const [businessName, setBusinessName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [cacNumber, setCacNumber] = useState('');
  const [tin, setTin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalSteps = accountType === 'individual' ? 2 : 3;

  const validateStep1 = (): boolean => {
    setError(null);
    if (!accountType) {
      setError('Select an account type to continue.');
      return false;
    }
    const parsed = onboardingStep1Schema.safeParse({ accountType, phone });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Select an account type and enter your phone number.');
      return false;
    }
    return true;
  };

  const commitOnboarding = async (includeOptional: boolean) => {
    if (!validateStep1()) {
      setStep(1);
      return;
    }

    const optParsed = onboardingOptionalSchema.safeParse({
      fullName: includeOptional ? fullName : '',
      city: includeOptional ? city : '',
      state: includeOptional ? stateName : '',
      businessName: includeOptional ? businessName : '',
      businessAddress: includeOptional ? businessAddress : '',
      cacNumber: includeOptional ? cacNumber : '',
      tin: includeOptional ? tin : '',
    });
    if (!optParsed.success) {
      setError(optParsed.error.issues[0]?.message ?? 'Check your optional profile inputs.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !user || !accountType) return;

    setSaving(true);
    setError(null);

    const cleanPhone = phone.trim();
    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        account_type: accountType,
        phone: cleanPhone,
        whatsapp_phone: cleanPhone,
        full_name: optParsed.data.fullName ? optParsed.data.fullName : profile?.full_name ?? null,
        city: optParsed.data.city ? optParsed.data.city : profile?.city ?? null,
        state: optParsed.data.state ? optParsed.data.state : profile?.state ?? null,
        onboarding_completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (profErr) {
      setSaving(false);
      setError(profErr.message);
      return;
    }

    if (includeOptional && accountType !== 'individual' && optParsed.data.businessName) {
      await supabase.from('organizations').insert({
        owner_user_id: user.id,
        legal_name: optParsed.data.businessName,
        trading_name: optParsed.data.businessName,
        business_address: optParsed.data.businessAddress || null,
        cac_number: accountType === 'corporate' ? optParsed.data.cacNumber || null : null,
        tin: accountType === 'corporate' ? optParsed.data.tin || null : null,
        city: optParsed.data.city || null,
        state: optParsed.data.state || null,
      });
    }

    await refreshAccountData();
    setSaving(false);
    navigate('/app', { replace: true });
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex items-center justify-between">
          <BrandLogo className="h-6 w-auto" />
          <span className="text-xs font-medium text-ink-muted">
            Step {step} of {totalSteps}
          </span>
        </div>

        {/* Dynamic 2-Stage (Individual) or 3-Stage (Dealer / Corporate) Progress Indicator */}
        <div
          className={`mt-4 grid gap-2 ${totalSteps === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
          aria-label="Onboarding progress"
        >
          {Array.from({ length: totalSteps }, (_, i) => i + 1).map((idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step ? 'bg-accent' : 'bg-surface-subtle'
              }`}
            />
          ))}
        </div>

        {/* STAGE 1: Compulsory (Account Type + Direct Phone/WhatsApp) */}
        {step === 1 && (
          <div className="mt-6 space-y-5">
            <div>
              <h1 className="text-xl font-bold text-ink">Quick Account Setup</h1>
              <p className="mt-1 text-sm text-ink-muted">
                Choose your account type and phone number to get started. Everything else is optional.
              </p>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Account Type (Required)
              </label>
              {ACCOUNT_TYPE_OPTIONS.map(({ value, title, desc, Icon }) => {
                const selected = accountType === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAccountType(value)}
                    className={`flex w-full items-start gap-3 rounded-brand border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-accent bg-tint/50'
                        : 'border-line bg-surface-soft hover:border-line-strong'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${selected ? 'text-accent' : 'text-ink-muted'}`} />
                    <div className="flex-1">
                      <div className="text-sm font-bold text-ink">{title}</div>
                      <div className="mt-0.5 text-xs text-ink-muted">{desc}</div>
                    </div>
                    {selected && <Check className="mt-0.5 h-4 w-4 text-accent shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div>
              <label htmlFor="onb-phone" className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {accountType === 'corporate'
                  ? 'Work Phone / Procurement Line (Required)'
                  : 'Direct Phone / WhatsApp Number (Required)'}
              </label>
              <input
                id="onb-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 08031234567"
                className="font-mono-tabular mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Used for Lagos Hub Pickup PIN verification, dispatch calls, and payment confirmation updates.
              </p>
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="flex items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={saving}
                onClick={() => void commitOnboarding(false)}
              >
                Skip optional steps
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (validateStep1()) setStep(2);
                }}
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STAGE 2: Optional Contact & Location (Final step for Individual buyers) */}
        {step === 2 && (
          <div className="mt-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-ink">
                {accountType === 'corporate'
                  ? 'Procurement Contact & Office Location (Optional)'
                  : accountType === 'dealer'
                    ? 'Buyer Contact & Shop City (Optional)'
                    : 'Your Name & Delivery Location (Optional)'}
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                {accountType === 'individual'
                  ? 'Helps prefill your delivery options and invoice name. You can skip and finish this anytime in Account Settings.'
                  : 'Helps prefill your Pro-Forma Invoices and logistics rates. You can skip and update anytime in Account Settings.'}
              </p>
            </div>

            <div>
              <label htmlFor="onb-name" className="block text-xs font-semibold text-ink-muted">
                {accountType === 'corporate' ? 'Procurement Officer Full Name (Optional)' : 'Full Name (Optional)'}
              </label>
              <input
                id="onb-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-city" className="block text-xs font-semibold text-ink-muted">
                  City (Optional)
                </label>
                <input
                  id="onb-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Ikeja, Abuja, PH"
                  className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label htmlFor="onb-state" className="block text-xs font-semibold text-ink-muted">
                  State (Optional)
                </label>
                <input
                  id="onb-state"
                  type="text"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="e.g. Lagos, FCT, Rivers"
                  className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </Button>
              {accountType === 'individual' ? (
                <Button
                  type="button"
                  size="sm"
                  loading={saving}
                  onClick={() => void commitOnboarding(true)}
                >
                  {fullName.trim() || city.trim() ? 'Save & Open Portal' : 'Skip & Open Portal'}
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={saving}
                    onClick={() => void commitOnboarding(true)}
                  >
                    Skip to Portal
                  </Button>
                  <Button type="button" size="sm" onClick={() => setStep(3)}>
                    <span>Next</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STAGE 3: Tailored for Dealer (Shop Details) vs Corporate (Legal & NRS Tax Identity) */}
        {step === 3 && accountType !== 'individual' && (
          <div className="mt-6 space-y-4">
            {accountType === 'dealer' ? (
              <>
                <div>
                  <h1 className="text-xl font-bold text-ink">Shop &amp; Trading Details (Optional)</h1>
                  <p className="mt-1 text-xs text-ink-muted">
                    Add your store or stall name to unlock Authorized Lagos Hub Pickup Runners and
                    higher wholesale hold caps later.
                  </p>
                </div>
                <div>
                  <label htmlFor="onb-biz" className="block text-xs font-semibold text-ink-muted">
                    Shop / Trading Name (Optional)
                  </label>
                  <input
                    id="onb-biz"
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Prime Phones Ikeja"
                    className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="onb-addr" className="block text-xs font-semibold text-ink-muted">
                    Shop / Plaza Address (Optional)
                  </label>
                  <input
                    id="onb-addr"
                    type="text"
                    value={businessAddress}
                    onChange={(e) => setBusinessAddress(e.target.value)}
                    placeholder="e.g. Suite 14, Pepple Street, Computer Village"
                    className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <h1 className="text-xl font-bold text-ink">Business &amp; Tax Details (Optional)</h1>
                  <p className="mt-1 text-sm text-ink-muted">
                    Used on VAT invoices and business verification. You can also upload your CAC certificate anytime in Account &amp; Verification.
                  </p>
                </div>
                <div>
                  <label htmlFor="onb-biz" className="block text-xs font-semibold text-ink-muted">
                    Registered Legal Company Name (Optional)
                  </label>
                  <input
                    id="onb-biz"
                    type="text"
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Apex Systems Nigeria Limited"
                    className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="onb-cac" className="block text-xs font-semibold text-ink-muted">
                      CAC RC Number (Optional)
                    </label>
                    <input
                      id="onb-cac"
                      type="text"
                      value={cacNumber}
                      onChange={(e) => setCacNumber(e.target.value)}
                      placeholder="RC-XXXXXXX"
                      className="font-mono-tabular mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-tin" className="block text-xs font-semibold text-ink-muted">
                      NRS TIN (Optional)
                    </label>
                    <input
                      id="onb-tin"
                      type="text"
                      value={tin}
                      onChange={(e) => setTin(e.target.value)}
                      placeholder="XXXXXXXX-0001"
                      className="font-mono-tabular mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="onb-addr" className="block text-xs font-semibold text-ink-muted">
                    Corporate Billing Address (Optional)
                  </label>
                  <input
                    id="onb-addr"
                    type="text"
                    value={businessAddress}
                    onChange={(e) => setBusinessAddress(e.target.value)}
                    placeholder="Head office street address"
                    className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm"
                  />
                </div>
              </>
            )}

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep(2)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </Button>
              <Button
                type="button"
                size="sm"
                loading={saving}
                onClick={() => void commitOnboarding(true)}
              >
                {businessName.trim() ? 'Save & Open Portal' : 'Skip & Open Portal'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
