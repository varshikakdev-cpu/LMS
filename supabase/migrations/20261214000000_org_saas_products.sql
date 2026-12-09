-- Allow Organization (School) Admins to register and promote their own SaaS products
-- alongside Platform-level SaaS products (`tenant_id IS NULL`).

ALTER TABLE public.platform_saas_products
  ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE public.platform_saas_products
  DROP CONSTRAINT IF EXISTS platform_saas_products_slug_key;

DROP INDEX IF EXISTS idx_platform_saas_products_tenant_slug;
CREATE UNIQUE INDEX idx_platform_saas_products_tenant_slug
  ON public.platform_saas_products (tenant_id, slug) NULLS NOT DISTINCT;

CREATE INDEX IF NOT EXISTS idx_platform_saas_products_tenant
  ON public.platform_saas_products (tenant_id)
  WHERE tenant_id IS NOT NULL;

DROP POLICY IF EXISTS "School admins manage own saas products" ON public.platform_saas_products;
CREATE POLICY "School admins manage own saas products"
  ON public.platform_saas_products FOR ALL TO authenticated
  USING (
    tenant_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = platform_saas_products.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  )
  WITH CHECK (
    tenant_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = platform_saas_products.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );
