-- ============================================================================
-- Milestone 6.1-R1 — Security Hardening & Direct-DB Invariant Enforcement
-- Addresses Workstream B audit findings:
--   B1: Revoke PUBLIC/anon EXECUTE on SECURITY DEFINER community helpers and
--       reject _user_id spoofing in check_and_record_community_write().
--   B2: Enforce XSS/dangerous URI checks, minor_safe_mode external link
--       restrictions, canonical content_hash, and atomic rate/duplicate limits
--       in a BEFORE INSERT trigger across ALL write paths (including direct
--       PostgREST inserts).
--   B3: Enforce cohort access in community_post_accepts() and valid tenant
--       course ownership in community_spaces staff policy.
-- ============================================================================

-- B1: Prevent _user_id spoofing in check_and_record_community_write
CREATE OR REPLACE FUNCTION public.check_and_record_community_write(
  _tenant_id uuid,
  _user_id uuid,
  _kind text,
  _content_hash text,
  _target_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_active boolean;
  v_muted boolean;
  v_recent_count integer;
  v_duplicate_exists boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden_user_spoof';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':' || _user_id::text || ':' || _kind));

  SELECT EXISTS (
    SELECT 1 FROM public.tenant_users
    WHERE tenant_id = _tenant_id AND user_id = _user_id AND status = 'active'
  ) INTO v_active;

  IF NOT v_active THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'suspended');
  END IF;

  SELECT community_is_muted(_tenant_id, _user_id) INTO v_muted;
  IF v_muted THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'muted');
  END IF;

  IF _kind = 'post' THEN
    SELECT count(*) INTO v_recent_count
    FROM public.community_posts
    WHERE tenant_id = _tenant_id
      AND author_id = _user_id
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_count >= 10 THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit');
    END IF;

    IF _content_hash IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.community_posts
        WHERE tenant_id = _tenant_id
          AND author_id = _user_id
          AND content_hash = _content_hash
          AND created_at >= now() - interval '5 minutes'
      ) INTO v_duplicate_exists;

      IF v_duplicate_exists THEN
        RETURN jsonb_build_object('allowed', false, 'reason', 'duplicate');
      END IF;
    END IF;
  ELSIF _kind = 'comment' THEN
    SELECT count(*) INTO v_recent_count
    FROM public.community_comments
    WHERE tenant_id = _tenant_id
      AND author_id = _user_id
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_count >= 30 THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit');
    END IF;

    IF _content_hash IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.community_comments
        WHERE tenant_id = _tenant_id
          AND author_id = _user_id
          AND (_target_id IS NULL OR post_id = _target_id)
          AND content_hash = _content_hash
          AND created_at >= now() - interval '5 minutes'
      ) INTO v_duplicate_exists;

      IF v_duplicate_exists THEN
        RETURN jsonb_build_object('allowed', false, 'reason', 'duplicate');
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('allowed', true);
END;
$function$;

