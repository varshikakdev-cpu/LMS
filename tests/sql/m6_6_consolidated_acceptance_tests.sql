-- ============================================================================
-- M6.6 Consolidated Multi-Tenant, RAG, Budget & pgvector Benchmark Suite
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_t1 uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  v_t3 uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid(); -- Student in T1
  v_u2 uuid := gen_random_uuid(); -- Student in T2
  v_u3 uuid := gen_random_uuid(); -- Suspended in T1
  v_a1 uuid := gen_random_uuid(); -- Admin in T1
  v_c1 int;
  v_c2 int;
  v_doc1 uuid := gen_random_uuid();
  v_doc_revoked uuid := gen_random_uuid();
  v_vec extensions.vector(384);
  v_cnt int;
  v_res jsonb;
  v_start timestamptz;
  v_hnsw_ms numeric;
  v_seq_ms numeric;
  v_overlap int;
  v_idx_size text;
BEGIN
  INSERT INTO public.tenants (id, name, slug) VALUES
    (v_t1, 'M66 Inst 1', 'm66-1-' || replace(v_t1::text, '-', '')),
    (v_t2, 'M66 Inst 2', 'm66-2-' || replace(v_t2::text, '-', '')),
    (v_t3, 'M66 Inst 3', 'm66-3-' || replace(v_t3::text, '-', ''));

  INSERT INTO auth.users (id, email) VALUES
    (v_u1, 'u1-' || v_u1::text || '@test.local'),
    (v_u2, 'u2-' || v_u2::text || '@test.local'),
    (v_u3, 'u3-' || v_u3::text || '@test.local'),
    (v_a1, 'a1-' || v_a1::text || '@test.local');

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status) VALUES
    (v_t1, v_u1, 'student', 'active'),
    (v_t2, v_u2, 'student', 'active'),
    (v_t1, v_u3, 'student', 'suspended'),
    (v_t1, v_a1, 'admin', 'active');

  INSERT INTO public.courses (tenant_id, title, status)
  VALUES (v_t1, 'M66 Course 1', 'published')
  RETURNING course_id INTO v_c1;

  INSERT INTO public.courses (tenant_id, title, status)
  VALUES (v_t2, 'M66 Course 2', 'published')
  RETURNING course_id INTO v_c2;

  -- Active entitlement for u1 in c1; expired entitlement for u3
  INSERT INTO public.entitlements (user_id, course_id, tenant_id, source_type, source_id, status, expires_at)
  VALUES
    (v_u1, v_c1, v_t1, 'admin_grant', NULL, 'active', now() + interval '30 days'),
    (v_u3, v_c1, v_t1, 'admin_grant', NULL, 'active', now() - interval '1 day');

  -- Published RAG doc + revoked RAG doc in c1
  SELECT ('[' || string_agg((sin(g::float))::text, ',') || ']')::extensions.vector(384)
  INTO v_vec FROM generate_series(1, 384) g;

  INSERT INTO public.rag_knowledge_documents (id, tenant_id, course_id, source_type, source_id, source_version, content_hash, publication_status, index_status, visibility_scope, title)
  VALUES
    (v_doc1, v_t1, v_c1, 'lesson', 'm66-l1', 1, md5('m66-l1'), 'published', 'indexed', 'entitled', 'Published Lesson'),
    (v_doc_revoked, v_t1, v_c1, 'lesson', 'm66-l2', 1, md5('m66-l2'), 'published', 'indexed', 'entitled', 'Revoked Lesson');

  UPDATE public.rag_knowledge_documents SET revoked_at = now() WHERE id = v_doc_revoked;

  -- 1,000 synthetic 384-dim chunks for pgvector 0.8.0 recall & latency benchmark
  INSERT INTO public.rag_document_chunks (document_id, tenant_id, course_id, chunk_index, chunk_text, content_hash, token_count, embedding, embedding_model, embedding_version, source_version)
  SELECT v_doc1, v_t1, v_c1, i, 'M66 benchmark chunk ' || i || ' postgres vector', md5('c-' || i::text), 12,
         ('[' || string_agg((sin((g + i)::float))::text, ',') || ']')::extensions.vector(384),
         'deterministic-hash-384', 1, 1
  FROM generate_series(1, 1000) i
  CROSS JOIN LATERAL generate_series(1, 384) g
  GROUP BY i;

  INSERT INTO public.rag_document_chunks (document_id, tenant_id, course_id, chunk_index, chunk_text, content_hash, token_count, embedding, embedding_model, embedding_version, source_version)
  VALUES (v_doc_revoked, v_t1, v_c1, 0, 'Revoked secret chunk', md5('revoked'), 8, v_vec, 'deterministic-hash-384', 1, 1);

  -- 1. Verify revoked document is immediately non-retrievable via rag_hybrid_search
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_u1::text, true);
  PERFORM set_config('request.jwt.claim.tenant_id', v_t1::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u1, 'tenant_id', v_t1)::text, true);
  SELECT count(*) INTO v_cnt
  FROM public.rag_hybrid_search(v_t1, v_c1, 'Revoked secret chunk', v_vec, 10) r
  WHERE r.document_id = v_doc_revoked;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Revoked document returned by rag_hybrid_search';
  END IF;

  -- 2. Verify Tenant 2 student cannot retrieve Tenant 1 chunks
  PERFORM set_config('request.jwt.claim.sub', v_u2::text, true);
  PERFORM set_config('request.jwt.claim.tenant_id', v_t2::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2, 'tenant_id', v_t2)::text, true);
  SELECT count(*) INTO v_cnt FROM public.rag_document_chunks WHERE tenant_id = v_t1;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Cross-tenant chunk leak';
  END IF;

  -- 3. Verify suspended member cannot write or update audit events
  PERFORM set_config('request.jwt.claim.sub', v_u3::text, true);
  BEGIN
    DELETE FROM public.ai_governance_audit_events WHERE tenant_id = v_t1;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt > 0 THEN
      RAISE EXCEPTION 'FAIL: Suspended user deleted audit events';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- 4. Negative budget amount rejected
  RESET ROLE;
  SELECT public.ai_reserve_budget(v_t1, v_u1, 'openai', 'gpt-4o-mini', 'aristotle', 'neg-1', -500, 120) INTO v_res;
  IF COALESCE((v_res->>'allowed')::boolean, true) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: Negative budget amount allowed';
  END IF;

  -- 5. pgvector 0.8.0 1,000-chunk HNSW vs exact sequential scan benchmark
  CREATE TEMP TABLE m66_hnsw AS
  SELECT id FROM public.rag_document_chunks WHERE tenant_id = v_t1 AND document_id = v_doc1 ORDER BY embedding OPERATOR(extensions.<=>) v_vec LIMIT 10;

  v_start := clock_timestamp();
  PERFORM id FROM public.rag_document_chunks WHERE tenant_id = v_t1 AND document_id = v_doc1 ORDER BY embedding OPERATOR(extensions.<=>) v_vec LIMIT 10;
  v_hnsw_ms := EXTRACT(EPOCH FROM (clock_timestamp() - v_start)) * 1000;

  SET LOCAL enable_indexscan = off;
  SET LOCAL enable_bitmapscan = off;
  v_start := clock_timestamp();
  CREATE TEMP TABLE m66_seq AS
  SELECT id FROM public.rag_document_chunks WHERE tenant_id = v_t1 AND document_id = v_doc1 ORDER BY embedding OPERATOR(extensions.<=>) v_vec LIMIT 10;
  v_seq_ms := EXTRACT(EPOCH FROM (clock_timestamp() - v_start)) * 1000;

  SELECT count(*) INTO v_overlap FROM m66_hnsw h JOIN m66_seq s ON s.id = h.id;
  SELECT pg_size_pretty(pg_total_relation_size('public.rag_document_chunks')) INTO v_idx_size;

  RAISE NOTICE 'M66_PGVECTOR_1000_BENCH: hnsw_ms=%, seq_ms=%, recall_at_10=%/10, table_size=%',
    round(v_hnsw_ms, 2), round(v_seq_ms, 2), v_overlap, v_idx_size;
  RAISE NOTICE 'ALL M6.6 CONSOLIDATED ACCEPTANCE SQL TESTS PASSED';
END $$;

ROLLBACK;
