-- Milestone 2, Slice 2.4: Secure Video Playback & Content Protection
--
-- Schema for authoritative media registry: Tenant -> Course -> Module -> Lesson -> Video Asset.
-- Enforces tenant boundaries, author ownership, processing status tracking, and RLS policies.

-- ---------------------------------------------------------------------------
-- 1. TABLE: lesson_video_assets
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.lesson_video_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  lesson_id bigint NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  module_id uuid REFERENCES public.course_modules(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'cloudflare_stream' CHECK (provider IN ('cloudflare_stream', 'external_mock')),
  provider_video_id text NOT NULL,
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
  duration_seconds numeric DEFAULT NULL,
  size_bytes bigint DEFAULT NULL,
  thumbnail_url text DEFAULT NULL,
  require_signed_urls boolean NOT NULL DEFAULT true,
  upload_url text DEFAULT NULL,
  error_message text DEFAULT NULL,
  playback_metadata jsonb DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_lesson_video_asset UNIQUE (lesson_id, provider_video_id)
);

-- Indices for rapid tenant-isolated queries
CREATE INDEX IF NOT EXISTS idx_lesson_video_assets_tenant_id ON public.lesson_video_assets(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lesson_video_assets_course_id ON public.lesson_video_assets(course_id);
CREATE INDEX IF NOT EXISTS idx_lesson_video_assets_lesson_id ON public.lesson_video_assets(lesson_id);
CREATE INDEX IF NOT EXISTS idx_lesson_video_assets_provider_video_id ON public.lesson_video_assets(provider_video_id);

-- Optional reference column on lessons table
ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS video_asset_id uuid REFERENCES public.lesson_video_assets(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_lessons_video_asset_id ON public.lessons(video_asset_id);

-- ---------------------------------------------------------------------------
-- 2. CONSISTENCY CONSTRAINTS & TRIGGERS
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_video_asset_lesson_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_lesson_course_id bigint;
  v_lesson_tenant_id uuid;
  v_lesson_module_id uuid;
BEGIN
  SELECT course_id, tenant_id, module_id INTO v_lesson_course_id, v_lesson_tenant_id, v_lesson_module_id
  FROM public.lessons
  WHERE id = NEW.lesson_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced lesson % does not exist', NEW.lesson_id;
  END IF;

  IF v_lesson_course_id <> NEW.course_id THEN
    RAISE EXCEPTION 'Integrity violation: Video asset course_id (%) does not match lesson course_id (%)', NEW.course_id, v_lesson_course_id;
  END IF;

  IF v_lesson_tenant_id <> NEW.tenant_id THEN
    RAISE EXCEPTION 'Tenant boundary violation: Video asset tenant_id (%) does not match lesson tenant_id (%)', NEW.tenant_id, v_lesson_tenant_id;
  END IF;

  -- Sync module_id if null on asset
  IF NEW.module_id IS NULL AND v_lesson_module_id IS NOT NULL THEN
    NEW.module_id = v_lesson_module_id;
  END IF;

  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_video_asset_lesson_consistency ON public.lesson_video_assets;
CREATE TRIGGER trg_video_asset_lesson_consistency
  BEFORE INSERT OR UPDATE OF lesson_id, course_id, tenant_id, module_id ON public.lesson_video_assets
  FOR EACH ROW
  EXECUTE FUNCTION public.check_video_asset_lesson_consistency();

-- ---------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY ON lesson_video_assets
-- ---------------------------------------------------------------------------

ALTER TABLE public.lesson_video_assets ENABLE ROW LEVEL SECURITY;

-- SELECT Policy
DROP POLICY IF EXISTS "Users can view lesson video assets" ON public.lesson_video_assets;
CREATE POLICY "Users can view lesson video assets"
  ON public.lesson_video_assets FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      -- Tenant admin or Super Admin
      ((SELECT public.get_tenant_role()) = 'admin' OR (SELECT public.is_super_admin()))
      -- Course Author
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = lesson_video_assets.course_id
          AND c.author_id = (SELECT auth.uid())
          AND c.tenant_id = lesson_video_assets.tenant_id
      )
      -- Enrolled student or preview
      OR (
        status = 'ready'
        AND EXISTS (
          SELECT 1 FROM public.lessons l
          JOIN public.courses c ON c.course_id = l.course_id AND c.tenant_id = l.tenant_id
          WHERE l.id = lesson_video_assets.lesson_id
            AND l.tenant_id = lesson_video_assets.tenant_id
            AND c.status = 'published'
            AND (
              l.is_preview = true
              OR (
                l.status = 'published'
                AND EXISTS (
                  SELECT 1 FROM public.enrollments e
                  WHERE e.course_id = l.course_id
                    AND e.user_id = (SELECT auth.uid())
                    AND e.tenant_id = lesson_video_assets.tenant_id
                    AND e.status = 'active'
                )
              )
            )
        )
      )
    )
  );

-- INSERT Policy
DROP POLICY IF EXISTS "Authors and admins can insert video assets" ON public.lesson_video_assets;
CREATE POLICY "Authors and admins can insert video assets"
  ON public.lesson_video_assets FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lesson_video_assets.course_id
        AND c.tenant_id = lesson_video_assets.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- UPDATE Policy
DROP POLICY IF EXISTS "Authors and admins can update video assets" ON public.lesson_video_assets;
CREATE POLICY "Authors and admins can update video assets"
  ON public.lesson_video_assets FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lesson_video_assets.course_id
        AND c.tenant_id = lesson_video_assets.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lesson_video_assets.course_id
        AND c.tenant_id = lesson_video_assets.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- DELETE Policy
DROP POLICY IF EXISTS "Authors and admins can delete video assets" ON public.lesson_video_assets;
CREATE POLICY "Authors and admins can delete video assets"
  ON public.lesson_video_assets FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lesson_video_assets.course_id
        AND c.tenant_id = lesson_video_assets.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );
