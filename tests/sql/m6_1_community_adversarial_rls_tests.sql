-- ============================================================================
-- Milestone 6.1 — Adversarial PostgreSQL RLS & Community Security Test Suite
-- Runs inside a rolled-back transaction (no persistent DB mutations).
-- Execute with: psql -v ON_ERROR_STOP=1 -f tests/sql/m6_1_community_adversarial_rls_tests.sql
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _m6_1_test_ids (
  tenant_a uuid,
  tenant_b uuid,
  student_a uuid,
  student_b uuid,
  student_suspended uuid,
  student_b_tenant uuid,
  teacher_a uuid,
  admin_a uuid,
  course_a integer,
  course_b integer,
  cohort_a uuid,
  cohort_b uuid,
  space_inst_a uuid,
  space_course_a uuid,
  space_cohort_a uuid,
  space_cohort_b uuid,
  post_course_a uuid,
  post_inst_a uuid,
  post_cohort_a uuid,
  post_cohort_b uuid,
  post_tenant_b uuid
);

DO $$
DECLARE
  v_tenant_a uuid := '11111111-1111-4111-8111-111111111101';
  v_tenant_b uuid := '22222222-2222-4222-8222-222222222202';
  v_student_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
  v_student_b uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02';
  v_student_susp uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03';
  v_student_t_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01';
  v_teacher_a uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccc01';
  v_admin_a uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddd01';
  v_course_a integer := 990001;
  v_course_b integer := 990002;
  v_cohort_a uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01';
  v_cohort_b uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02';
  v_space_inst_a uuid;
  v_space_course_a uuid;
  v_space_cohort_a uuid;
  v_space_cohort_b uuid;
  v_post_course_a uuid;
  v_post_inst_a uuid;
  v_post_cohort_a uuid;
  v_post_cohort_b uuid;
  v_post_tenant_b uuid;
