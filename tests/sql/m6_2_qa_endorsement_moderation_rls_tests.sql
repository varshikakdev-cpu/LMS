-- ============================================================================
-- Milestone 6.2 — Q&A, Instructor Endorsement & Moderation Adversarial SQL Suite
-- Runs inside a rolled-back transaction (no persistent DB mutations).
-- Execute with: psql -v ON_ERROR_STOP=1 -f tests/sql/m6_2_qa_endorsement_moderation_rls_tests.sql
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _m6_2_ids (
  tenant_a uuid,
  tenant_b uuid,
  student_a uuid,
  student_b uuid,
  teacher_a uuid,
  teacher_other uuid,
  admin_a uuid,
  admin_susp uuid,
  course_a integer,
  course_b integer,
  question_a uuid,
  answer_a uuid,
  answer_a2 uuid,
  question_b uuid
);

DO $$
DECLARE
  v_tenant_a uuid := '11111111-1111-4111-8111-111111111201';
  v_tenant_b uuid := '22222222-2222-4222-8222-222222222202';
  v_student_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa201';
  v_student_b uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa202';
  v_teacher_a uuid := 'cccccccc-cccc-4ccc-8ccc-ccccccccc201';
  v_teacher_other uuid := 'cccccccc-cccc-4ccc-8ccc-ccccccccc202';
  v_admin_a uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddd201';
  v_admin_susp uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddd202';
  v_course_a integer := 990201;
  v_course_b integer := 990202;
  v_question_a uuid;
  v_answer_a uuid;
  v_answer_a2 uuid;
  v_question_b uuid;
BEGIN
  INSERT INTO public.tenants (id, slug, name, status, plan)
  VALUES
    (v_tenant_a, 'm62-adv-tenant-a', 'M6.2 Adv Tenant A', 'active', 'enterprise'),
    (v_tenant_b, 'm62-adv-tenant-b', 'M6.2 Adv Tenant B', 'active', 'enterprise')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  VALUES
    (v_student_a, 'm62-s1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_b, 'm62-s2@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_teacher_a, 'm62-t1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_teacher_other, 'm62-t2@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_admin_a, 'm62-a1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_admin_susp, 'm62-a2@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, full_name)
  VALUES
    (v_student_a, 'M62 Student A'),
    (v_student_b, 'M62 Student B'),
    (v_teacher_a, 'M62 Course Author'),
    (v_teacher_other, 'M62 Unrelated Teacher'),
    (v_admin_a, 'M62 Admin A'),
    (v_admin_susp, 'M62 Suspended Admin')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_a, v_student_a, 'student', 'active'),
    (v_tenant_a, v_student_b, 'student', 'active'),
    (v_tenant_a, v_teacher_a, 'teacher', 'active'),
    (v_tenant_b, v_teacher_a, 'teacher', 'active'),
    (v_tenant_a, v_teacher_other, 'teacher', 'active'),
    (v_tenant_a, v_admin_a, 'admin', 'active'),
    (v_tenant_a, v_admin_susp, 'admin', 'suspended')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.courses (course_id, tenant_id, title, author_id, status)
  VALUES
    (v_course_a, v_tenant_a, 'M6.2 Course A', v_teacher_a, 'published'),
    (v_course_b, v_tenant_b, 'M6.2 Course B', v_teacher_a, 'published')
  ON CONFLICT (course_id) DO NOTHING;

  INSERT INTO public.entitlements (user_id, course_id, tenant_id, source_type, source_id, status, expires_at)
  VALUES
    (v_student_a, v_course_a, v_tenant_a, 'admin_grant', NULL, 'active', now() + interval '30 days')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.community_posts (tenant_id, author_id, title, content, post_type, course_id)
  VALUES (v_tenant_a, v_student_a, 'Q1', 'How do closures work?', 'question', v_course_a)
  RETURNING id INTO v_question_a;

  INSERT INTO public.community_comments (post_id, tenant_id, author_id, content)
  VALUES (v_question_a, v_tenant_a, v_student_a, 'Lexical scope binds outer variables.')
  RETURNING id INTO v_answer_a;

  INSERT INTO public.community_comments (post_id, tenant_id, author_id, content)
  VALUES (v_question_a, v_tenant_a, v_teacher_a, 'Confirmed with MDN examples.')
  RETURNING id INTO v_answer_a2;

  INSERT INTO public.community_posts (tenant_id, author_id, title, content, post_type, course_id)
  VALUES (v_tenant_b, v_teacher_a, 'Q-TenantB', 'Private Tenant B question', 'question', v_course_b)
  RETURNING id INTO v_question_b;

  INSERT INTO _m6_2_ids VALUES (
    v_tenant_a, v_tenant_b, v_student_a, v_student_b, v_teacher_a, v_teacher_other, v_admin_a, v_admin_susp,
    v_course_a, v_course_b, v_question_a, v_answer_a, v_answer_a2, v_question_b
  );
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(_user_id uuid, _tenant_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id::text, 'role', 'authenticated', 'tenant_id', _tenant_id::text)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', _tenant_id::text)::text, true);
END $$;

