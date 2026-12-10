-- =============================================================================
-- MyElectrade Migration 0007: Complete Self-Service RBAC, Client CRM & Order Ops
-- Enables Owners and authorized RBAC staff to resolve daily staff, buyer, and
-- order issues from the Admin UI without developer SQL intervention.
-- Strictly adheres to Supabase Postgres Security & Performance Best Practices:
--   - Wrapped (SELECT auth.uid()) in all policies
--   - SET search_path = '' on every SECURITY DEFINER function
--   - Last-Owner protection (prevents accidental self-lockout)
--   - Immutable audit_log entry on every staff/order governance mutation
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ALLOW AUTHORIZED CRM STAFF TO MANAGE CLIENT PROFILES (CAPS, COOLDOWNS, TYPE)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_update_crm_staff ON public.profiles;
CREATE POLICY profiles_update_crm_staff ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('crm:dealer:write')))
  WITH CHECK ((SELECT private.has_permission('crm:dealer:write')));

-- Prevent accidental desync of profiles.email from auth.users.email even by staff
CREATE OR REPLACE FUNCTION private.protect_profile_governance_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL THEN
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Profile email is synced from Auth and cannot be edited directly';
    END IF;

    IF NOT private.has_permission('crm:dealer:write')
       AND NOT private.has_permission('crm:kyb:review') THEN
      IF NEW.max_open_unpaid_orders IS DISTINCT FROM OLD.max_open_unpaid_orders
         OR NEW.max_hold_units IS DISTINCT FROM OLD.max_hold_units
         OR NEW.hold_priority_suspended_until IS DISTINCT FROM OLD.hold_priority_suspended_until
         OR NEW.anonymized_at IS DISTINCT FROM OLD.anonymized_at THEN
        RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Account caps and cooldowns cannot be modified by self';
      END IF;

      IF NEW.account_type IS DISTINCT FROM OLD.account_type AND EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.owner_user_id = OLD.id AND o.kyb_status = 'verified'
      ) THEN
        RAISE EXCEPTION 'FORBIDDEN_FIELD_MUTATION: Account type is locked after business KYB verification';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. ALLOW FINANCE CONTROLLERS TO REPLY TO BUYER PAYMENT THREADS IN SUPPORT INBOX
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS support_threads_insert_staff ON public.support_threads;
CREATE POLICY support_threads_insert_staff ON public.support_threads
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (SELECT private.has_permission('crm:dealer:write'))
      OR (SELECT private.has_permission('orders:order:write'))
      OR (SELECT private.has_permission('finance:payment:confirm'))
    )
  );

DROP POLICY IF EXISTS support_threads_update_staff ON public.support_threads;
CREATE POLICY support_threads_update_staff ON public.support_threads
  FOR UPDATE TO authenticated
  USING (
    (SELECT private.has_permission('crm:dealer:write'))
    OR (SELECT private.has_permission('orders:order:write'))
    OR (SELECT private.has_permission('finance:payment:confirm'))
  )
  WITH CHECK (
    (SELECT private.has_permission('crm:dealer:write'))
    OR (SELECT private.has_permission('orders:order:write'))
    OR (SELECT private.has_permission('finance:payment:confirm'))
  );

DROP POLICY IF EXISTS support_messages_insert_staff ON public.support_messages;
CREATE POLICY support_messages_insert_staff ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND sender_kind = 'staff'
    AND (
      (SELECT private.has_permission('crm:dealer:write'))
      OR (SELECT private.has_permission('orders:order:write'))
      OR (SELECT private.has_permission('finance:payment:confirm'))
    )
  );