BEGIN
  -- Seed tenants (enterprise plan enables community features)
  INSERT INTO public.tenants (id, slug, name, status, plan)
  VALUES
    (v_tenant_a, 'm61-adv-tenant-a', 'M6.1 Adv Tenant A', 'active', 'enterprise'),
    (v_tenant_b, 'm61-adv-tenant-b', 'M6.1 Adv Tenant B', 'active', 'enterprise')
  ON CONFLICT (id) DO NOTHING;

  -- Seed auth.users
  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  VALUES
    (v_student_a, 'm61-s1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_b, 'm61-s2@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_susp, 'm61-susp@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_t_b, 'm61-tb@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_teacher_a, 'm61-teach@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_admin_a, 'm61-admin@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, full_name)
  VALUES
    (v_student_a, 'Student A'),
    (v_student_b, 'Student B'),
    (v_student_susp, 'Suspended Student'),
    (v_student_t_b, 'Tenant B Student'),
    (v_teacher_a, 'Teacher A'),
    (v_admin_a, 'Admin A')
  ON CONFLICT (id) DO NOTHING;

  -- Seed tenant memberships
  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_a, v_student_a, 'student', 'active'),
    (v_tenant_a, v_student_b, 'student', 'active'),
    (v_tenant_a, v_student_susp, 'student', 'suspended'),
    (v_tenant_b, v_student_t_b, 'student', 'active'),
    (v_tenant_a, v_teacher_a, 'teacher', 'active'),
    (v_tenant_a, v_admin_a, 'admin', 'active')
  ON CONFLICT DO NOTHING;

  -- Seed courses
  INSERT INTO public.courses (course_id, tenant_id, title, author_id, status)
  VALUES
    (v_course_a, v_tenant_a, 'M6.1 Adv Course A', v_teacher_a, 'published'),
    (v_course_b, v_tenant_b, 'M6.1 Adv Course B', v_student_t_b, 'published')
  ON CONFLICT (course_id) DO NOTHING;

  -- Entitlement: student_a has active entitlement in course_a;
  -- student_b has an active legacy enrollment row ONLY + an expired entitlement (must be denied!)
  INSERT INTO public.entitlements (user_id, course_id, tenant_id, source_type, source_id, status, expires_at)
  VALUES
    (v_student_a, v_course_a, v_tenant_a, 'admin_grant', NULL, 'active', now() + interval '30 days'),
    (v_student_b, v_course_a, v_tenant_a, 'admin_grant', NULL, 'active', now() - interval '1 day')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.enrollments (user_id, course_id, tenant_id, status)
  VALUES
    (v_student_a, v_course_a, v_tenant_a, 'active'),
    (v_student_b, v_course_a, v_tenant_a, 'active')
  ON CONFLICT DO NOTHING;

  -- Seed cohorts
  INSERT INTO public.tenant_cohorts (id, tenant_id, name, code, status, created_by)
  VALUES
    (v_cohort_a, v_tenant_a, 'Cohort Alpha', 'M61-ALPHA', 'active', v_admin_a),
    (v_cohort_b, v_tenant_a, 'Cohort Beta', 'M61-BETA', 'active', v_admin_a)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.tenant_cohort_members (cohort_id, tenant_id, user_id)
  VALUES
    (v_cohort_a, v_tenant_a, v_student_a),
    (v_cohort_b, v_tenant_a, v_student_b)
  ON CONFLICT DO NOTHING;

  -- Seed community_spaces
  INSERT INTO public.community_spaces (tenant_id, space_type, slug, title, status, visibility)
  VALUES (v_tenant_a, 'institution', 'm61-inst-a', 'Inst A', 'active', 'private')
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_space_inst_a FROM public.community_spaces WHERE tenant_id = v_tenant_a AND space_type = 'institution' AND status = 'active' LIMIT 1;

  INSERT INTO public.community_spaces (tenant_id, space_type, course_id, slug, title, status, visibility)
  VALUES (v_tenant_a, 'course', v_course_a, 'm61-course-a', 'Course A', 'active', 'private')
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_space_course_a FROM public.community_spaces WHERE tenant_id = v_tenant_a AND course_id = v_course_a AND status = 'active' LIMIT 1;

  INSERT INTO public.community_spaces (tenant_id, space_type, cohort_id, slug, title, status, visibility)
  VALUES (v_tenant_a, 'cohort', v_cohort_a, 'm61-cohort-a', 'Cohort A', 'active', 'private')
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_space_cohort_a FROM public.community_spaces WHERE tenant_id = v_tenant_a AND cohort_id = v_cohort_a AND status = 'active' LIMIT 1;

  INSERT INTO public.community_spaces (tenant_id, space_type, cohort_id, slug, title, status, visibility)
  VALUES (v_tenant_a, 'cohort', v_cohort_b, 'm61-cohort-b', 'Cohort B', 'active', 'private')
  ON CONFLICT DO NOTHING;
  SELECT id INTO v_space_cohort_b FROM public.community_spaces WHERE tenant_id = v_tenant_a AND cohort_id = v_cohort_b AND status = 'active' LIMIT 1;

  -- Seed posts
  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id)
  VALUES (v_tenant_a, v_teacher_a, 'Course A Post', 'standard', v_course_a, v_space_course_a)
  RETURNING id INTO v_post_course_a;

  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, space_id)
  VALUES (v_tenant_a, v_teacher_a, 'Inst A Post', 'standard', v_space_inst_a)
  RETURNING id INTO v_post_inst_a;

  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, cohort_id, space_id)
  VALUES (v_tenant_a, v_student_a, 'Cohort A Post', 'standard', v_cohort_a, v_space_cohort_a)
  RETURNING id INTO v_post_cohort_a;

  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, cohort_id, space_id)
  VALUES (v_tenant_a, v_student_b, 'Cohort B Post', 'standard', v_cohort_b, v_space_cohort_b)
  RETURNING id INTO v_post_cohort_b;

  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id)
  VALUES (v_tenant_b, v_student_t_b, 'Tenant B Post', 'standard', v_course_b)
  RETURNING id INTO v_post_tenant_b;

  INSERT INTO _m6_1_test_ids VALUES (
    v_tenant_a, v_tenant_b, v_student_a, v_student_b, v_student_susp, v_student_t_b,
    v_teacher_a, v_admin_a, v_course_a, v_course_b, v_cohort_a, v_cohort_b,
    v_space_inst_a, v_space_course_a, v_space_cohort_a, v_space_cohort_b,
    v_post_course_a, v_post_inst_a, v_post_cohort_a, v_post_cohort_b, v_post_tenant_b
  );
END $$;

-- Helper to switch authenticated identity and tenant header
CREATE OR REPLACE FUNCTION pg_temp.act_as(_user_id uuid, _tenant_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id::text, 'role', 'authenticated', 'tenant_id', _tenant_id::text)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', _tenant_id::text)::text, true);
END $$;

GRANT SELECT ON _m6_1_test_ids TO authenticated;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  ids _m6_1_test_ids%ROWTYPE;
  v_cnt integer;
  v_res jsonb;
  v_failed boolean;
