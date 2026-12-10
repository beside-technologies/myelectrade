-- =============================================================================
-- MyElectrade Migration 0012: Wholesale Marketing & Broadcasts, Promo Codes,
-- Client CRM Notes, Buyer Engagement Scoring & 11th Role (Marketing & Growth Manager)
-- =============================================================================

-- 1. Granular Marketing Permission + 11th Official ERP Role
INSERT INTO public.permissions (code, module, resource, action, description) VALUES
  ('crm:marketing:manage', 'crm', 'marketing', 'manage', 'Create and send segmented stock-arrival broadcasts, manage promo codes, and view campaign ROI')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.roles (code, name, description, is_system) VALUES
  (
    'marketing_growth_manager',
    'Marketing & Growth Manager',
    'Runs stock-arrival email/in-app broadcasts, manages smart buyer segments, creates floor-safe wholesale promo codes, and tracks campaign ROI without payment, vault, or supplier cost access.',
    true
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_code, permission_code) VALUES
  ('owner', 'crm:marketing:manage'),
  ('ops_catalog_manager', 'crm:marketing:manage'),
  ('marketing_growth_manager', 'crm:marketing:manage'),
  ('marketing_growth_manager', 'crm:dealer:read'),
  ('marketing_growth_manager', 'catalog:product:read'),
  ('marketing_growth_manager', 'orders:order:read')
ON CONFLICT DO NOTHING;

-- Seed Built-In SOP for the 11th Role
INSERT INTO public.role_sops (role_code, daily_checklist, workflow_steps, sla_targets, reporting_cadence) VALUES
  (
    'marketing_growth_manager',
    '["Check newly published stock arrivals and restock waitlists for broadcast opportunities","Review Dormant (30+ day) and VIP buyer segments for targeted outreach","Audit campaign open, click, bounce, and attributed wholesale order ROI"]'::jsonb,
    '["Always send a test email to yourself and verify links before broadcasting to buyers","Segment broadcasts cleanly (Verified Resellers, VIP, Dormant, or Waitlist) to protect mail.myelectrade.com reputation","Coordinate promo code caps with Operations so discounts never undercut wholesale floors"]'::jsonb,
    '["Announce major newly cleared container stock within 2 hours of publishing","Keep campaign bounce rate below 2% via automatic suppression"]'::jsonb,
    'Weekly campaign conversion, buyer LTV & retention report'
  )
ON CONFLICT (role_code) DO NOTHING;

-- 2. Buyer Engagement, Subscription Status & Account Rep Assignment on Profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS marketing_opt_in BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS marketing_unsubscribed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS marketing_bounced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS engagement_score INT NOT NULL DEFAULT 0 CHECK (engagement_score >= 0 AND engagement_score <= 100),
  ADD COLUMN IF NOT EXISTS last_campaign_id UUID,
  ADD COLUMN IF NOT EXISTS assigned_rep_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_marketing_eligible
  ON public.profiles (marketing_opt_in, marketing_bounced, account_type);

CREATE INDEX IF NOT EXISTS idx_profiles_assigned_rep
  ON public.profiles (assigned_rep_user_id)
  WHERE assigned_rep_user_id IS NOT NULL;

-- 3. Wholesale Marketing Campaigns (Email + In-App Stock Broadcasts)
CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  subject TEXT NOT NULL,
  preview_text TEXT,
  body_text TEXT NOT NULL,
  cta_label TEXT NOT NULL DEFAULT 'View Live Wholesale Stock',
  cta_path TEXT NOT NULL DEFAULT '/catalog',
  target_segment TEXT NOT NULL CHECK (target_segment IN (
    'all_subscribed',
    'verified_resellers',
    'vip_buyers',
    'dormant_30d',
    'restock_waitlist',
    'account_dealer',
    'account_corporate',
    'account_individual'
  )),
  send_in_app_alert BOOLEAN NOT NULL DEFAULT true,
  budget_kobo BIGINT NOT NULL DEFAULT 0 CHECK (budget_kobo >= 0),
  actual_spend_kobo BIGINT NOT NULL DEFAULT 0 CHECK (actual_spend_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent', 'failed')),
  recipient_count INT NOT NULL DEFAULT 0,
  delivered_count INT NOT NULL DEFAULT 0,
  opened_count INT NOT NULL DEFAULT 0,
  clicked_count INT NOT NULL DEFAULT 0,
  bounced_count INT NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_status_created
  ON public.marketing_campaigns (status, created_at DESC);

ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_campaigns_select ON public.marketing_campaigns;
CREATE POLICY marketing_campaigns_select ON public.marketing_campaigns
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('crm:marketing:manage'))
    OR (SELECT private.has_permission('security:audit:read'))
  );