GRANT SELECT ON _m6_2_ids TO authenticated;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  ids _m6_2_ids%ROWTYPE;
  v_failed boolean;
  v_cnt integer;
BEGIN
  SELECT * INTO ids FROM _m6_2_ids LIMIT 1;

  -- T1: Course author (teacher_a) CAN endorse answer_a on their course question
  PERFORM pg_temp.act_as(ids.teacher_a, ids.tenant_a);
  INSERT INTO public.community_answer_endorsements (tenant_id, post_id, comment_id, endorsed_by)
  VALUES (ids.tenant_a, ids.question_a, ids.answer_a, ids.teacher_a);

  -- T2: Unrelated teacher (teacher_other) CANNOT endorse on course_a
  PERFORM pg_temp.act_as(ids.teacher_other, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_answer_endorsements (tenant_id, post_id, comment_id, endorsed_by)
    VALUES (ids.tenant_a, ids.question_a, ids.answer_a2, ids.teacher_other);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T2 failed: unrelated teacher endorsed course answer'; END IF;

  -- T3: Student CANNOT endorse answer as instructor
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_answer_endorsements (tenant_id, post_id, comment_id, endorsed_by)
    VALUES (ids.tenant_a, ids.question_a, ids.answer_a2, ids.student_a);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T3 failed: student endorsed answer'; END IF;

  -- T4: Single active endorsement per question enforced by UNIQUE partial index
  PERFORM pg_temp.act_as(ids.teacher_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.community_answer_endorsements (tenant_id, post_id, comment_id, endorsed_by)
    VALUES (ids.tenant_a, ids.question_a, ids.answer_a2, ids.teacher_a);
  EXCEPTION WHEN unique_violation THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T4 failed: multiple active endorsements allowed'; END IF;

  -- T5: Suspended admin CANNOT endorse or moderate
  PERFORM pg_temp.act_as(ids.admin_susp, ids.tenant_a);
  IF public.community_can_endorse(ids.tenant_a, ids.question_a) OR public.community_can_moderate(ids.tenant_a) THEN
    RAISE EXCEPTION 'T5 failed: suspended admin retained endorse/moderate authority';
  END IF;

  -- T6: Student A can report reachable question_a, cannot forge moderator_note or report unreachable question_b
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  INSERT INTO public.community_flags (tenant_id, reporter_id, post_id, reason, reason_category)
  VALUES (ids.tenant_a, ids.student_a, ids.question_a, 'Needs review', 'other');

  v_failed := false;
  BEGIN
    INSERT INTO public.community_flags (tenant_id, reporter_id, post_id, reason, moderator_note)
    VALUES (ids.tenant_a, ids.student_a, ids.question_a, 'Forged note', 'Secret note');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T6a failed: reporter forged moderator_note'; END IF;

  v_failed := false;
  BEGIN
    INSERT INTO public.community_flags (tenant_id, reporter_id, post_id, reason)
    VALUES (ids.tenant_a, ids.student_a, ids.question_b, 'Cross-tenant probe');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T6b failed: reporter flagged unreachable cross-tenant post'; END IF;

  -- T7: Active admin CAN record moderation actions; student CANNOT read them
  PERFORM pg_temp.act_as(ids.admin_a, ids.tenant_a);
  INSERT INTO public.community_moderation_actions (tenant_id, target_type, target_id, action, reason, moderator_note, actor_id)
  VALUES (ids.tenant_a, 'post', ids.question_a, 'reviewed', 'Verified', 'Internal staff note', ids.admin_a);

  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.community_moderation_actions WHERE tenant_id = ids.tenant_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T7 failed: student read private moderation actions'; END IF;

  -- T8: anon has NO EXECUTE privilege on M6.2 helpers
  IF has_function_privilege('anon', 'public.community_can_endorse(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.community_can_moderate(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T8 failed: anon retains EXECUTE on M6.2 helpers';
  END IF;

  RAISE NOTICE 'ALL 8 M6.2 ADVERSARIAL RLS TESTS PASSED';
END $$;

ROLLBACK;
