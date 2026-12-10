-- =============================================================================
-- MyElectrade Migration 0006: Two-Way Media Support Chat, Notification Triggers & Atomic KYB Review
-- Strictly adheres to Supabase Postgres Security & Performance Best Practices:
--   - ENABLE ROW LEVEL SECURITY on every new public table
--   - Wrapped (select auth.uid()) in all policies
--   - Strict buyer vs staff sender_kind pinning (prevents impersonation)
--   - Automatic in-app notifications on staff replies & KYB decisions
--   - Atomic KYB approval upgrades dealer hold caps (10 -> 50 units, 2 -> 5 open orders)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TWO-WAY SUPPORT CHAT TABLES (Dealer <-> Admin with Signed Media Support)
-- -----------------------------------------------------------------------------
CREATE TABLE public.support_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'awaiting_buyer', 'resolved')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.support_threads(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('buyer', 'staff')),
  body TEXT NOT NULL DEFAULT '',
  cloudinary_public_id TEXT,
  cloudinary_resource_type TEXT CHECK (cloudinary_resource_type IS NULL OR cloudinary_resource_type IN ('image', 'video', 'raw')),
  original_filename TEXT,
  mime_type TEXT,
  read_by_buyer_at TIMESTAMPTZ,
  read_by_staff_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (LENGTH(TRIM(body)) > 0 OR cloudinary_public_id IS NOT NULL)
);

CREATE INDEX idx_support_threads_buyer ON public.support_threads (buyer_user_id, last_message_at DESC);
CREATE INDEX idx_support_threads_status ON public.support_threads (status, last_message_at DESC);
CREATE INDEX idx_support_messages_thread ON public.support_messages (thread_id, created_at ASC);

ALTER TABLE public.support_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;

-- Expand notifications category check to include 'chat' & 'kyb' cleanly
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_category_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_category_check
  CHECK (category IN ('order', 'payment', 'shipment', 'warranty', 'quote', 'stock_alert', 'governance', 'chat', 'kyb'));

-- -----------------------------------------------------------------------------
-- 2. RLS POLICIES FOR SUPPORT THREADS & MESSAGES (Customer A vs B Isolation)
-- -----------------------------------------------------------------------------
CREATE POLICY support_threads_select ON public.support_threads
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR (organization_id IS NOT NULL AND (SELECT private.is_org_member(organization_id)))
    OR (SELECT private.has_permission('crm:dealer:read'))
    OR (SELECT private.has_permission('orders:order:read'))
  );

CREATE POLICY support_threads_insert_buyer ON public.support_threads
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND buyer_user_id = (SELECT auth.uid())
    AND status = 'open'
    AND (organization_id IS NULL OR (SELECT private.is_org_member(organization_id)))
  );

CREATE POLICY support_threads_insert_staff ON public.support_threads
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('orders:order:write')))
  );

CREATE POLICY support_threads_update_staff ON public.support_threads
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('orders:order:write')))
  WITH CHECK ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('orders:order:write')));

CREATE POLICY support_messages_select ON public.support_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_threads st
      WHERE st.id = thread_id
        AND (
          st.buyer_user_id = (SELECT auth.uid())
          OR (st.organization_id IS NOT NULL AND (SELECT private.is_org_member(st.organization_id)))
          OR (SELECT private.has_permission('crm:dealer:read'))
          OR (SELECT private.has_permission('orders:order:read'))
        )
    )
  );

-- Buyers can ONLY post with sender_kind = 'buyer' into their own threads
CREATE POLICY support_messages_insert_buyer ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND sender_kind = 'buyer'
    AND EXISTS (
      SELECT 1 FROM public.support_threads st
      WHERE st.id = thread_id
        AND (
          st.buyer_user_id = (SELECT auth.uid())
          OR (st.organization_id IS NOT NULL AND (SELECT private.is_org_member(st.organization_id)))
        )
    )
  );

-- Staff can ONLY post with sender_kind = 'staff'
CREATE POLICY support_messages_insert_staff ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND sender_kind = 'staff'
    AND ((SELECT private.has_permission('crm:dealer:write')) OR (SELECT private.has_permission('orders:order:write')))
  );