-- -----------------------------------------------------------------------------
-- 3. ATOMIC STAFF ONBOARDING & RBAC MANAGEMENT RPCs (WITH LAST-OWNER GUARD)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_staff_member(
  p_email TEXT,
  p_job_title TEXT,
  p_role_code TEXT,
  p_staff_code TEXT DEFAULT NULL,
  p_warehouse_code TEXT DEFAULT 'LAG-HUB-01'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_target_user_id UUID;
  v_staff_id UUID;
  v_final_staff_code TEXT;
  v_wh_id UUID;
  v_role_name TEXT;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('security:rbac:manage') THEN
    RAISE EXCEPTION 'FORBIDDEN: security:rbac:manage permission required';
  END IF;

  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'INVALID_EMAIL: Staff email is required';
  END IF;

  SELECT name INTO v_role_name FROM public.roles WHERE code = p_role_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_ROLE: Unknown role code %', p_role_code;
  END IF;

  SELECT id INTO v_target_user_id
  FROM public.profiles
  WHERE LOWER(email) = v_clean_email
  LIMIT 1;

  IF v_target_user_id IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: No signed-up account for %. Ask this staff member to sign in once at /app/sign-in first.', v_clean_email;
  END IF;

  v_final_staff_code := UPPER(TRIM(COALESCE(p_staff_code, '')));
  IF v_final_staff_code = '' THEN
    v_final_staff_code := 'STF-' || UPPER(SUBSTRING(REPLACE(v_target_user_id::text, '-', '') FROM 1 FOR 6));
  END IF;

  INSERT INTO public.staff (user_id, staff_code, job_title, is_active, created_by)
  VALUES (
    v_target_user_id,
    v_final_staff_code,
    COALESCE(NULLIF(TRIM(p_job_title), ''), v_role_name),
    true,
    v_actor
  )
  ON CONFLICT (user_id) DO UPDATE
    SET job_title = COALESCE(NULLIF(TRIM(p_job_title), ''), public.staff.job_title),
        is_active = true,
        updated_at = now()
  RETURNING id, staff_code INTO v_staff_id, v_final_staff_code;

  -- Segregation of Duties trigger (trg_incompatible_roles) executes automatically here
  INSERT INTO public.staff_roles (staff_id, role_code, assigned_by)
  VALUES (v_staff_id, p_role_code, v_actor)
  ON CONFLICT (staff_id, role_code) DO NOTHING;

  IF NULLIF(TRIM(COALESCE(p_warehouse_code, '')), '') IS NOT NULL THEN
    SELECT id INTO v_wh_id
    FROM public.warehouses
    WHERE code = UPPER(TRIM(p_warehouse_code)) AND is_active = true
    LIMIT 1;

    IF v_wh_id IS NOT NULL THEN
      INSERT INTO public.staff_warehouse_scopes (staff_id, warehouse_id)
      VALUES (v_staff_id, v_wh_id)
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.notifications (user_id, category, title, body, link_path)
  VALUES (
    v_target_user_id,
    'governance',
    'ERP Staff Access Granted',
    'Your account has been assigned the ' || v_role_name || ' role (' || v_final_staff_code || '). You can now switch to the ERP Admin portal.',
    '/admin'
  );

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'staff_role_assigned',
    'staff',
    v_staff_id::text,
    'Assigned role ' || p_role_code || ' to ' || v_clean_email,
    jsonb_build_object(
      'target_user_id', v_target_user_id,
      'email', v_clean_email,
      'staff_code', v_final_staff_code,
      'role_code', p_role_code,
      'warehouse_code', p_warehouse_code
    )
  );

  RETURN jsonb_build_object(
    'staff_id', v_staff_id,
    'user_id', v_target_user_id,
    'staff_code', v_final_staff_code,
    'role_code', p_role_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_staff_member(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_staff_member(TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_staff_access(
  p_staff_id UUID,
  p_action TEXT,
  p_role_code TEXT DEFAULT NULL,
  p_job_title TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_staff public.staff%ROWTYPE;
  v_other_owners INT := 0;
BEGIN
  IF v_actor IS NULL OR NOT private.has_permission('security:rbac:manage') THEN
    RAISE EXCEPTION 'FORBIDDEN: security:rbac:manage permission required';
  END IF;

  IF p_action NOT IN ('add_role', 'remove_role', 'deactivate', 'reactivate', 'update_title') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;

  SELECT * INTO v_staff FROM public.staff WHERE id = p_staff_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_NOT_FOUND';
  END IF;

  IF p_action = 'add_role' THEN
    IF p_role_code IS NULL OR NOT EXISTS (SELECT 1 FROM public.roles WHERE code = p_role_code) THEN
      RAISE EXCEPTION 'INVALID_ROLE';
    END IF;
    INSERT INTO public.staff_roles (staff_id, role_code, assigned_by)
    VALUES (p_staff_id, p_role_code, v_actor)
    ON CONFLICT (staff_id, role_code) DO NOTHING;

  ELSIF p_action = 'remove_role' THEN
    IF p_role_code = 'owner' THEN
      SELECT COUNT(*) INTO v_other_owners
      FROM public.staff s
      JOIN public.staff_roles sr ON sr.staff_id = s.id
      WHERE s.is_active = true AND sr.role_code = 'owner' AND s.id <> p_staff_id;

      IF v_other_owners < 1 THEN
        RAISE EXCEPTION 'LAST_OWNER_PROTECTED: Assign another active Owner before removing the owner role from this account.';
      END IF;
    END IF;

    DELETE FROM public.staff_roles
    WHERE staff_id = p_staff_id AND role_code = p_role_code;

  ELSIF p_action = 'deactivate' THEN
    IF EXISTS (SELECT 1 FROM public.staff_roles WHERE staff_id = p_staff_id AND role_code = 'owner') THEN
      SELECT COUNT(*) INTO v_other_owners
      FROM public.staff s
      JOIN public.staff_roles sr ON sr.staff_id = s.id
      WHERE s.is_active = true AND sr.role_code = 'owner' AND s.id <> p_staff_id;

      IF v_other_owners < 1 THEN
        RAISE EXCEPTION 'LAST_OWNER_PROTECTED: Assign another active Owner before deactivating this Owner account.';
      END IF;
    END IF;

    UPDATE public.staff SET is_active = false, updated_at = now() WHERE id = p_staff_id;

  ELSIF p_action = 'reactivate' THEN
    UPDATE public.staff SET is_active = true, updated_at = now() WHERE id = p_staff_id;

  ELSIF p_action = 'update_title' THEN
    UPDATE public.staff
    SET job_title = COALESCE(NULLIF(TRIM(p_job_title), ''), job_title),
        updated_at = now()
    WHERE id = p_staff_id;
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'staff_' || p_action,
    'staff',
    p_staff_id::text,
    COALESCE(NULLIF(TRIM(p_reason), ''), 'Staff access updated via Admin RBAC Desk'),
    jsonb_strip_nulls(jsonb_build_object(
      'target_user_id', v_staff.user_id,
      'staff_code', v_staff.staff_code,
      'role_code', p_role_code,
      'job_title', p_job_title
    ))
  );

  RETURN jsonb_build_object('ok', true, 'staff_id', p_staff_id, 'action', p_action);
END;
$$;

REVOKE ALL ON FUNCTION public.manage_staff_access(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_staff_access(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. ATOMIC ORDER EXCEPTION RPC (EXTEND HOLD / CANCEL UNPAID ORDER)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_manage_order_exception(
  p_order_id UUID,
  p_action TEXT,
  p_extra_minutes INT DEFAULT 120,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := (SELECT auth.uid());
  v_order public.orders%ROWTYPE;
  v_clamped_mins INT := GREATEST(15, LEAST(COALESCE(p_extra_minutes, 120), 1440));
  v_new_expiry TIMESTAMPTZ;
BEGIN
  IF v_actor IS NULL OR (
    NOT private.has_permission('orders:order:write')
    AND NOT private.has_permission('finance:payment:confirm')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN: orders:order:write or finance:payment:confirm permission required';
  END IF;

  IF p_action NOT IN ('extend_hold', 'cancel_order') THEN
    RAISE EXCEPTION 'INVALID_ACTION';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF p_action = 'extend_hold' THEN
    IF v_order.status NOT IN ('awaiting_payment', 'partially_paid', 'payment_review', 'expired') THEN
      RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE: Only unpaid or expired orders can have their hold window extended.';
    END IF;

    v_new_expiry := GREATEST(COALESCE(v_order.hold_expires_at, now()), now()) + make_interval(mins => v_clamped_mins);

    UPDATE public.orders
    SET hold_expires_at = v_new_expiry,
        status = CASE WHEN status = 'expired' THEN 'awaiting_payment' ELSE status END,
        updated_at = now()
    WHERE id = p_order_id;

    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_order.buyer_user_id,
      'order',
      'Stock Hold Extended (' || v_order.order_number || ')',
      'Our desk extended your payment hold window by ' || v_clamped_mins || ' minutes. Please complete your transfer before expiry.',
      '/app/orders/' || v_order.id::text
    );
  ELSE
    IF v_order.status NOT IN ('awaiting_payment', 'expired') OR v_order.paid_kobo > 0 THEN
      RAISE EXCEPTION 'ORDER_CANNOT_CANCEL: Orders with confirmed funds cannot be cancelled directly. Issue a Fiscal Credit Note instead.';
    END IF;

    UPDATE public.orders
    SET status = 'cancelled',
        hold_expires_at = now(),
        updated_at = now()
    WHERE id = p_order_id;

    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_order.buyer_user_id,
      'order',
      'Order Cancelled (' || v_order.order_number || ')',
      COALESCE(NULLIF(TRIM(p_reason), ''), 'This unpaid order was cancelled by our wholesale desk and reserved stock was released.'),
      '/app/orders/' || v_order.id::text
    );
  END IF;

  INSERT INTO public.audit_log (actor_user_id, action, entity_table, entity_id, reason, delta_json)
  VALUES (
    v_actor,
    'order_' || p_action,
    'orders',
    v_order.id::text,
    COALESCE(NULLIF(TRIM(p_reason), ''), p_action),
    jsonb_strip_nulls(jsonb_build_object(
      'order_number', v_order.order_number,
      'previous_status', v_order.status,
      'extra_minutes', CASE WHEN p_action = 'extend_hold' THEN v_clamped_mins ELSE NULL END,
      'new_hold_expires_at', v_new_expiry
    ))
  );

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'action', p_action,
    'new_hold_expires_at', v_new_expiry
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_manage_order_exception(UUID, TEXT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_manage_order_exception(UUID, TEXT, INT, TEXT) TO authenticated;