-- B1: Tighten function EXECUTE privileges (no PUBLIC or anon)
REVOKE ALL ON FUNCTION public.check_and_record_community_write(uuid, uuid, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.community_can_write(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.community_cohort_accessible(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.community_post_target_v2_ok(uuid, integer, integer, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.community_space_accessible(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.check_and_record_community_write(uuid, uuid, text, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_can_write(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_cohort_accessible(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_post_target_v2_ok(uuid, integer, integer, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_space_accessible(uuid) TO authenticated, service_role;

-- B3: Close cohort access gap in community_post_accepts (comments/reactions/votes/flags)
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
      AND (
        p.cohort_id IS NULL
        OR community_cohort_accessible(_tenant_id, p.cohort_id)
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.community_post_accepts(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.community_post_accepts(uuid, uuid, boolean) TO authenticated, service_role;

-- B3: Ensure teachers can only manage course spaces belonging to their tenant's courses
DROP POLICY IF EXISTS "Staff can manage community spaces" ON public.community_spaces;
CREATE POLICY "Staff can manage community spaces"
  ON public.community_spaces
  FOR ALL
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR (
        space_type = 'course'
        AND course_id IS NOT NULL
        AND (SELECT get_tenant_role()) = 'teacher'
        AND EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.course_id = community_spaces.course_id
            AND c.tenant_id = community_spaces.tenant_id
        )
      )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR (
        space_type = 'course'
        AND course_id IS NOT NULL
        AND (SELECT get_tenant_role()) = 'teacher'
        AND EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.course_id = community_spaces.course_id
            AND c.tenant_id = community_spaces.tenant_id
        )
      )
    )
  );

-- B2: Database-boundary enforcement of XSS, minor_safe_mode links, canonical content_hash,
--     and atomic rate/duplicate limits across ALL write paths (including direct PostgREST)
CREATE OR REPLACE FUNCTION public.enforce_community_write_invariants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_clean text;
  v_minor_safe boolean := false;
  v_space_id uuid;
  v_kind text;
  v_target_id uuid := NULL;
  v_should_limit boolean := false;
  v_limit jsonb;
BEGIN
  v_clean := btrim(regexp_replace(COALESCE(NEW.content, ''), E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', '', 'g'));

  IF v_clean ~* '(<\s*script\y|javascript:|vbscript:|data:text/html)' THEN
    RAISE EXCEPTION 'unsafe_community_content';
  END IF;

  NEW.content_hash := encode(
    sha256(convert_to(regexp_replace(lower(v_clean), '\s+', ' ', 'g'), 'UTF8')),
    'hex'
  );

  IF TG_TABLE_NAME = 'community_posts' THEN
    v_kind := 'post';
    v_space_id := NEW.space_id;

    IF v_space_id IS NULL THEN
      SELECT s.id, s.minor_safe_mode
      INTO v_space_id, v_minor_safe
      FROM public.community_spaces s
      WHERE s.tenant_id = NEW.tenant_id
        AND s.status = 'active'
        AND (
          (NEW.course_id IS NOT NULL AND s.space_type = 'course' AND s.course_id = NEW.course_id)
          OR (NEW.cohort_id IS NOT NULL AND s.space_type = 'cohort' AND s.cohort_id = NEW.cohort_id)
          OR (NEW.course_id IS NULL AND NEW.cohort_id IS NULL AND s.space_type = 'institution')
        )
      LIMIT 1;
    ELSE
      SELECT COALESCE(s.minor_safe_mode, false)
      INTO v_minor_safe
      FROM public.community_spaces s
      WHERE s.id = v_space_id;
    END IF;
  ELSE
    v_kind := 'comment';
    v_target_id := NEW.post_id;
    SELECT COALESCE(s.minor_safe_mode, false)
    INTO v_minor_safe
    FROM public.community_posts p
    LEFT JOIN public.community_spaces s ON s.id = p.space_id
    WHERE p.id = NEW.post_id;
  END IF;

  IF v_minor_safe AND v_clean ~* 'https?://' THEN
    RAISE EXCEPTION 'minor_safe_external_links_disabled';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF TG_TABLE_NAME = 'community_comments' THEN
      v_should_limit := true;
    ELSIF NEW.post_type <> 'milestone' THEN
      v_should_limit := true;
    END IF;
  END IF;

  IF v_should_limit THEN
    v_limit := public.check_and_record_community_write(
      NEW.tenant_id,
      NEW.author_id,
      v_kind,
      NEW.content_hash,
      v_target_id
    );

    IF COALESCE((v_limit->>'allowed')::boolean, false) IS NOT TRUE THEN
      IF (v_limit->>'reason') = 'duplicate' THEN
        RAISE EXCEPTION 'community_duplicate_submission';
      ELSIF (v_limit->>'reason') IN ('suspended', 'muted') THEN
        RAISE EXCEPTION 'community_write_forbidden';
      ELSE
        RAISE EXCEPTION 'community_rate_limit_exceeded';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_community_write_invariants() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_m61_r1_enforce_post_invariants ON public.community_posts;
CREATE TRIGGER trg_m61_r1_enforce_post_invariants
  BEFORE INSERT OR UPDATE OF content ON public.community_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_community_write_invariants();

DROP TRIGGER IF EXISTS trg_m61_r1_enforce_comment_invariants ON public.community_comments;
CREATE TRIGGER trg_m61_r1_enforce_comment_invariants
  BEFORE INSERT OR UPDATE OF content ON public.community_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_community_write_invariants();