GRANT SELECT, INSERT, UPDATE ON public.support_threads TO authenticated;
GRANT SELECT, INSERT ON public.support_messages TO authenticated;
GRANT ALL ON public.support_threads, public.support_messages TO service_role;

-- -----------------------------------------------------------------------------
-- 3. AUTOMATIC IN-APP NOTIFICATION TRIGGER ON SUPPORT MESSAGES
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.on_support_message_inserted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_thread public.support_threads%ROWTYPE;
BEGIN
  SELECT * INTO v_thread FROM public.support_threads WHERE id = NEW.thread_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  UPDATE public.support_threads
  SET last_message_at = NEW.created_at,
      status = CASE
        WHEN NEW.sender_kind = 'staff' THEN 'awaiting_buyer'
        ELSE 'open'
      END,
      updated_at = now()
  WHERE id = NEW.thread_id;

  -- When staff sends a message to a dealer, create an in-app alert automatically
  IF NEW.sender_kind = 'staff' THEN
    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_thread.buyer_user_id,
      'chat',
      'New message from MyElectrade Desk: ' || LEFT(v_thread.subject, 70),
      CASE
        WHEN LENGTH(TRIM(NEW.body)) > 0 THEN LEFT(TRIM(NEW.body), 160)
        ELSE 'Sent an attachment (' || COALESCE(NEW.original_filename, 'media file') || ').'
      END,
      '/app/messages?thread=' || v_thread.id::text
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_support_message_inserted ON public.support_messages;
CREATE TRIGGER trg_on_support_message_inserted
  AFTER INSERT ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION private.on_support_message_inserted();

-- -----------------------------------------------------------------------------
-- 4. ATOMIC KYB REVIEW RPC (Approve/Reject + Auto Hold-Cap Upgrade + In-App Alert)
-- -----------------------------------------------------------------------------

-- Allow KYB reviewers (crm:kyb:review) to upgrade verified dealer hold caps via review_kyb_submission,
-- and lock profiles.account_type at the database layer once an organization is KYB verified.
CREATE OR REPLACE FUNCTION private.protect_profile_governance_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL
     AND NOT private.has_permission('crm:dealer:write')
     AND NOT private.has_permission('crm:kyb:review') THEN
    IF NEW.max_open_unpaid_orders IS DISTINCT FROM OLD.max_open_unpaid_orders
       OR NEW.max_hold_units IS DISTINCT FROM OLD.max_hold_units
       OR NEW.hold_priority_suspended_until IS DISTINCT FROM OLD.hold_priority_suspended_until
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at THEN
      RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Account caps, cooldowns, and email cannot be modified by self';
    END IF;

    IF NEW.account_type IS DISTINCT FROM OLD.account_type AND EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.owner_user_id = OLD.id AND o.kyb_status = 'verified'
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Account type is locked after business KYB verification';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_kyb_submission(
  p_kyb_id UUID,
  p_decision TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_kyb public.kyb_submissions%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_owner_email TEXT;
