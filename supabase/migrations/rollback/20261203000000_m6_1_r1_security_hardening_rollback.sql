-- Rollback for Milestone 6.1-R1 Security Hardening
DROP TRIGGER IF EXISTS trg_m61_r1_enforce_comment_invariants ON public.community_comments;
DROP TRIGGER IF EXISTS trg_m61_r1_enforce_post_invariants ON public.community_posts;
DROP FUNCTION IF EXISTS public.enforce_community_write_invariants();

CREATE OR REPLACE FUNCTION public.community_post_accepts(_post_id uuid, _tenant_id uuid, _for_reply boolean)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.community_posts p
    WHERE p.id = _post_id
      AND p.tenant_id = _tenant_id
      AND NOT p.is_hidden
      AND (NOT _for_reply OR NOT p.is_locked)
      AND (
        p.course_id IS NULL
        OR get_tenant_role() IN ('teacher', 'admin')
        OR has_course_access(auth.uid(), p.course_id)
      )
  );
$function$;