DROP POLICY IF EXISTS marketing_campaigns_manage ON public.marketing_campaigns;
CREATE POLICY marketing_campaigns_manage ON public.marketing_campaigns
  FOR ALL TO authenticated
  USING ((SELECT private.has_permission('crm:marketing:manage')))
  WITH CHECK ((SELECT private.has_permission('crm:marketing:manage')));

GRANT SELECT, INSERT, UPDATE ON public.marketing_campaigns TO authenticated;
GRANT ALL ON public.marketing_campaigns TO service_role;

-- 4. Campaign Recipient Delivery & Engagement Tracking
CREATE TABLE IF NOT EXISTS public.campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  resend_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'bounced', 'failed', 'unsubscribed')),
  open_count INT NOT NULL DEFAULT 0,
  click_count INT NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_resend_id
  ON public.campaign_recipients (resend_message_id)
  WHERE resend_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_campaign
  ON public.campaign_recipients (campaign_id, status);

ALTER TABLE public.campaign_recipients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS campaign_recipients_select ON public.campaign_recipients;
CREATE POLICY campaign_recipients_select ON public.campaign_recipients
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('crm:marketing:manage'))
    OR (SELECT private.has_permission('security:audit:read'))
  );

GRANT SELECT ON public.campaign_recipients TO authenticated;
GRANT ALL ON public.campaign_recipients TO service_role;

-- 5. Wholesale Promo / Discount Codes (Floor-Safe & Campaign-Linked)
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed_kobo')),
  discount_value BIGINT NOT NULL CHECK (discount_value > 0), -- bps (e.g. 250 = 2.5%) if percentage, or integer kobo if fixed_kobo
  min_order_kobo BIGINT NOT NULL DEFAULT 0 CHECK (min_order_kobo >= 0),
  max_uses INT CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count INT NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  campaign_id UUID REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_codes_active
  ON public.promo_codes (is_active, code);

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS promo_codes_select_staff ON public.promo_codes;
CREATE POLICY promo_codes_select_staff ON public.promo_codes
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('crm:marketing:manage'))
    OR (SELECT private.has_permission('catalog:pricing:write'))
    OR (SELECT private.has_permission('security:audit:read'))
  );

DROP POLICY IF EXISTS promo_codes_manage ON public.promo_codes;
CREATE POLICY promo_codes_manage ON public.promo_codes
  FOR ALL TO authenticated
  USING (
    (SELECT private.has_permission('crm:marketing:manage'))
    OR (SELECT private.has_permission('catalog:pricing:write'))
  )
  WITH CHECK (
    (SELECT private.has_permission('crm:marketing:manage'))
    OR (SELECT private.has_permission('catalog:pricing:write'))
  );

GRANT SELECT, INSERT, UPDATE ON public.promo_codes TO authenticated;
GRANT ALL ON public.promo_codes TO service_role;

-- 6. Client CRM Call / Visit / Follow-up Notes (Audit Trail per Buyer)
CREATE TABLE IF NOT EXISTS public.client_crm_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note_type TEXT NOT NULL DEFAULT 'follow_up' CHECK (note_type IN ('call', 'whatsapp', 'hub_visit', 'follow_up', 'risk_flag')),
  body TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_crm_notes_buyer_created
  ON public.client_crm_notes (buyer_user_id, created_at DESC);

ALTER TABLE public.client_crm_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS client_crm_notes_select_staff ON public.client_crm_notes;
CREATE POLICY client_crm_notes_select_staff ON public.client_crm_notes
  FOR SELECT TO authenticated
  USING (
    (SELECT private.has_permission('crm:dealer:read'))
    OR (SELECT private.has_permission('crm:support:reply'))
    OR (SELECT private.has_permission('crm:marketing:manage'))
  );

DROP POLICY IF EXISTS client_crm_notes_insert_staff ON public.client_crm_notes;
CREATE POLICY client_crm_notes_insert_staff ON public.client_crm_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (SELECT private.has_permission('crm:dealer:write'))
      OR (SELECT private.has_permission('crm:support:reply'))
      OR (SELECT private.has_permission('crm:marketing:manage'))
    )
  );

REVOKE DELETE ON public.client_crm_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.client_crm_notes TO authenticated;
GRANT ALL ON public.client_crm_notes TO service_role;

-- 7. Link Orders Optionally to Campaign Attribution & Promo Code
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS attributed_campaign_id UUID REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promo_code_id UUID REFERENCES public.promo_codes(id) ON DELETE SET NULL;
