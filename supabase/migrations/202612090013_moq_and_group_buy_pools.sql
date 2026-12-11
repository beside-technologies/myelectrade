-- =============================================================================
-- MyElectrade Migration 0013: 3-Unit MOQ Enforcement & Group Buy ("Buy Together") Pools
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. GROUP BUY POOLS & MEMBERS TABLES
CREATE TABLE IF NOT EXISTS public.group_buy_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_code TEXT NOT NULL UNIQUE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  creator_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  creator_display_name TEXT NOT NULL DEFAULT 'Buyer',
  target_units INT NOT NULL DEFAULT 3 CHECK (target_units >= 3 AND target_units <= 20),
  filled_units INT NOT NULL DEFAULT 0 CHECK (filled_units >= 0 AND filled_units <= target_units),
  unit_price_snapshot_kobo BIGINT NOT NULL CHECK (unit_price_snapshot_kobo > 0),
  is_public BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'expired', 'cancelled')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '48 hours'),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_buy_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id UUID NOT NULL REFERENCES public.group_buy_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  member_display_name TEXT NOT NULL DEFAULT 'Buyer',
  qty INT NOT NULL CHECK (qty >= 1 AND qty <= 2),
  delivery_risk_mode TEXT NOT NULL DEFAULT 'hub_pickup'
    CHECK (delivery_risk_mode IN ('hub_pickup', 'lagos_bonded_delivery', 'interstate_buyer_risk', 'interstate_insured')),
  delivery_address TEXT NOT NULL DEFAULT 'Hub Pickup',
  shipping_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (shipping_fee_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'committed'
    CHECK (status IN ('committed', 'order_created', 'left', 'expired')),
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Link generated individual orders back to their completed Group Buy pool
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS group_buy_pool_id UUID REFERENCES public.group_buy_pools(id) ON DELETE SET NULL;

-- Performance & integrity indexes
CREATE INDEX IF NOT EXISTS idx_group_buy_pools_status_expires
  ON public.group_buy_pools (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_group_buy_pools_variant_status
  ON public.group_buy_pools (variant_id, status);
CREATE INDEX IF NOT EXISTS idx_group_buy_pools_creator
  ON public.group_buy_pools (creator_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_group_buy_members_pool_status
  ON public.group_buy_members (pool_id, status);
CREATE INDEX IF NOT EXISTS idx_group_buy_members_user_status
  ON public.group_buy_members (user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_buy_members_active_unique
  ON public.group_buy_members (pool_id, user_id)
  WHERE status IN ('committed', 'order_created');

CREATE INDEX IF NOT EXISTS idx_orders_group_buy_pool
  ON public.orders (group_buy_pool_id)
  WHERE group_buy_pool_id IS NOT NULL;

-- 2. ROW LEVEL SECURITY (Zero-PII public open-pool discovery; strict member/staff read)
ALTER TABLE public.group_buy_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_buy_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gbp_select_anon ON public.group_buy_pools;
CREATE POLICY gbp_select_anon ON public.group_buy_pools
  FOR SELECT TO anon
  USING (status = 'open' AND expires_at > now());

DROP POLICY IF EXISTS gbp_select_authenticated ON public.group_buy_pools;
CREATE POLICY gbp_select_authenticated ON public.group_buy_pools
  FOR SELECT TO authenticated
  USING (
    (status = 'open' AND expires_at > now())
    OR creator_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.group_buy_members m
      WHERE m.pool_id = group_buy_pools.id
        AND m.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_permission('orders:order:read'))
    OR (SELECT private.has_permission('crm:dealer:read'))
  );

DROP POLICY IF EXISTS gbm_select_own_or_staff ON public.group_buy_members;
CREATE POLICY gbm_select_own_or_staff ON public.group_buy_members
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_permission('orders:order:read'))
    OR (SELECT private.has_permission('crm:dealer:read'))
  );

-- Explicit least-privilege table grants (all mutations go through atomic RPCs below)
GRANT SELECT ON public.group_buy_pools TO anon, authenticated;
GRANT SELECT ON public.group_buy_members TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.group_buy_pools FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.group_buy_members FROM anon, authenticated;
GRANT ALL ON public.group_buy_pools, public.group_buy_members TO service_role;

-- 3. ENFORCE 3-UNIT MINIMUM ORDER QUANTITY (MOQ) ON DIRECT WHOLESALE CHECKOUT
CREATE OR REPLACE FUNCTION public.create_wholesale_order(
  p_idempotency_key TEXT,
  p_organization_id UUID,
  p_items JSONB,
  p_expected_total_kobo BIGINT,
  p_delivery_risk_mode TEXT,
  p_delivery_address TEXT,
  p_shipping_fee_kobo BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_profile public.profiles%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_open_unpaid_count INT;
  v_total_units INT := 0;
  v_subtotal_kobo BIGINT := 0;
  v_vat_mode TEXT;
  v_vat_kobo BIGINT := 0;
  v_grand_total_kobo BIGINT := 0;
  v_item RECORD;
  v_variant public.product_variants%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_held_qty INT;
  v_effective_available INT;
  v_order_id UUID;
  v_order_number TEXT;
  v_hold_priority BOOLEAN := true;
  v_hold_expires TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign-in required';
  END IF;

  IF p_idempotency_key IS NULL OR LENGTH(TRIM(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  -- Idempotent replay check
  SELECT * INTO v_existing_order FROM public.orders WHERE idempotency_key = p_idempotency_key AND buyer_user_id = v_uid;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'created',
      'order_id', v_existing_order.id,
      'order_number', v_existing_order.order_number,
      'total_kobo', v_existing_order.total_kobo,
      'hold_expires_at', v_existing_order.hold_expires_at
    );
  END IF;

  IF p_organization_id IS NOT NULL AND NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_ORGANIZATION';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  -- Anti-hoarding open unpaid order cap
  SELECT COUNT(*)::INT INTO v_open_unpaid_count
  FROM public.orders
  WHERE buyer_user_id = v_uid
    AND status IN ('awaiting_payment', 'partially_paid');

  IF v_open_unpaid_count >= v_profile.max_open_unpaid_orders THEN
    RAISE EXCEPTION 'OPEN_ORDER_CAP_REACHED: Complete or cancel an existing unpaid order before creating another';
  END IF;

  IF v_profile.hold_priority_suspended_until IS NOT NULL AND v_profile.hold_priority_suspended_until > now() THEN
    v_hold_priority := false;
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART';
  END IF;

  -- Lock variants in deterministic UUID order to prevent deadlocks & verify live stock
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value ->> 'variant_id')
  LOOP
    SELECT * INTO v_variant
    FROM public.product_variants
    WHERE id = (v_item.value ->> 'variant_id')::UUID AND is_active = true
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'VARIANT_UNAVAILABLE: %', (v_item.value ->> 'variant_id');
    END IF;

    SELECT * INTO v_product FROM public.products WHERE id = v_variant.product_id AND is_published = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_UNPUBLISHED';
    END IF;

    SELECT COALESCE(SUM(oi.qty), 0)::INT INTO v_held_qty
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.variant_id = v_variant.id
      AND o.status IN ('awaiting_payment', 'partially_paid')
      AND o.hold_priority_granted = true
      AND o.hold_expires_at > now();

    v_effective_available := GREATEST(0, v_variant.available_qty - v_held_qty);

    IF (v_item.value ->> 'qty')::INT <= 0 OR (v_item.value ->> 'qty')::INT > v_effective_available THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: % has only % units available', v_variant.sku, v_effective_available;
    END IF;

    v_total_units := v_total_units + (v_item.value ->> 'qty')::INT;
    v_subtotal_kobo := v_subtotal_kobo + (v_variant.unit_price_kobo * (v_item.value ->> 'qty')::INT);
  END LOOP;

  -- Enforce 3-unit Minimum Order Quantity (mix any products or variants)
  IF v_total_units < 3 THEN
    RAISE EXCEPTION 'MINIMUM_ORDER_QTY_3: Direct wholesale checkout requires at least 3 total units. To buy 1 or 2 units, start or join a Group Buy pool.';
  END IF;

  IF v_hold_priority AND v_total_units > v_profile.max_hold_units THEN
    RAISE EXCEPTION 'HOLD_UNIT_CAP_EXCEEDED: Current account cap is % units per unpaid hold', v_profile.max_hold_units;
  END IF;

  SELECT vat_mode INTO v_vat_mode FROM public.governance_settings WHERE id = 1;
  IF COALESCE(v_vat_mode, 'standard_7_5') = 'standard_7_5' THEN
    v_vat_kobo := ROUND((v_subtotal_kobo::NUMERIC * 75) / 1000)::BIGINT;
  ELSE
    v_vat_kobo := 0;
  END IF;

  v_grand_total_kobo := v_subtotal_kobo + v_vat_kobo + GREATEST(0, COALESCE(p_shipping_fee_kobo, 0));

  IF p_expected_total_kobo IS DISTINCT FROM v_grand_total_kobo THEN
    RETURN jsonb_build_object(
      'status', 'PRICE_CHANGED',
      'expected_total_kobo', p_expected_total_kobo,
      'current_total_kobo', v_grand_total_kobo,
      'subtotal_kobo', v_subtotal_kobo,
      'vat_kobo', v_vat_kobo
    );
  END IF;

  v_hold_expires := CASE WHEN v_hold_priority THEN now() + INTERVAL '60 minutes' ELSE NULL END;

  INSERT INTO public.orders (
    idempotency_key,
    buyer_user_id,
    organization_id,
    subtotal_kobo,
    shipping_fee_kobo,
    vat_kobo,
    total_kobo,
    delivery_risk_mode,
    unboxing_video_policy_accepted_at,
    delivery_address,
    hold_expires_at,
    hold_priority_granted
  )
  VALUES (
    p_idempotency_key,
    v_uid,
    p_organization_id,
    v_subtotal_kobo,
    GREATEST(0, COALESCE(p_shipping_fee_kobo, 0)),
    v_vat_kobo,
    v_grand_total_kobo,
    p_delivery_risk_mode,
    now(),
    p_delivery_address,
    v_hold_expires,
    v_hold_priority
  )
  RETURNING id, order_number INTO v_order_id, v_order_number;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    SELECT *
    INTO v_variant
    FROM public.product_variants pv
    WHERE pv.id = (v_item.value ->> 'variant_id')::UUID;

    INSERT INTO public.order_items (
      order_id, variant_id, sku_snapshot, title_snapshot, spec_snapshot,
      qty, unit_price_kobo, line_total_kobo
    )
    VALUES (
      v_order_id,
      v_variant.id,
      v_variant.sku,
      (SELECT title FROM public.products WHERE id = v_variant.product_id),
      v_variant.storage_label || ' / ' || v_variant.color_label || ' / ' || v_variant.sim_spec || ' / ' || v_variant.grade,
      (v_item.value ->> 'qty')::INT,
      v_variant.unit_price_kobo,
      v_variant.unit_price_kobo * (v_item.value ->> 'qty')::INT
    );
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'created',
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_kobo', v_grand_total_kobo,
    'hold_expires_at', v_hold_expires
  );
END;
$$;

-- 4. ATOMIC RPC: START A 3-UNIT GROUP BUY POOL (1 OR 2 INITIAL SLOTS)
CREATE OR REPLACE FUNCTION public.start_group_buy_pool(
  p_variant_id UUID,
  p_qty INT,
  p_delivery_risk_mode TEXT DEFAULT 'hub_pickup',
  p_delivery_address TEXT DEFAULT 'Hub Pickup',
  p_shipping_fee_kobo BIGINT DEFAULT 0,
  p_organization_id UUID DEFAULT NULL,
  p_is_public BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_profile public.profiles%ROWTYPE;
  v_variant public.product_variants%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_held_qty INT;
  v_effective_available INT;
  v_open_pools INT;
  v_display_name TEXT;
  v_pool_code TEXT;
  v_pool_id UUID;
  v_expires TIMESTAMPTZ := now() + INTERVAL '48 hours';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign-in required to start a Group Buy pool';
  END IF;

  IF p_qty NOT IN (1, 2) THEN
    RAISE EXCEPTION 'INVALID_QTY: Group Buy slots are for 1 or 2 units. Orders of 3+ units check out directly.';
  END IF;

  IF p_organization_id IS NOT NULL AND NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_ORGANIZATION';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  -- Prevent spamming dozens of open pools
  SELECT COUNT(*)::INT INTO v_open_pools
  FROM public.group_buy_pools
  WHERE creator_user_id = v_uid
    AND status = 'open'
    AND expires_at > now();

  IF v_open_pools >= 3 THEN
    RAISE EXCEPTION 'OPEN_POOL_LIMIT: You already have 3 open Group Buy pools. Wait for one to complete or leave an open pool first.';
  END IF;

  SELECT * INTO v_variant
  FROM public.product_variants
  WHERE id = p_variant_id AND is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VARIANT_UNAVAILABLE';
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = v_variant.product_id AND is_published = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_UNPUBLISHED';
  END IF;

  SELECT COALESCE(SUM(oi.qty), 0)::INT INTO v_held_qty
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.variant_id = v_variant.id
    AND o.status IN ('awaiting_payment', 'partially_paid')
    AND o.hold_priority_granted = true
    AND o.hold_expires_at > now();

  v_effective_available := GREATEST(0, v_variant.available_qty - v_held_qty);
  IF v_effective_available < 3 THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: At least 3 units must be in stock to open a Group Buy pool (% available)', v_effective_available;
  END IF;

  -- Non-PII public first name only
  v_display_name := COALESCE(
    NULLIF(SPLIT_PART(TRIM(COALESCE(v_profile.full_name, '')), ' ', 1), ''),
    'Verified Buyer'
  );

  v_pool_code := 'MET-GRP-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.group_buy_pools (
    pool_code,
    product_id,
    variant_id,
    creator_user_id,
    creator_display_name,
    target_units,
    filled_units,
    unit_price_snapshot_kobo,
    is_public,
    status,
    expires_at
  )
  VALUES (
    v_pool_code,
    v_product.id,
    v_variant.id,
    v_uid,
    v_display_name,
    3,
    p_qty,
    v_variant.unit_price_kobo,
    COALESCE(p_is_public, true),
    'open',
    v_expires
  )
  RETURNING id INTO v_pool_id;

  INSERT INTO public.group_buy_members (
    pool_id,
    user_id,
    organization_id,
    member_display_name,
    qty,
    delivery_risk_mode,
    delivery_address,
    shipping_fee_kobo,
    status
  )
  VALUES (
    v_pool_id,
    v_uid,
    p_organization_id,
    v_display_name,
    p_qty,
    COALESCE(NULLIF(TRIM(p_delivery_risk_mode), ''), 'hub_pickup'),
    COALESCE(NULLIF(TRIM(p_delivery_address), ''), 'Hub Pickup'),
    GREATEST(0, COALESCE(p_shipping_fee_kobo, 0)),
    'committed'
  );

  RETURN jsonb_build_object(
    'status', 'open',
    'pool_id', v_pool_id,
    'pool_code', v_pool_code,
    'filled_units', p_qty,
    'target_units', 3,
    'expires_at', v_expires
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_group_buy_pool(UUID, INT, TEXT, TEXT, BIGINT, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_group_buy_pool(UUID, INT, TEXT, TEXT, BIGINT, UUID, BOOLEAN) TO authenticated;

-- 5. ATOMIC RPC: JOIN GROUP BUY POOL -> AUTO-CREATES INDIVIDUAL ORDERS WHEN 3/3 SLOTS FILL
CREATE OR REPLACE FUNCTION public.join_group_buy_pool(
  p_pool_code TEXT,
  p_qty INT,
  p_delivery_risk_mode TEXT DEFAULT 'hub_pickup',
  p_delivery_address TEXT DEFAULT 'Hub Pickup',
  p_shipping_fee_kobo BIGINT DEFAULT 0,
  p_organization_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_profile public.profiles%ROWTYPE;
  v_pool public.group_buy_pools%ROWTYPE;
  v_variant public.product_variants%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_held_qty INT;
  v_effective_available INT;
  v_display_name TEXT;
  v_new_filled INT;
  v_vat_mode TEXT;
  v_member RECORD;
  v_sub_kobo BIGINT;
  v_vat_kobo BIGINT;
  v_total_kobo BIGINT;
  v_order_id UUID;
  v_order_number TEXT;
  v_my_order_id UUID := NULL;
  v_alerts JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sign-in required to join a Group Buy pool';
  END IF;

  IF p_qty NOT IN (1, 2) THEN
    RAISE EXCEPTION 'INVALID_QTY: Choose 1 or 2 units to join this pool.';
  END IF;

  IF p_organization_id IS NOT NULL AND NOT private.is_org_member(p_organization_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_ORGANIZATION';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFILE_NOT_FOUND';
  END IF;

  -- Lock the pool row atomically to prevent concurrent over-booking
  SELECT * INTO v_pool
  FROM public.group_buy_pools
  WHERE pool_code = UPPER(TRIM(p_pool_code))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'POOL_NOT_FOUND';
  END IF;

  IF v_pool.status <> 'open' OR v_pool.expires_at <= now() THEN
    RAISE EXCEPTION 'POOL_CLOSED: This Group Buy pool is no longer open.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_buy_members
    WHERE pool_id = v_pool.id
      AND user_id = v_uid
      AND status IN ('committed', 'order_created')
  ) THEN
    RAISE EXCEPTION 'ALREADY_JOINED: You already hold a slot in this Group Buy pool.';
  END IF;

  IF (v_pool.filled_units + p_qty) > v_pool.target_units THEN
    RAISE EXCEPTION 'NOT_ENOUGH_SLOTS: Only % slot(s) remaining in this pool.', (v_pool.target_units - v_pool.filled_units);
  END IF;

  -- Lock variant row & verify live stock covers the pool
  SELECT * INTO v_variant
  FROM public.product_variants
  WHERE id = v_pool.variant_id AND is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VARIANT_UNAVAILABLE';
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = v_variant.product_id AND is_published = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_UNPUBLISHED';
  END IF;

  SELECT COALESCE(SUM(oi.qty), 0)::INT INTO v_held_qty
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.variant_id = v_variant.id
    AND o.status IN ('awaiting_payment', 'partially_paid')
    AND o.hold_priority_granted = true
    AND o.hold_expires_at > now();

  v_effective_available := GREATEST(0, v_variant.available_qty - v_held_qty);
  IF v_effective_available < v_pool.target_units THEN
    RAISE EXCEPTION 'INSUFFICIENT_STOCK: Only % units currently available for this SKU.', v_effective_available;
  END IF;

  v_display_name := COALESCE(
    NULLIF(SPLIT_PART(TRIM(COALESCE(v_profile.full_name, '')), ' ', 1), ''),
    'Verified Buyer'
  );

  INSERT INTO public.group_buy_members (
    pool_id,
    user_id,
    organization_id,
    member_display_name,
    qty,
    delivery_risk_mode,
    delivery_address,
    shipping_fee_kobo,
    status
  )
  VALUES (
    v_pool.id,
    v_uid,
    p_organization_id,
    v_display_name,
    p_qty,
    COALESCE(NULLIF(TRIM(p_delivery_risk_mode), ''), 'hub_pickup'),
    COALESCE(NULLIF(TRIM(p_delivery_address), ''), 'Hub Pickup'),
    GREATEST(0, COALESCE(p_shipping_fee_kobo, 0)),
    'committed'
  );

  v_new_filled := v_pool.filled_units + p_qty;

  -- Not yet full: update filled count and stay open
  IF v_new_filled < v_pool.target_units THEN
    UPDATE public.group_buy_pools
    SET filled_units = v_new_filled, updated_at = now()
    WHERE id = v_pool.id;

    RETURN jsonb_build_object(
      'status', 'open',
      'pool_id', v_pool.id,
      'pool_code', v_pool.pool_code,
      'filled_units', v_new_filled,
      'target_units', v_pool.target_units
    );
  END IF;

  -- Pool reached target (3/3): complete pool and generate individual orders for every participant!
  UPDATE public.group_buy_pools
  SET filled_units = v_new_filled,
      status = 'completed',
      completed_at = now(),
      updated_at = now()
  WHERE id = v_pool.id;

  SELECT vat_mode INTO v_vat_mode FROM public.governance_settings WHERE id = 1;

  FOR v_member IN
    SELECT * FROM public.group_buy_members
    WHERE pool_id = v_pool.id AND status = 'committed'
    ORDER BY joined_at ASC
  LOOP
    v_sub_kobo := v_variant.unit_price_kobo * v_member.qty;
    IF COALESCE(v_vat_mode, 'standard_7_5') = 'standard_7_5' THEN
      v_vat_kobo := ROUND((v_sub_kobo::NUMERIC * 75) / 1000)::BIGINT;
    ELSE
      v_vat_kobo := 0;
    END IF;
    v_total_kobo := v_sub_kobo + v_vat_kobo + GREATEST(0, v_member.shipping_fee_kobo);

    INSERT INTO public.orders (
      idempotency_key,
      buyer_user_id,
      organization_id,
      group_buy_pool_id,
      subtotal_kobo,
      shipping_fee_kobo,
      vat_kobo,
      total_kobo,
      delivery_risk_mode,
      unboxing_video_policy_accepted_at,
      delivery_address,
      hold_expires_at,
      hold_priority_granted
    )
    VALUES (
      'grp_' || v_pool.id::TEXT || '_' || v_member.user_id::TEXT,
      v_member.user_id,
      v_member.organization_id,
      v_pool.id,
      v_sub_kobo,
      GREATEST(0, v_member.shipping_fee_kobo),
      v_vat_kobo,
      v_total_kobo,
      v_member.delivery_risk_mode,
      now(),
      v_member.delivery_address,
      now() + INTERVAL '60 minutes',
      true
    )
    RETURNING id, order_number INTO v_order_id, v_order_number;

    INSERT INTO public.order_items (
      order_id, variant_id, sku_snapshot, title_snapshot, spec_snapshot,
      qty, unit_price_kobo, line_total_kobo
    )
    VALUES (
      v_order_id,
      v_variant.id,
      v_variant.sku,
      v_product.title,
      v_variant.storage_label || ' / ' || v_variant.color_label || ' / ' || v_variant.sim_spec || ' / ' || v_variant.grade,
      v_member.qty,
      v_variant.unit_price_kobo,
      v_sub_kobo
    );

    UPDATE public.group_buy_members
    SET status = 'order_created',
        order_id = v_order_id,
        updated_at = now()
    WHERE id = v_member.id;

    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    VALUES (
      v_member.user_id,
      'order',
      'Group Buy Filled (' || v_pool.pool_code || '): Complete Transfer',
      'All ' || v_pool.target_units || ' slots for ' || v_product.title || ' are filled. Your individual order ' || v_order_number || ' is reserved for 60 minutes. Open your order to view corporate bank transfer details.',
      '/app/orders/' || v_order_id::TEXT
    );

    IF v_member.user_id = v_uid THEN
      v_my_order_id := v_order_id;
    END IF;

    v_alerts := v_alerts || jsonb_build_array(
      jsonb_build_object(
        'user_id', v_member.user_id,
        'order_id', v_order_id,
        'order_number', v_order_number
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'status', 'completed',
    'pool_id', v_pool.id,
    'pool_code', v_pool.pool_code,
    'filled_units', v_new_filled,
    'target_units', v_pool.target_units,
    'my_order_id', v_my_order_id,
    'member_alerts', v_alerts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_group_buy_pool(TEXT, INT, TEXT, TEXT, BIGINT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group_buy_pool(TEXT, INT, TEXT, TEXT, BIGINT, UUID) TO authenticated;

-- 6. ATOMIC RPC: LEAVE AN OPEN GROUP BUY POOL BEFORE IT FILLS
CREATE OR REPLACE FUNCTION public.leave_group_buy_pool(p_pool_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_pool public.group_buy_pools%ROWTYPE;
  v_member public.group_buy_members%ROWTYPE;
  v_remaining INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT * INTO v_pool FROM public.group_buy_pools WHERE id = p_pool_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POOL_NOT_FOUND';
  END IF;

  IF v_pool.status <> 'open' THEN
    RAISE EXCEPTION 'POOL_NOT_OPEN: Completed or closed pools cannot be left.';
  END IF;

  SELECT * INTO v_member
  FROM public.group_buy_members
  WHERE pool_id = v_pool.id AND user_id = v_uid AND status = 'committed'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_A_MEMBER';
  END IF;

  UPDATE public.group_buy_members
  SET status = 'left', updated_at = now()
  WHERE id = v_member.id;

  v_remaining := GREATEST(0, v_pool.filled_units - v_member.qty);

  UPDATE public.group_buy_pools
  SET filled_units = v_remaining,
      status = CASE WHEN v_remaining = 0 THEN 'cancelled' ELSE 'open' END,
      updated_at = now()
  WHERE id = v_pool.id;

  RETURN jsonb_build_object(
    'status', CASE WHEN v_remaining = 0 THEN 'cancelled' ELSE 'left' END,
    'filled_units', v_remaining
  );
END;
$$;

REVOKE ALL ON FUNCTION public.leave_group_buy_pool(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_group_buy_pool(UUID) TO authenticated;

-- 7. EXTEND SCHEDULED CRON CLEANUP TO AUTO-EXPIRE UNFILLED 48-HR GROUP BUY POOLS
CREATE OR REPLACE FUNCTION public.release_expired_stock_holds()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_suspended_count INT := 0;
  v_expired_pools INT := 0;
BEGIN
  WITH expired AS (
    UPDATE public.orders
    SET status = 'expired', updated_at = now()
    WHERE status = 'awaiting_payment'
      AND hold_expires_at IS NOT NULL
      AND hold_expires_at <= now()
    RETURNING buyer_user_id
  ),
  repeat_offenders AS (
    SELECT o.buyer_user_id
    FROM public.orders o
    WHERE o.buyer_user_id IN (SELECT buyer_user_id FROM expired)
      AND o.status = 'expired'
      AND o.updated_at >= now() - INTERVAL '7 days'
    GROUP BY o.buyer_user_id
    HAVING COUNT(*) >= 3
  )
  UPDATE public.profiles p
  SET hold_priority_suspended_until = now() + INTERVAL '7 days', updated_at = now()
  WHERE p.id IN (SELECT buyer_user_id FROM repeat_offenders);

  GET DIAGNOSTICS v_suspended_count = ROW_COUNT;

  -- Expire unfilled Group Buy pools past their 48-hour window (zero refunds needed)
  WITH expired_pools AS (
    UPDATE public.group_buy_pools
    SET status = 'expired', updated_at = now()
    WHERE status = 'open'
      AND expires_at <= now()
    RETURNING id, pool_code
  ),
  expired_members AS (
    UPDATE public.group_buy_members m
    SET status = 'expired', updated_at = now()
    FROM expired_pools ep
    WHERE m.pool_id = ep.id
      AND m.status = 'committed'
    RETURNING m.user_id, ep.pool_code
  ),
  pool_notices AS (
    INSERT INTO public.notifications (user_id, category, title, body, link_path)
    SELECT
      em.user_id,
      'order',
      'Group Buy Pool Expired (' || em.pool_code || ')',
      'This Group Buy pool did not reach 3 units within 48 hours and has closed. No payment was taken. You can start or join another pool anytime.',
      '/group-buy'
    FROM expired_members em
    RETURNING id
  )
  SELECT COUNT(*)::INT INTO v_expired_pools FROM expired_pools;

  RETURN jsonb_build_object(
    'processed_at', now(),
    'suspended_profiles_updated', v_suspended_count,
    'expired_group_buy_pools', v_expired_pools
  );
END;
$$;
