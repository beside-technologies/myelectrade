# MyElectrade Engineering & Operations Guide

## 1. Repository & Private Asset Boundary
- All private PRD documents, Brand Book PDFs, concept sheets, raw logo backups, and legacy archive files live inside `private_docs/` and are excluded from Git via `.gitignore`.
- Only lightweight web runtime SVG/icon assets live in `public/brand/`.
- Never commit `.env`, `.env.local`, `*.pdf`, `PRD.md`, `*.py`, or server credentials.

## 2. Architecture Stack
- **Frontend**: Vite + React 18 + TypeScript + Tailwind CSS + React Router + TanStack Query + Zod + Vitest deployed on Cloudflare Pages (`public/_headers` + `public/_redirects`).
- **Backend & Database**: Supabase PostgreSQL with Row-Level Security enabled on every `public` table, private `SECURITY DEFINER` helpers, atomic stock-hold and picking RPCs, and immutable NRS-compliant sequential invoicing.
- **Media Storage**: Cloudinary Free with server-signed upload and short-lived private download Edge Functions (`cloudinary-sign-upload`, `cloudinary-sign-download`). Public product photos compress to WebP in the admin browser before upload; walkaround videos use unlisted external video links.
- **Auth & Email**: Supabase Auth with 1-tap Google Sign-In primary plus 6-digit Email OTP (`supabase/email-templates/otp-signin.html`) routed via Resend Free SMTP (100/day) and protected by Cloudflare Turnstile.
- **Backups & Maintenance**: GitHub Actions nightly `pg_dump -Fc` over Supabase Session pooler (port 5432) plus Cloudflare Scheduled Worker (`workers/cron-maintenance/`) for expired 60-minute stock-hold cleanup and keep-alive ping.

## 3. Strict Engineering & Brand Standards
- **Palette**: Carbon Black (`#111318`), Verified Emerald (`#059669` light) / Signal Emerald (`#10B981` dark), Pure White (`#FFFFFF`), and neutral slate surfaces.
- **Typography**: `Plus Jakarta Sans` (display and title-case `MyElectrade` wordmark), `Inter` (body and tables), `JetBrains Mono` (IMEIs, seal IDs, NRS invoice numbers, tabular Naira figures).
- **Content Integrity**: Zero em dashes, zero emojis, zero fabricated statistics, zero hardcoded bank account numbers, zero demo logins, and no unlaunched payment partners.
- **Money Precision**: All monetary values are integer kobo or integer USD cents (`BIGINT`). Never use floating-point currency math.

## 4. Founder Production Setup Checklist
1. Create a Supabase project and run the SQL migrations in `supabase/migrations/` in numeric order.
2. Promote the founding owner account via SQL in `staff` + `staff_roles` (`owner` role) and enable Supabase TOTP MFA for `owner` and `finance_controller` accounts.
3. Configure Supabase Auth: enable Google OAuth provider, configure Resend custom SMTP, paste `supabase/email-templates/otp-signin.html` into the Magic Link / Email OTP template (ensuring `{{ .Token }}` is present and OTP length is 6).
4. Set Edge Function secrets via `npx supabase secrets set`:
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `ALLOWED_ORIGINS` (your Cloudflare Pages / custom domain)
   - `TURNSTILE_SECRET_KEY`
   - `CRON_SHARED_SECRET`
5. Deploy Edge Functions (`cloudinary-sign-upload`, `cloudinary-sign-download`, `verify-device`).
6. Set Cloudflare Pages environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_TURNSTILE_SITE_KEY`, and optional `VITE_WHATSAPP_DESK_NUMBER`.
7. Add GitHub Repository Secrets for `.github/workflows/supabase-nightly-backup.yml`: `SUPABASE_DB_SESSION_URL` (Session pooler port 5432) and `BACKUP_ENCRYPTION_PASSPHRASE`.
8. Inside `/admin/payments`, add your verified corporate bank account(s) (Owner-only). Configure business CAC, TIN, Lagos Hub address, and default warranty windows before publishing stock.
