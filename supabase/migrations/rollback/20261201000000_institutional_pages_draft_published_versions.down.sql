-- ==============================================================================
-- Rollback Migration: 20261201000000_institutional_pages_draft_published_versions.down.sql
-- Description: Rollback of Milestone 5 Slice 5.6 landing page draft/published separation & versioning
-- ==============================================================================

-- 1. Drop trigger and function
DROP TRIGGER IF EXISTS trg_immutable_page_versions ON public.institutional_page_versions;
DROP FUNCTION IF EXISTS public.prevent_page_version_mutation();

-- 2. Drop public view policy
DROP POLICY IF EXISTS "Public can view published landing pages" ON public.landing_pages;

-- 2. Restore legacy member view policy on landing_pages
DROP POLICY IF EXISTS "Tenant members can view published landing pages" ON public.landing_pages;
CREATE POLICY "Tenant members can view landing pages" ON public.landing_pages
  FOR SELECT
  USING (
    tenant_id = (( SELECT ((current_setting('request.jwt.claims'::text, true))::jsonb ->> 'tenant_id'::text)))::uuid
  );

-- 3. Drop institutional_page_versions table
DROP TABLE IF EXISTS public.institutional_page_versions CASCADE;

-- 4. Drop check constraint and added columns on landing_pages
ALTER TABLE public.landing_pages
  DROP CONSTRAINT IF EXISTS landing_pages_page_type_check,
  DROP COLUMN IF EXISTS page_type,
  DROP COLUMN IF EXISTS published_data,
  DROP COLUMN IF EXISTS draft_version,
  DROP COLUMN IF EXISTS published_version,
  DROP COLUMN IF EXISTS published_at,
  DROP COLUMN IF EXISTS published_by,
  DROP COLUMN IF EXISTS schema_version;