BEGIN
  IF v_uid IS NULL OR NOT private.has_permission('crm:kyb:review') THEN
    RAISE EXCEPTION 'FORBIDDEN: crm:kyb:review permission required';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;

  SELECT * INTO v_kyb FROM public.kyb_submissions WHERE id = p_kyb_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'KYB_SUBMISSION_NOT_FOUND';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = v_kyb.organization_id FOR UPDATE;
  SELECT email INTO v_owner_email FROM public.profiles WHERE id = v_org.owner_user_id;

  UPDATE public.kyb_submissions
  SET status = p_decision,
      review_notes = NULLIF(TRIM(COALESCE(p_notes, '')), ''),
      reviewed_by = v_uid,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = v_kyb.id;

  IF p_decision = 'approved' THEN
    UPDATE public.organizations
    SET kyb_status = 'verified', updated_at = now()
    WHERE id = v_org.id;

    -- Automatically raise verified dealer stock-hold caps
    UPDATE public.profiles
    SET max_hold_units = GREATEST(max_hold_units, 50),
        max_open_unpaid_orders = GREATEST(max_open_unpaid_orders, 5),
        updated_at = now()
    WHERE id = v_org.owner_user_id;

    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_org.owner_user_id,
      'kyb',
      'Business KYB Verified',
      'Your ' || v_kyb.document_type || ' for ' || v_org.legal_name || ' is approved. Your wholesale hold cap has been raised to 50 units and 5 open orders.',
      '/app/account'
    );
  ELSE
    UPDATE public.organizations
    SET kyb_status = CASE WHEN kyb_status = 'verified' THEN 'verified' ELSE 'rejected' END,
        updated_at = now()
    WHERE id = v_org.id;

    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_org.owner_user_id,
      'kyb',
      'KYB Document Requires Re-Upload',
      'Your ' || v_kyb.document_type || ' could not be approved. Reason: ' || COALESCE(NULLIF(TRIM(p_notes), ''), 'Document was unclear or incomplete. Please upload a clearer copy.'),
      '/app/account'
    );
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_uid,
    'kyb_' || p_decision,
    'kyb_submissions',
    v_kyb.id::text,
    p_notes,
    jsonb_build_object('organization_id', v_org.id, 'document_type', v_kyb.document_type, 'decision', p_decision)
  );

  RETURN jsonb_build_object(
    'decision', p_decision,
    'organization_id', v_org.id,
    'organization_name', v_org.legal_name,
    'recipient_user_id', v_org.owner_user_id,
    'recipient_email', v_owner_email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_kyb_submission(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_kyb_submission(UUID, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. AUTOMATIC IN-APP NOTIFICATION TRIGGER ON PAYMENT TRANCHE REVIEW
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.on_payment_submission_reviewed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('confirmed', 'rejected') THEN
    SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
    IF FOUND THEN
      INSERT INTO public.notifications (user_id, category, title, body, link_path)
      VALUES (
        v_order.buyer_user_id,
        'payment',
        CASE
          WHEN NEW.status = 'confirmed' THEN 'Payment Tranche Confirmed (' || v_order.order_number || ')'
          ELSE 'Payment Tranche Rejected (' || v_order.order_number || ')'
        END,
        CASE
          WHEN NEW.status = 'confirmed' THEN 'Transfer session ' || NEW.transfer_session_id || ' was verified against corporate bank alerts.'
          ELSE 'Transfer session ' || NEW.transfer_session_id || ' could not be verified. ' || COALESCE(NEW.review_notes, 'Please upload a clearer receipt.')
        END,
        '/app/orders/' || v_order.id::text
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_payment_submission_reviewed ON public.payment_submissions;
CREATE TRIGGER trg_on_payment_submission_reviewed
  AFTER UPDATE OF status ON public.payment_submissions
  FOR EACH ROW EXECUTE FUNCTION private.on_payment_submission_reviewed();

-- -----------------------------------------------------------------------------
-- 6. AUTOMATIC IN-APP NOTIFICATION TRIGGER ON WARRANTY RMA DECISIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.on_warranty_claim_reviewed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('approved_swap', 'approved_credit', 'rejected_with_reason') THEN
    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      NEW.buyer_user_id,
      'warranty',
      CASE
        WHEN NEW.status = 'approved_swap' THEN 'Warranty Replacement Approved (' || NEW.rma_number || ')'
        WHEN NEW.status = 'approved_credit' THEN 'Warranty Store Credit Approved (' || NEW.rma_number || ')'
        ELSE 'Warranty Claim Update (' || NEW.rma_number || ')'
      END,
      COALESCE(
        NULLIF(TRIM(NEW.resolution_notes), ''),
        'Your Lagos Hub QA warranty inspection status changed to ' || REPLACE(NEW.status, '_', ' ') || '.'
      ),
      '/app/warranty'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_warranty_claim_reviewed ON public.warranty_claims;
CREATE TRIGGER trg_on_warranty_claim_reviewed
  AFTER UPDATE OF status ON public.warranty_claims
  FOR EACH ROW EXECUTE FUNCTION private.on_warranty_claim_reviewed();
