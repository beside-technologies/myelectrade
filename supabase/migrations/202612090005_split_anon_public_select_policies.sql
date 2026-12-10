-- =============================================================================
-- MyElectrade Migration 0005: Split Anonymous vs Authenticated Public Catalog RLS Policies
-- Keeps private.* SECURITY DEFINER helpers 100% REVOKED from anon while allowing
-- anonymous storefront browsing of published products, variants, media, tiers & rates.
-- =============================================================================

-- 1. public.products
DROP POLICY IF EXISTS products_select_public ON public.products;
CREATE POLICY products_select_anon ON public.products
  FOR SELECT TO anon
  USING (is_published = true);

CREATE POLICY products_select_authenticated ON public.products
  FOR SELECT TO authenticated
  USING (is_published = true OR (SELECT private.has_permission('catalog:product:read')));

-- 2. public.product_variants
DROP POLICY IF EXISTS variants_select_public ON public.product_variants;
CREATE POLICY variants_select_anon ON public.product_variants
  FOR SELECT TO anon
  USING (
    is_active = true
    AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
  );

CREATE POLICY variants_select_authenticated ON public.product_variants
  FOR SELECT TO authenticated
  USING (
    (is_active = true AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true))
    OR (SELECT private.has_permission('catalog:product:read'))
  );

-- 3. public.product_media
DROP POLICY IF EXISTS media_select_public ON public.product_media;
CREATE POLICY media_select_anon ON public.product_media
  FOR SELECT TO anon
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
  );

CREATE POLICY media_select_authenticated ON public.product_media
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
    OR (SELECT private.has_permission('catalog:product:read'))
  );

-- 4. public.pricing_tiers
DROP POLICY IF EXISTS pricing_tiers_select_public ON public.pricing_tiers;
CREATE POLICY pricing_tiers_select_anon ON public.pricing_tiers
  FOR SELECT TO anon
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
  );

CREATE POLICY pricing_tiers_select_authenticated ON public.pricing_tiers
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id AND p.is_published = true)
    OR (SELECT private.has_permission('catalog:product:read'))
  );

-- 5. public.shipping_rates
DROP POLICY IF EXISTS shipping_rates_select_public ON public.shipping_rates;
CREATE POLICY shipping_rates_select_anon ON public.shipping_rates
  FOR SELECT TO anon
  USING (is_active = true);

CREATE POLICY shipping_rates_select_authenticated ON public.shipping_rates
  FOR SELECT TO authenticated
  USING (is_active = true OR (SELECT private.is_active_staff()));
