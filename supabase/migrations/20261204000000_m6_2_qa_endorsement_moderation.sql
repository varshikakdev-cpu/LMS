-- ============================================================================
-- Milestone 6.2 — Community Q&A, Instructor Endorsements & Moderation
-- Non-destructive forward migration preserving all existing community data.
-- ============================================================================

-- 1. Instructor Answer Endorsements (restrictive single-active-per-question policy)
CREATE TABLE IF NOT EXISTS public.community_answer_endorsements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  comment_id uuid NOT NULL REFERENCES public.community_comments(id) ON DELETE CASCADE,
  endorsed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endorsed_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_answer_endorsements_one_active_per_post
  ON public.community_answer_endorsements (post_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_community_answer_endorsements_tenant_post
  ON public.community_answer_endorsements (tenant_id, post_id, revoked_at);

-- 2. Moderation Actions Audit Table & community_flags extensions
ALTER TABLE public.community_flags
  ADD COLUMN IF NOT EXISTS reason_category text NOT NULL DEFAULT 'other'
    CHECK (reason_category IN ('spam', 'harassment', 'inappropriate', 'child_safety', 'misinformation', 'other')),
  ADD COLUMN IF NOT EXISTS moderator_note text,
  ADD COLUMN IF NOT EXISTS resolution_action text
    CHECK (resolution_action IS NULL OR resolution_action IN ('dismissed', 'hidden', 'restored', 'reviewed')),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.community_moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  flag_id uuid REFERENCES public.community_flags(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('post', 'comment')),
  target_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('dismissed', 'hidden', 'restored', 'reviewed')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 1 AND char_length(btrim(reason)) <= 1000),
  moderator_note text,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_moderation_actions_tenant_created
  ON public.community_moderation_actions (tenant_id, created_at DESC);

-- 3. Full-Text Search Index for Q&A & Discussions
CREATE INDEX IF NOT EXISTS idx_community_posts_fts
  ON public.community_posts
  USING gin (to_tsvector('english', COALESCE(title, '') || ' ' || COALESCE(content, '')));

-- 4. Notification Idempotency Key (prevents duplicate notifications on retries)
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_idempotency
  ON public.notifications (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Authorization Helpers (SECURITY DEFINER, search_path='public', no PUBLIC/anon EXECUTE)
CREATE OR REPLACE FUNCTION public.community_can_endorse(_tenant_id uuid, _post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    _tenant_id = get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = _tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
    )
    AND NOT community_is_muted(_tenant_id, auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.community_posts p
      WHERE p.id = _post_id
        AND p.tenant_id = _tenant_id
        AND p.post_type = 'question'
        AND p.is_hidden = false
        AND (
          is_super_admin()
          OR get_tenant_role() = 'admin'
          OR (
            get_tenant_role() = 'teacher'
            AND (
              (p.course_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.courses c
                WHERE c.course_id = p.course_id
                  AND c.tenant_id = _tenant_id
                  AND c.author_id = auth.uid()
              ))
              OR (p.cohort_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.tenant_cohort_instructors tci
                WHERE tci.cohort_id = p.cohort_id
                  AND tci.tenant_id = _tenant_id
                  AND tci.instructor_id = auth.uid()
              ))
            )
          )
        )
    );
$function$;

CREATE OR REPLACE FUNCTION public.community_can_moderate(_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    _tenant_id = get_tenant_id()
    AND (
      is_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = _tenant_id
          AND tu.user_id = auth.uid()
          AND tu.role = 'admin'
          AND tu.status = 'active'
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.community_can_endorse(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_can_endorse(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.community_can_moderate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_can_moderate(uuid) TO authenticated, service_role;

-- 6. Enable RLS on M6.2 tables & harden community_flags INSERT RLS
ALTER TABLE public.community_answer_endorsements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_moderation_actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view endorsements on visible posts" ON public.community_answer_endorsements;
CREATE POLICY "Members can view endorsements on visible posts"
  ON public.community_answer_endorsements
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.community_posts p
      WHERE p.id = community_answer_endorsements.post_id
        AND p.tenant_id = (SELECT get_tenant_id())
        AND p.is_hidden = false
        AND (
          (p.course_id IS NULL AND p.cohort_id IS NULL)
          OR (p.course_id IS NOT NULL AND (get_tenant_role() IN ('teacher', 'admin') OR has_course_access(auth.uid(), p.course_id)))
          OR (p.cohort_id IS NOT NULL AND community_cohort_accessible(p.tenant_id, p.cohort_id))
        )
    )
  );

DROP POLICY IF EXISTS "Authorized instructors and admins can endorse" ON public.community_answer_endorsements;
CREATE POLICY "Authorized instructors and admins can endorse"
  ON public.community_answer_endorsements
  FOR ALL
  TO authenticated
  USING (community_can_endorse(tenant_id, post_id))
  WITH CHECK (community_can_endorse(tenant_id, post_id));

DROP POLICY IF EXISTS "Moderators can view moderation actions" ON public.community_moderation_actions;
CREATE POLICY "Moderators can view moderation actions"
  ON public.community_moderation_actions
  FOR SELECT
  TO authenticated
  USING (community_can_moderate(tenant_id));

DROP POLICY IF EXISTS "Moderators can record moderation actions" ON public.community_moderation_actions;
CREATE POLICY "Moderators can record moderation actions"
  ON public.community_moderation_actions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    actor_id = (SELECT auth.uid())
    AND community_can_moderate(tenant_id)
  );

DROP POLICY IF EXISTS "Members can report content they can see" ON public.community_flags;
CREATE POLICY "Members can report content they can see"
  ON public.community_flags
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = (SELECT auth.uid())
    AND tenant_id = get_tenant_id()
    AND status = 'pending'::text
    AND reviewed_by IS NULL
    AND moderator_note IS NULL
    AND resolution_action IS NULL
    AND char_length(btrim(reason)) >= 1
    AND char_length(btrim(reason)) <= 1000
    AND (
      post_id IS NULL
      OR community_post_accepts(post_id, tenant_id, false)
    )
    AND (
      comment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.community_comments c
        WHERE c.id = community_flags.comment_id
          AND c.tenant_id = community_flags.tenant_id
          AND c.is_hidden = false
          AND community_post_accepts(c.post_id, c.tenant_id, false)
      )
    )
  );
