-- ============================================================================
-- Milestone 6.3 — Adversarial PostgreSQL RAG, pgvector RLS & Atomic Budget Tests
-- Runs inside a rolled-back transaction (no persistent DB mutations).
-- Execute with: psql -v ON_ERROR_STOP=1 -f tests/sql/m6_3_rag_and_budget_adversarial_tests.sql
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _m6_3_ids (
  tenant_a uuid,
  tenant_b uuid,
  student_a uuid,
  student_b uuid,
  student_susp uuid,
  teacher_a uuid,
  admin_a uuid,
  course_a integer,
  course_b integer,
  lesson_pub integer,
  lesson_draft integer,
  doc_pub uuid,
  doc_unpub uuid,
  doc_b uuid
);

DO $$
DECLARE
  v_tenant_a uuid := '11111111-1111-4111-8111-111111111301';
  v_tenant_b uuid := '22222222-2222-4222-8222-222222222302';
  v_student_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa301';
  v_student_b uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa302';
  v_student_susp uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa303';
  v_teacher_a uuid := 'cccccccc-cccc-4ccc-8ccc-ccccccccc301';
  v_admin_a uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddd301';
  v_course_a integer := 990301;
  v_course_b integer := 990302;
  v_lesson_pub integer := 990311;
  v_lesson_draft integer := 990312;
  v_doc_pub uuid;
  v_doc_unpub uuid;
  v_doc_b uuid;
  v_vec extensions.vector(384);
BEGIN
  SELECT ('[' || repeat('0.05,', 383) || '0.05]')::extensions.vector(384) INTO v_vec;

  INSERT INTO public.tenants (id, slug, name, status, plan)
  VALUES
    (v_tenant_a, 'm63-rag-tenant-a', 'M6.3 Tenant A', 'active', 'enterprise'),
    (v_tenant_b, 'm63-rag-tenant-b', 'M6.3 Tenant B', 'active', 'enterprise')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role, created_at, updated_at)
  VALUES
    (v_student_a, 'm63-s1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_b, 'm63-s2@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_student_susp, 'm63-s3@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_teacher_a, 'm63-t1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now()),
    (v_admin_a, 'm63-a1@test.local', 'x', now(), '{"provider":"email","providers":["email"]}', '{}', 'authenticated', 'authenticated', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, full_name)
  VALUES
    (v_student_a, 'M63 Student A'),
    (v_student_b, 'M63 Student B'),
    (v_student_susp, 'M63 Suspended'),
    (v_teacher_a, 'M63 Teacher A'),
    (v_admin_a, 'M63 Admin A')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_a, v_student_a, 'student', 'active'),
    (v_tenant_a, v_student_b, 'student', 'active'),
    (v_tenant_a, v_student_susp, 'student', 'suspended'),
    (v_tenant_a, v_teacher_a, 'teacher', 'active'),
    (v_tenant_a, v_admin_a, 'admin', 'active'),
    (v_tenant_b, v_teacher_a, 'teacher', 'active')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.courses (course_id, tenant_id, title, author_id, status)
  VALUES
    (v_course_a, v_tenant_a, 'M6.3 Course A', v_teacher_a, 'published'),
    (v_course_b, v_tenant_b, 'M6.3 Course B', v_teacher_a, 'published')
  ON CONFLICT (course_id) DO NOTHING;

  INSERT INTO public.lessons (id, course_id, title, content, sequence, status)
  OVERRIDING SYSTEM VALUE
  VALUES
    (v_lesson_pub, v_course_a, 'Published Lesson', 'PostgreSQL indexes speed up queries.', 1, 'published'),
    (v_lesson_draft, v_course_a, 'Draft Lesson', 'Secret draft content.', 2, 'draft')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.entitlements (user_id, course_id, tenant_id, source_type, source_id, status, expires_at)
  VALUES
    (v_student_a, v_course_a, v_tenant_a, 'admin_grant', NULL, 'active', now() + interval '30 days')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.rag_knowledge_documents (tenant_id, course_id, lesson_id, source_type, source_id, source_version, content_hash, publication_status, index_status, title)
  VALUES (v_tenant_a, v_course_a, v_lesson_pub, 'lesson', v_lesson_pub::text, 1, 'hash-pub', 'published', 'indexed', 'Published Lesson')
  RETURNING id INTO v_doc_pub;

  INSERT INTO public.rag_knowledge_documents (tenant_id, course_id, lesson_id, source_type, source_id, source_version, content_hash, publication_status, index_status, title)
  VALUES (v_tenant_a, v_course_a, v_lesson_draft, 'lesson', v_lesson_draft::text, 1, 'hash-unpub', 'unpublished', 'indexed', 'Draft Lesson')
  RETURNING id INTO v_doc_unpub;

  INSERT INTO public.rag_knowledge_documents (tenant_id, course_id, lesson_id, source_type, source_id, source_version, content_hash, publication_status, index_status, title)
  VALUES (v_tenant_b, v_course_b, NULL, 'course_overview', 'overview', 1, 'hash-b', 'published', 'indexed', 'Tenant B Private')
  RETURNING id INTO v_doc_b;

  INSERT INTO public.rag_document_chunks (document_id, tenant_id, course_id, lesson_id, chunk_index, section_title, chunk_text, content_hash, token_count, embedding, source_version)
  VALUES
    (v_doc_pub, v_tenant_a, v_course_a, v_lesson_pub, 0, 'Indexes', 'PostgreSQL B-tree and HNSW indexes accelerate hybrid retrieval.', 'ch-pub', 10, v_vec, 1),
    (v_doc_unpub, v_tenant_a, v_course_a, v_lesson_draft, 0, 'Draft', 'Unpublished draft secret content.', 'ch-unpub', 6, v_vec, 1),
    (v_doc_b, v_tenant_b, v_course_b, NULL, 0, 'TenantB', 'Confidential Tenant B knowledge.', 'ch-b', 6, v_vec, 1);

  INSERT INTO public.ai_budget_policies (tenant_id, per_user_daily_cap_micro_usd, tenant_daily_cap_micro_usd, tenant_monthly_cap_micro_usd, provider_caps_micro_usd)
  VALUES (v_tenant_a, 1000, 1500, 5000, '{"test-provider": 1200}'::jsonb)
  ON CONFLICT (tenant_id) DO UPDATE SET
    per_user_daily_cap_micro_usd = 1000,
    tenant_daily_cap_micro_usd = 1500,
    tenant_monthly_cap_micro_usd = 5000,
    provider_caps_micro_usd = '{"test-provider": 1200}'::jsonb;

  INSERT INTO _m6_3_ids VALUES (
    v_tenant_a, v_tenant_b, v_student_a, v_student_b, v_student_susp, v_teacher_a, v_admin_a,
    v_course_a, v_course_b, v_lesson_pub, v_lesson_draft, v_doc_pub, v_doc_unpub, v_doc_b
  );
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(_user_id uuid, _tenant_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', _user_id::text, 'role', 'authenticated', 'tenant_id', _tenant_id::text)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', _tenant_id::text)::text, true);
END $$;

