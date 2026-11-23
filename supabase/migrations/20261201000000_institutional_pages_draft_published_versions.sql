-- ==============================================================================
-- Migration: 20261201000000_institutional_pages_draft_published_versions.sql
-- Description: Milestone 5 Slice 5.6 - White-Label Institutional Websites & Puck Visual Page Builder
-- Separation of draft and published content, version history snapshots, and RLS hardening.
-- ==============================================================================

-- 1. Alter landing_pages to support draft/published separation & versioning
ALTER TABLE public.landing_pages
  ADD COLUMN IF NOT EXISTS page_type VARCHAR(50) NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS published_data JSONB DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS draft_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS published_version INTEGER DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;

-- Add check constraint on page_type if not exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'landing_pages_page_type_check'
  ) THEN
    ALTER TABLE public.landing_pages
      ADD CONSTRAINT landing_pages_page_type_check
      CHECK (page_type IN ('homepage', 'about', 'courses', 'contact', 'faq', 'custom'));
  END IF;
END $$;

-- 2. Backfill existing published pages so published_data is populated
UPDATE public.landing_pages
SET published_data = puck_data,
    published_version = 1,
    published_at = COALESCE(updated_at, now()),
    page_type = CASE WHEN slug = 'home' THEN 'homepage' ELSE 'custom' END
WHERE is_published = true AND published_data IS NULL;

-- Set draft_version to 2 for currently published pages so next edit increments draft
UPDATE public.landing_pages
SET draft_version = 2
WHERE is_published = true;

-- 3. Create institutional_page_versions table for historical versioning and rollback
CREATE TABLE IF NOT EXISTS public.institutional_page_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES public.landing_pages(page_id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  puck_data JSONB NOT NULL,
  change_summary TEXT,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT unique_page_version UNIQUE (page_id, version)
);

CREATE INDEX IF NOT EXISTS idx_page_versions_page_id ON public.institutional_page_versions(page_id);
CREATE INDEX IF NOT EXISTS idx_page_versions_tenant_id ON public.institutional_page_versions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_page_versions_created_at ON public.institutional_page_versions(created_at DESC);

-- Backfill initial version records for already published pages
INSERT INTO public.institutional_page_versions (page_id, tenant_id, version, puck_data, change_summary, created_at)
SELECT page_id, tenant_id, 1, puck_data, 'Initial publication snapshot', COALESCE(published_at, now())
FROM public.landing_pages
WHERE is_published = true AND published_data IS NOT NULL
ON CONFLICT (page_id, version) DO NOTHING;

-- 4. Enable RLS on institutional_page_versions
ALTER TABLE public.institutional_page_versions ENABLE ROW LEVEL SECURITY;

-- 5. Define RLS Policies for institutional_page_versions
DROP POLICY IF EXISTS "Tenant admins can manage page versions" ON public.institutional_page_versions;
CREATE POLICY "Tenant admins can manage page versions" ON public.institutional_page_versions
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = institutional_page_versions.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = institutional_page_versions.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- 6. Tighten landing_pages RLS so non-admin tenant members only see published pages
DROP POLICY IF EXISTS "Tenant members can view landing pages" ON public.landing_pages;
CREATE POLICY "Tenant members can view published landing pages" ON public.landing_pages
  FOR SELECT
  USING (
    tenant_id = (( SELECT ((current_setting('request.jwt.claims'::text, true))::jsonb ->> 'tenant_id'::text)))::uuid
    AND is_published = true
  );

-- 7. Add public SELECT policy for anonymous/public visitors on published landing pages
DROP POLICY IF EXISTS "Public can view published landing pages" ON public.landing_pages;
CREATE POLICY "Public can view published landing pages" ON public.landing_pages
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

-- 8. Enforce immutability of historical page versions
CREATE OR REPLACE FUNCTION public.prevent_page_version_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Institutional page versions are immutable and cannot be updated.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_page_versions ON public.institutional_page_versions;
CREATE TRIGGER trg_immutable_page_versions
  BEFORE UPDATE ON public.institutional_page_versions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_page_version_mutation();
