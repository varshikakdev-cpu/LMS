-- ============================================================================
-- Rollback for Milestone 6.1 — Community Foundation & Entitlement RLS
-- Restores prior policy definitions and drops M6.1-only structures safely.
-- ============================================================================

DROP POLICY IF EXISTS "Cohort members can view visible cohort posts" ON public.community_posts;
DROP POLICY IF EXISTS "Entitled users can view visible course posts" ON public.community_posts;
DROP POLICY IF EXISTS "Users can view visible school-level posts" ON public.community_posts;
DROP POLICY IF EXISTS "Members can create posts" ON public.community_posts;

CREATE POLICY "Enrolled users can view visible course posts"
  ON public.community_posts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND course_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.course_id = community_posts.course_id
          AND e.user_id = (SELECT auth.uid())
          AND e.status = 'active'::enrollement_status
          AND e.tenant_id = (SELECT get_tenant_id())
      )
      OR (SELECT get_tenant_role()) = ANY (ARRAY['teacher'::text, 'admin'::text])
    )
  );

CREATE POLICY "Users can view visible school-level posts"
  ON public.community_posts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND course_id IS NULL
  );

CREATE POLICY "Members can create posts"
  ON public.community_posts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND community_can_write(tenant_id)
    AND (NOT is_pinned)
    AND (NOT is_locked)
    AND (NOT is_hidden)
    AND (comment_count = 0)
    AND (reaction_count = 0)
    AND (
      get_tenant_role() = ANY (ARRAY['teacher'::text, 'admin'::text])
      OR (
        post_type = ANY (ARRAY['standard'::text, 'poll'::text])
        AND (NOT is_graded)
        AND milestone_type IS NULL
        AND milestone_data IS NULL
        AND (post_type <> 'poll'::text OR community_setting_on(tenant_id, 'community_student_polls'::text))
      )
    )
    AND community_post_target_ok(tenant_id, course_id, lesson_id)
  );

DROP POLICY IF EXISTS "Staff can manage community spaces" ON public.community_spaces;
DROP POLICY IF EXISTS "Members can view accessible community spaces" ON public.community_spaces;

DROP FUNCTION IF EXISTS public.check_and_record_community_write(uuid, uuid, text, text, uuid);
DROP FUNCTION IF EXISTS public.community_post_target_v2_ok(uuid, integer, integer, uuid, uuid);
DROP FUNCTION IF EXISTS public.community_space_accessible(uuid);
DROP FUNCTION IF EXISTS public.community_cohort_accessible(uuid, uuid);

ALTER TABLE public.community_comments DROP COLUMN IF EXISTS content_hash;
ALTER TABLE public.community_posts
  DROP CONSTRAINT IF EXISTS community_posts_single_scope_check,
  DROP COLUMN IF EXISTS content_hash,
  DROP COLUMN IF EXISTS cohort_id,
  DROP COLUMN IF EXISTS space_id;

DROP TABLE IF EXISTS public.community_spaces;