GRANT SELECT ON _m6_3_ids TO authenticated;

SET LOCAL ROLE authenticated;

DO $$
DECLARE
  ids _m6_3_ids%ROWTYPE;
  v_vec extensions.vector(384);
  v_cnt integer;
  v_failed boolean;
  v_res jsonb;
  v_res_id uuid;
BEGIN
  SELECT * INTO ids FROM _m6_3_ids LIMIT 1;
  SELECT ('[' || repeat('0.05,', 383) || '0.05]')::extensions.vector(384) INTO v_vec;

  -- T1: Entitled student_a retrieves ONLY published course_a chunk (never draft/unpublished)
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.rag_hybrid_search(ids.tenant_a, ids.course_a, 'PostgreSQL indexes', v_vec, 10);
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'T1 failed: expected 1 published chunk, got %', v_cnt; END IF;

  -- T2: Unentitled student_b is denied rag_hybrid_search & direct SELECT
  PERFORM pg_temp.act_as(ids.student_b, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.rag_document_chunks WHERE course_id = ids.course_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T2a failed: unentitled student read chunks via SELECT'; END IF;
  v_failed := false;
  BEGIN
    PERFORM * FROM public.rag_hybrid_search(ids.tenant_a, ids.course_a, 'PostgreSQL', v_vec, 5);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T2b failed: unentitled student invoked rag_hybrid_search'; END IF;

  -- T3: Cross-tenant parameter forgery denied
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  SELECT count(*) INTO v_cnt FROM public.rag_document_chunks WHERE tenant_id = ids.tenant_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'T3a failed: cross-tenant SELECT leaked chunks'; END IF;
  v_failed := false;
  BEGIN
    PERFORM * FROM public.rag_hybrid_search(ids.tenant_b, ids.course_b, 'Tenant B', v_vec, 5);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T3b failed: cross-tenant rag_hybrid_search succeeded'; END IF;

  -- T4: Suspended member denied rag_hybrid_search
  PERFORM pg_temp.act_as(ids.student_susp, ids.tenant_a);
  v_failed := false;
  BEGIN
    PERFORM * FROM public.rag_hybrid_search(ids.tenant_a, ids.course_a, 'PostgreSQL', v_vec, 5);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T4 failed: suspended student invoked rag_hybrid_search'; END IF;

  -- T5: anon has NO EXECUTE on M6.3 RPCs
  IF has_function_privilege('anon', 'public.rag_hybrid_search(uuid, integer, text, extensions.vector, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.ai_reserve_budget(uuid, uuid, text, text, text, text, bigint, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.ai_settle_budget(uuid, uuid, bigint)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.ai_release_budget(uuid, uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'T5 failed: anon retains EXECUTE on M6.3 RPCs';
  END IF;

  -- T6: Student cannot insert/tamper with rag_knowledge_documents or ai_budget_reservations
  PERFORM pg_temp.act_as(ids.student_a, ids.tenant_a);
  v_failed := false;
  BEGIN
    INSERT INTO public.ai_budget_reservations (tenant_id, user_id, provider_id, model_id, feature, idempotency_key, estimated_micro_usd, reserved_micro_usd, expires_at)
    VALUES (ids.tenant_a, ids.student_a, 'x', 'y', 'aristotle', 'tamper-1', 0, 0, now() + interval '1 hour');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T6 failed: student inserted directly into ai_budget_reservations'; END IF;

  -- T7: Budget user_id spoofing rejected
  v_failed := false;
  BEGIN
    v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_b, 'openai', 'gpt-4o-mini', 'aristotle', 'spoof-1', 100, 120);
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'T7 failed: ai_reserve_budget allowed _user_id spoof'; END IF;

  -- T8: Atomic budget reserve -> idempotent replay -> settle -> idempotent settle -> cap exhaustion
  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_a, 'test-provider', 'gpt-4o-mini', 'aristotle', 'k-1', 600, 120);
  IF (v_res->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T8a failed: first reserve denied %', v_res; END IF;
  v_res_id := (v_res->>'reservation_id')::uuid;

  -- Idempotent replay
  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_a, 'test-provider', 'gpt-4o-mini', 'aristotle', 'k-1', 600, 120);
  IF (v_res->>'idempotent_replay')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T8b failed: replay not detected'; END IF;

  -- Settle + idempotent settle
  v_res := public.ai_settle_budget(ids.tenant_a, v_res_id, 600);
  IF (v_res->>'settled')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T8c failed: settle failed'; END IF;
  v_res := public.ai_settle_budget(ids.tenant_a, v_res_id, 600);
  IF (v_res->>'idempotent_replay')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T8d failed: duplicate settle not idempotent'; END IF;

  -- Exceed per_user_daily_cap (600 + 500 > 1000) -> fail closed
  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_a, 'test-provider', 'gpt-4o-mini', 'aristotle', 'k-2', 500, 120);
  IF (v_res->>'allowed')::boolean IS NOT FALSE OR (v_res->>'reason') <> 'user_daily_cap' THEN
    RAISE EXCEPTION 'T8e failed: user_daily_cap did not fail closed %', v_res;
  END IF;

  -- T9: Student B reserves 700 (tenant total 600+700=1300 <= 1500), then 300 fails tenant_daily_cap
  PERFORM pg_temp.act_as(ids.student_b, ids.tenant_a);
  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_b, 'openai', 'gpt-4o-mini', 'aristotle', 'k-3', 700, 120);
  IF (v_res->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T9a failed: student_b reserve denied %', v_res; END IF;
  v_res_id := (v_res->>'reservation_id')::uuid;

  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_b, 'openai', 'gpt-4o-mini', 'aristotle', 'k-4', 300, 120);
  IF (v_res->>'allowed')::boolean IS NOT FALSE OR (v_res->>'reason') <> 'tenant_daily_cap' THEN
    RAISE EXCEPTION 'T9b failed: tenant_daily_cap did not fail closed %', v_res;
  END IF;

  -- Release student_b's 700 reservation -> 300 now succeeds!
  v_res := public.ai_release_budget(ids.tenant_a, v_res_id, 'cancelled');
  IF (v_res->>'released')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T9c failed: release failed'; END IF;

  v_res := public.ai_reserve_budget(ids.tenant_a, ids.student_b, 'openai', 'gpt-4o-mini', 'aristotle', 'k-5', 300, 120);
  IF (v_res->>'allowed')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'T9d failed: post-release reserve failed %', v_res; END IF;

  RAISE NOTICE 'ALL M6.3 ADVERSARIAL RAG & BUDGET TESTS PASSED';
END $$;

ROLLBACK;
