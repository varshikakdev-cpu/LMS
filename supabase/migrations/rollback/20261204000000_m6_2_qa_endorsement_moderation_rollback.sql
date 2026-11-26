-- Rollback for Milestone 6.2 — Q&A, Instructor Endorsements & Moderation
DROP POLICY IF EXISTS "Moderators can record moderation actions" ON public.community_moderation_actions;
DROP POLICY IF EXISTS "Moderators can view moderation actions" ON public.community_moderation_actions;
DROP POLICY IF EXISTS "Authorized instructors and admins can endorse" ON public.community_answer_endorsements;
DROP POLICY IF EXISTS "Members can view endorsements on visible posts" ON public.community_answer_endorsements;

DROP FUNCTION IF EXISTS public.community_can_moderate(uuid);
DROP FUNCTION IF EXISTS public.community_can_endorse(uuid, uuid);

DROP INDEX IF EXISTS public.idx_notifications_idempotency;
ALTER TABLE public.notifications DROP COLUMN IF EXISTS idempotency_key;

DROP INDEX IF EXISTS public.idx_community_posts_fts;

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
    AND char_length(btrim(reason)) >= 1
    AND char_length(btrim(reason)) <= 1000
    AND (post_id IS NULL OR EXISTS (SELECT 1 FROM public.community_posts p WHERE p.id = community_flags.post_id AND p.tenant_id = community_flags.tenant_id))
    AND (comment_id IS NULL OR EXISTS (SELECT 1 FROM public.community_comments c WHERE c.id = community_flags.comment_id AND c.tenant_id = community_flags.tenant_id))
  );

DROP TABLE IF EXISTS public.community_moderation_actions;
ALTER TABLE public.community_flags
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS resolution_action,
  DROP COLUMN IF EXISTS moderator_note,
  DROP COLUMN IF EXISTS reason_category;

DROP TABLE IF EXISTS public.community_answer_endorsements;