BEGIN
  SELECT * INTO ids FROM _m6_1_test_ids LIMIT 1;

  -- Test 1: Public/global community_spaces type is rejected by CHECK constraint
  v_failed := false;
  BEGIN
    INSERT INTO public.community_spaces (tenant_id, space_type, slug, title) VALUES (ids.tenant_a, 'public', 'global-pub', 'Global');
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T1 failed: public space type allowed'; END IF;

  -- Test 2: Non-private visibility rejected by CHECK constraint
  v_failed := false;
  BEGIN
    INSERT INTO public.community_spaces (tenant_id, space_type, slug, title, visibility) VALUES (ids.tenant_a, 'institution', 'pub-vis', 'Pub', 'public');
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T2 failed: public visibility allowed'; END IF;

  -- Test 3: Student A (active entitlement) CAN read course_a post
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id = ids.post_course_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'T3 failed: enrolled student cannot read course post'; END IF;

  -- Test 4: Student B (expired entitlement) CANNOT read course_a post
  PERFORM pg_temp.act_as(ids.student_b, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id = ids.post_course_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T4 failed: expired-entitlement student read course post'; END IF;

  -- Test 5: Student B CANNOT insert into course_a
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id)
    VALUES (ids.tenant_a, ids.student_b, 'Unauthorized post', 'standard', ids.course_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T5 failed: expired student inserted into course_a'; END IF;

  -- Test 6: Student A (cohort A member) CAN read cohort A post
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id = ids.post_cohort_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'T6 failed: cohort A member cannot read cohort A post'; END IF;

  -- Test 7: Student A CANNOT read cohort B post
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id = ids.post_cohort_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T7 failed: cohort A member read cohort B post'; END IF;

  -- Test 8: Student A CANNOT insert into cohort B
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, cohort_id)
    VALUES (ids.tenant_a, ids.student_a, 'Cross cohort write', 'standard', ids.cohort_b);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T8 failed: cohort A member inserted into cohort B'; END IF;

  -- Test 9: Cross-tenant isolation (Student A in Tenant A cannot read Tenant B post)
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id = ids.post_tenant_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T9 failed: cross-tenant post read'; END IF;

  -- Test 10: Cross-tenant write forgery (Student A spoofing tenant_b)
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id)
    VALUES (ids.tenant_b, ids.student_a, 'Forged tenant write', 'standard', ids.course_b);
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T10 failed: cross-tenant forged insert succeeded'; END IF;

  -- Test 11: Suspended student CANNOT read institution or course posts
  PERFORM pg_temp.act_as(ids.student_suspended, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.community_posts WHERE id IN (ids.post_inst_a, ids.post_course_a);
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T11 failed: suspended student read posts'; END IF;

  -- Test 12: Suspended student CANNOT insert posts
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type)
    VALUES (ids.tenant_a, ids.student_suspended, 'Suspended write', 'standard');
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T12 failed: suspended student inserted post'; END IF;

  -- Test 13: Non-admin student CANNOT insert/manage community_spaces directly
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_spaces (tenant_id, space_type, slug, title)
    VALUES (ids.tenant_a, 'institution', 'rogue-space', 'Rogue');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T13 failed: student created community_space'; END IF;

  -- Test 14: Student A CAN read institution space & course_a space, CANNOT read cohort_b space
  SELECT count(*) INTO v_cnt FROM public.community_spaces WHERE id IN (ids.space_inst_a, ids.space_course_a, ids.space_cohort_a);
  IF v_cnt <> 3 THEN RAISE EXCEPTION 'T14a failed: student_a missing accessible spaces (got %)', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.community_spaces WHERE id = ids.space_cohort_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T14b failed: student_a saw cohort_b space'; END IF;

  -- Test 15: Mutually exclusive scope constraint (cannot set both course_id and cohort_id)
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, cohort_id)
    VALUES (ids.tenant_a, ids.student_a, 'Dual scope', 'standard', ids.course_a, ids.cohort_a);
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T15 failed: dual course+cohort scope allowed'; END IF;

  -- Test 16: Student A CAN insert a valid course_a post via RLS (no service-role needed)
  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id, content_hash)
  VALUES (ids.tenant_a, ids.student_a, 'Valid RLS student post', 'standard', ids.course_a, ids.space_course_a, 'hash-valid-1');

  -- Test 17: Student A CANNOT impersonate another author_id on insert
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id)
    VALUES (ids.tenant_a, ids.teacher_a, 'Impersonated', 'standard', ids.course_a);
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T17 failed: author impersonation succeeded'; END IF;

  -- Test 18: Atomic write rate-limit & duplicate rejection via check_and_record_community_write
  v_res := public.check_and_record_community_write(ids.tenant_a, ids.student_a, 'post'::text, encode(sha256(convert_to('duplicate target post', 'UTF8')), 'hex'), ids.space_course_a);
  IF (v_res->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T18a failed: first write blocked'; END IF;

  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id, content_hash)
  VALUES (ids.tenant_a, ids.student_a, 'Duplicate target post', 'standard', ids.course_a, ids.space_course_a, 'spoof-ignored');

  v_res := public.check_and_record_community_write(ids.tenant_a, ids.student_a, 'post'::text, encode(sha256(convert_to('duplicate target post', 'UTF8')), 'hex'), ids.space_course_a);
  IF (v_res->>'allowed')::boolean IS NOT FALSE OR (v_res->>'reason') <> 'duplicate' THEN
    RAISE EXCEPTION 'T18b failed: duplicate write not rejected (got %)', v_res;
  END IF;

  -- Test 19: Suspended user rejected by check_and_record_community_write
  PERFORM pg_temp.act_as(ids.student_suspended, ids.tenant_a);
  v_res := public.check_and_record_community_write(ids.tenant_a, ids.student_suspended, 'post'::text, 'susp-hash-1'::text, NULL::uuid);
  IF (v_res->>'allowed')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'T19 failed: suspended user allowed by write limiter (got %)', v_res;
  END IF;

  -- Test 20: Student B CANNOT comment on course_a post without entitlement
  PERFORM pg_temp.act_as(ids.student_b, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_comments (post_id, tenant_id, author_id, content)
    VALUES (ids.post_course_a, ids.tenant_a, ids.student_b, 'Unauthorized comment');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T20 failed: unentitled student commented on course post'; END IF;

  -- Test 21 (B1): anon cannot execute SECURITY DEFINER community helpers
  IF has_function_privilege('anon', 'public.check_and_record_community_write(uuid, uuid, text, text, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.community_can_write(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.community_cohort_accessible(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.community_space_accessible(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.community_post_accepts(uuid, uuid, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T21 failed: anon retains EXECUTE privilege on community helpers';
  END IF;

  -- Test 22 (B1): authenticated user cannot spoof _user_id in check_and_record_community_write
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    v_res := public.check_and_record_community_write(ids.tenant_a, ids.student_b, 'post'::text, 'spoof-hash'::text, NULL::uuid);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T22 failed: _user_id spoofing allowed'; END IF;

  -- Test 23 (B2): Direct SQL/PostgREST insert with XSS payload rejected at DB boundary
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id)
    VALUES (ids.tenant_a, ids.student_a, 'Check <script>alert(1)</script>', 'standard', ids.course_a, ids.space_course_a);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T23 failed: XSS payload allowed on direct DB insert'; END IF;

  -- Test 24 (B2): Minor-safe space blocks external links on direct DB insert
  -- (Flip minor_safe_mode via teacher_a? No, admin_a in test block)
  PERFORM pg_temp.act_as(ids.admin_a, ids.tenant_a);
  UPDATE public.community_spaces SET minor_safe_mode = true WHERE id = ids.space_course_a;
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id)
    VALUES (ids.tenant_a, ids.student_a, 'Visit https://phishing.example', 'standard', ids.course_a, ids.space_course_a);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T24 failed: external link allowed in minor_safe_mode space'; END IF;

  -- Test 25 (B2): Direct DB insert with omitted/spoofed content_hash still triggers duplicate guard
  INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id, content_hash)
  VALUES (ids.tenant_a, ids.student_a, 'Direct DB canonical post', 'standard', ids.course_a, ids.space_course_a, 'spoofed-hash');

  v_failed := false;
  BEGIN
    INSERT INTO public.community_posts (tenant_id, author_id, content, post_type, course_id, space_id, content_hash)
    VALUES (ids.tenant_a, ids.student_a, '  direct   db canonical post ', 'standard', ids.course_a, ids.space_course_a, 'different-spoof');
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T25 failed: duplicate direct DB insert allowed'; END IF;

  -- Test 26 (B3): Student B (not in Cohort A) CANNOT comment on Cohort A post
  PERFORM pg_temp.act_as(ids.student_b, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_comments (post_id, tenant_id, author_id, content)
    VALUES (ids.post_cohort_a, ids.tenant_a, ids.student_b, 'Cross cohort comment attempt');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T26 failed: non-cohort student commented on cohort post'; END IF;

  -- Test 27 (Gate 0): Edited posts cannot bypass XSS or minor_safe_mode external-link blocks
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    UPDATE public.community_posts
    SET content = 'Edited <script>alert(2)</script>'
    WHERE author_id = ids.student_a AND course_id = ids.course_a;
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T27a failed: edited post bypassed XSS block'; END IF;

  v_failed := false;
  BEGIN
    UPDATE public.community_posts
    SET content = 'Edited link https://evil.example'
    WHERE author_id = ids.student_a AND course_id = ids.course_a;
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T27b failed: edited post bypassed minor_safe_mode link block'; END IF;

  RAISE NOTICE 'ALL 27 M6.1-R1 ADVERSARIAL RLS TESTS PASSED';
END $$;

ROLLBACK;
