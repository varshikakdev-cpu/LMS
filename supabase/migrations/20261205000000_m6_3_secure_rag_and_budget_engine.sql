-- ============================================================================
-- Milestone 6.3 — Secure AI Tutor Knowledge Engine, pgvector RAG, Outbox &
-- Atomic USD Budget Ledger
-- ============================================================================

-- 1. Enable required PostgreSQL extensions idempotently
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

-- 2. Course Knowledge Documents & Chunks
CREATE TABLE IF NOT EXISTS public.rag_knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  lesson_id integer REFERENCES public.lessons(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (source_type IN ('lesson', 'course_overview', 'instructor_material')),
  source_id text NOT NULL,
  source_version integer NOT NULL DEFAULT 1 CHECK (source_version >= 1),
  content_hash text NOT NULL,
  publication_status text NOT NULL DEFAULT 'published'
    CHECK (publication_status IN ('draft', 'published', 'unpublished', 'revoked')),
  index_status text NOT NULL DEFAULT 'pending'
    CHECK (index_status IN ('pending', 'indexed', 'failed', 'revoked')),
  visibility_scope text NOT NULL DEFAULT 'entitled'
    CHECK (visibility_scope IN ('entitled', 'institution_private', 'marketplace_entitled')),
  title text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, course_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_rag_docs_tenant_course_status
  ON public.rag_knowledge_documents (tenant_id, course_id, publication_status, index_status)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.rag_document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.rag_knowledge_documents(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  lesson_id integer REFERENCES public.lessons(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  section_title text,
  chunk_text text NOT NULL,
  content_hash text NOT NULL,
  token_count integer NOT NULL DEFAULT 0 CHECK (token_count >= 0),
  embedding extensions.vector(384) NOT NULL,
  embedding_model text NOT NULL DEFAULT 'local-deterministic-384',
  embedding_version integer NOT NULL DEFAULT 1 CHECK (embedding_version >= 1),
  source_version integer NOT NULL DEFAULT 1 CHECK (source_version >= 1),
  fts tsvector GENERATED ALWAYS AS (
    to_tsvector('english', COALESCE(section_title, '') || ' ' || chunk_text)
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, source_version, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_doc_ver
  ON public.rag_document_chunks (document_id, source_version, chunk_index);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_tenant_course
  ON public.rag_document_chunks (tenant_id, course_id, lesson_id);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_fts
  ON public.rag_document_chunks USING gin (fts);

CREATE INDEX IF NOT EXISTS idx_rag_chunks_embedding_hnsw
  ON public.rag_document_chunks USING hnsw (embedding extensions.vector_cosine_ops);

-- 3. Durable Indexing Outbox
CREATE TABLE IF NOT EXISTS public.rag_indexing_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  lesson_id integer REFERENCES public.lessons(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
    event_type IN ('course_published', 'lesson_updated', 'course_unpublished', 'source_deleted', 'embedding_refresh_requested')
  ),
  idempotency_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_rag_outbox_pending
  ON public.rag_indexing_outbox (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');

-- 4. Atomic USD Budget Engine (fixed-precision integer micro-USD: 1 USD = 1,000,000 micro_usd)
CREATE TABLE IF NOT EXISTS public.ai_budget_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  per_user_daily_cap_micro_usd bigint NOT NULL DEFAULT 500000 CHECK (per_user_daily_cap_micro_usd >= 0),
  tenant_daily_cap_micro_usd bigint NOT NULL DEFAULT 10000000 CHECK (tenant_daily_cap_micro_usd >= 0),
  tenant_monthly_cap_micro_usd bigint NOT NULL DEFAULT 100000000 CHECK (tenant_monthly_cap_micro_usd >= 0),
  overrun_policy text NOT NULL DEFAULT 'reject_excess'
    CHECK (overrun_policy IN ('reject_excess', 'cap_at_remaining')),
  provider_caps_micro_usd jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_budget_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  feature text NOT NULL,
  idempotency_key text NOT NULL,
  estimated_micro_usd bigint NOT NULL CHECK (estimated_micro_usd >= 0),
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd >= 0),
  actual_micro_usd bigint CHECK (actual_micro_usd IS NULL OR actual_micro_usd >= 0),
  unsettled_micro_usd bigint NOT NULL DEFAULT 0 CHECK (unsettled_micro_usd >= 0),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'settled', 'released', 'expired', 'failed')),
  expires_at timestamptz NOT NULL,
  settled_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_budget_res_tenant_user_created
  ON public.ai_budget_reservations (tenant_id, user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_budget_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reservation_id uuid REFERENCES public.ai_budget_reservations(id) ON DELETE SET NULL,
  provider_id text NOT NULL,
  model_id text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN ('reserve', 'settle', 'release', 'expire', 'refund', 'overrun_reject')
  ),
  amount_micro_usd bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_budget_ledger_tenant_created
  ON public.ai_budget_ledger (tenant_id, user_id, created_at DESC);

-- 5. Enable RLS across all M6.3 tables
ALTER TABLE public.rag_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rag_document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rag_indexing_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_budget_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_budget_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_budget_ledger ENABLE ROW LEVEL SECURITY;

-- Knowledge documents & chunks: strict tenant + publication + entitlement RLS
DROP POLICY IF EXISTS "Entitled users view published rag documents" ON public.rag_knowledge_documents;
CREATE POLICY "Entitled users view published rag documents"
  ON public.rag_knowledge_documents
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND publication_status = 'published'
    AND index_status = 'indexed'
    AND revoked_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = rag_knowledge_documents.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
    )
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = rag_knowledge_documents.course_id
        AND c.tenant_id = rag_knowledge_documents.tenant_id
        AND c.status = 'published'
    )
    AND (
      lesson_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.lessons l
        WHERE l.id = rag_knowledge_documents.lesson_id
          AND l.status = 'published'
      )
    )
    AND (
      (SELECT get_tenant_role()) = ANY (ARRAY['teacher'::text, 'admin'::text])
      OR is_super_admin()
      OR has_course_access((SELECT auth.uid()), course_id)
    )
  );

DROP POLICY IF EXISTS "Staff manage tenant rag documents" ON public.rag_knowledge_documents;
CREATE POLICY "Staff manage tenant rag documents"
  ON public.rag_knowledge_documents
  FOR ALL
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = rag_knowledge_documents.course_id
          AND c.tenant_id = rag_knowledge_documents.tenant_id
          AND c.author_id = (SELECT auth.uid())
      )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = rag_knowledge_documents.course_id
          AND c.tenant_id = rag_knowledge_documents.tenant_id
          AND c.author_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Entitled users view published rag chunks" ON public.rag_document_chunks;
CREATE POLICY "Entitled users view published rag chunks"
  ON public.rag_document_chunks
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.rag_knowledge_documents d
      JOIN public.courses c ON c.course_id = d.course_id AND c.tenant_id = d.tenant_id
      LEFT JOIN public.lessons l ON l.id = d.lesson_id
      WHERE d.id = rag_document_chunks.document_id
        AND d.source_version = rag_document_chunks.source_version
        AND d.tenant_id = (SELECT get_tenant_id())
        AND d.publication_status = 'published'
        AND d.index_status = 'indexed'
        AND d.revoked_at IS NULL
        AND c.status = 'published'
        AND (d.lesson_id IS NULL OR l.status = 'published')
        AND (
          (SELECT get_tenant_role()) = ANY (ARRAY['teacher'::text, 'admin'::text])
          OR is_super_admin()
          OR has_course_access((SELECT auth.uid()), d.course_id)
        )
    )
  );

-- Outbox: admins only (students never read or write outbox)
DROP POLICY IF EXISTS "Admins view rag outbox" ON public.rag_indexing_outbox;
CREATE POLICY "Admins view rag outbox"
  ON public.rag_indexing_outbox
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (is_super_admin() OR (SELECT get_tenant_role()) = 'admin')
  );

-- Budget policies, reservations, ledger: students read own rows only; zero student writes
DROP POLICY IF EXISTS "Admins manage ai budget policies" ON public.ai_budget_policies;
CREATE POLICY "Admins manage ai budget policies"
  ON public.ai_budget_policies
  FOR ALL
  TO authenticated
  USING (tenant_id = (SELECT get_tenant_id()) AND (is_super_admin() OR (SELECT get_tenant_role()) = 'admin'))
  WITH CHECK (tenant_id = (SELECT get_tenant_id()) AND (is_super_admin() OR (SELECT get_tenant_role()) = 'admin'));

DROP POLICY IF EXISTS "Users view own ai budget reservations" ON public.ai_budget_reservations;
CREATE POLICY "Users view own ai budget reservations"
  ON public.ai_budget_reservations
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      user_id = (SELECT auth.uid())
      OR (SELECT get_tenant_role()) = 'admin'
      OR is_super_admin()
    )
  );

DROP POLICY IF EXISTS "Users view own ai budget ledger" ON public.ai_budget_ledger;
CREATE POLICY "Users view own ai budget ledger"
  ON public.ai_budget_ledger
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      user_id = (SELECT auth.uid())
      OR (SELECT get_tenant_role()) = 'admin'
      OR is_super_admin()
    )
  );

-- 6. Hybrid Retrieval RPC (PostgreSQL pgvector + FTS with strict auth & revocation checks)
CREATE OR REPLACE FUNCTION public.rag_hybrid_search(
  _tenant_id uuid,
  _course_id integer,
  _query_text text,
  _query_embedding extensions.vector(384),
  _limit integer DEFAULT 6
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  course_id integer,
  lesson_id integer,
  source_type text,
  source_id text,
  source_version integer,
  section_title text,
  chunk_text text,
  document_title text,
  vector_score double precision,
  keyword_score double precision,
  hybrid_score double precision
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_safe_limit integer := LEAST(GREATEST(COALESCE(_limit, 6), 1), 20);
  v_tsquery tsquery;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'unauthenticated_rag_access';
  END IF;

  IF _tenant_id IS DISTINCT FROM get_tenant_id() THEN
    RAISE EXCEPTION 'cross_tenant_rag_denied';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.tenant_users tu
    WHERE tu.tenant_id = _tenant_id
      AND tu.user_id = auth.uid()
      AND tu.status = 'active'
  ) THEN
    RAISE EXCEPTION 'inactive_tenant_member';
  END IF;

  IF NOT (
    is_super_admin()
    OR get_tenant_role() = ANY (ARRAY['teacher'::text, 'admin'::text])
    OR has_course_access(auth.uid(), _course_id)
  ) THEN
    RAISE EXCEPTION 'course_entitlement_required';
  END IF;

  v_tsquery := plainto_tsquery('english', COALESCE(_query_text, ''));

  RETURN QUERY
  SELECT
    c.id AS chunk_id,
    c.document_id,
    c.course_id,
    c.lesson_id,
    d.source_type,
    d.source_id,
    c.source_version,
    c.section_title,
    c.chunk_text,
    d.title AS document_title,
    (1.0 - (c.embedding <=> _query_embedding))::double precision AS vector_score,
    COALESCE(ts_rank(c.fts, v_tsquery), 0)::double precision AS keyword_score,
    (
      0.75 * (1.0 - (c.embedding <=> _query_embedding)) +
      0.25 * LEAST(COALESCE(ts_rank(c.fts, v_tsquery), 0), 1.0)
    )::double precision AS hybrid_score
  FROM public.rag_document_chunks c
  JOIN public.rag_knowledge_documents d
    ON d.id = c.document_id
   AND d.source_version = c.source_version
  JOIN public.courses co
    ON co.course_id = d.course_id
   AND co.tenant_id = d.tenant_id
  LEFT JOIN public.lessons l
    ON l.id = d.lesson_id
  WHERE c.tenant_id = _tenant_id
    AND c.course_id = _course_id
    AND d.tenant_id = _tenant_id
    AND d.publication_status = 'published'
    AND d.index_status = 'indexed'
    AND d.revoked_at IS NULL
    AND co.status = 'published'
    AND (d.lesson_id IS NULL OR l.status = 'published')
  ORDER BY hybrid_score DESC, c.chunk_index ASC
  LIMIT v_safe_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.rag_hybrid_search(uuid, integer, text, extensions.vector, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rag_hybrid_search(uuid, integer, text, extensions.vector, integer) TO authenticated, service_role;

-- 7. Atomic USD Budget Reservation, Settlement & Release RPCs
CREATE OR REPLACE FUNCTION public.ai_reserve_budget(
  _tenant_id uuid,
  _user_id uuid,
  _provider_id text,
  _model_id text,
  _feature text,
  _idempotency_key text,
  _estimated_micro_usd bigint,
  _ttl_seconds integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existing public.ai_budget_reservations%ROWTYPE;
  v_policy public.ai_budget_policies%ROWTYPE;
  v_user_daily_used bigint := 0;
  v_tenant_daily_used bigint := 0;
  v_tenant_monthly_used bigint := 0;
  v_provider_daily_used bigint := 0;
  v_provider_cap bigint;
  v_new_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND _user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden_user_spoof';
  END IF;

  IF _estimated_micro_usd < 0 THEN
    RAISE EXCEPTION 'invalid_budget_estimate';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':ai_budget'));

  -- Expire stale reservations first so timed-out holds release capacity
  UPDATE public.ai_budget_reservations
  SET status = 'expired',
      unsettled_micro_usd = 0
  WHERE tenant_id = _tenant_id
    AND status = 'reserved'
    AND expires_at < now();

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id AND idempotency_key = _idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', v_existing.status IN ('reserved', 'settled'),
      'reservation_id', v_existing.id,
      'reserved_micro_usd', v_existing.reserved_micro_usd,
      'idempotent_replay', true
    );
  END IF;

  -- Load or default policy
  SELECT * INTO v_policy
  FROM public.ai_budget_policies
  WHERE tenant_id = _tenant_id;

  IF NOT FOUND THEN
    v_policy.per_user_daily_cap_micro_usd := 500000;
    v_policy.tenant_daily_cap_micro_usd := 10000000;
    v_policy.tenant_monthly_cap_micro_usd := 100000000;
    v_policy.provider_caps_micro_usd := '{}'::jsonb;
  END IF;

  -- Sum active reserved + settled spend
  SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE COALESCE(actual_micro_usd, 0) END), 0)
  INTO v_user_daily_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id
    AND user_id = _user_id
    AND status IN ('reserved', 'settled')
    AND created_at >= date_trunc('day', now());

  IF v_user_daily_used + _estimated_micro_usd > v_policy.per_user_daily_cap_micro_usd THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'user_daily_cap',
      'remaining_micro_usd', GREATEST(v_policy.per_user_daily_cap_micro_usd - v_user_daily_used, 0)
    );
  END IF;

  SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE COALESCE(actual_micro_usd, 0) END), 0)
  INTO v_tenant_daily_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id
    AND status IN ('reserved', 'settled')
    AND created_at >= date_trunc('day', now());

  IF v_tenant_daily_used + _estimated_micro_usd > v_policy.tenant_daily_cap_micro_usd THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'tenant_daily_cap',
      'remaining_micro_usd', GREATEST(v_policy.tenant_daily_cap_micro_usd - v_tenant_daily_used, 0)
    );
  END IF;

  SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE COALESCE(actual_micro_usd, 0) END), 0)
  INTO v_tenant_monthly_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id
    AND status IN ('reserved', 'settled')
    AND created_at >= date_trunc('month', now());

  IF v_tenant_monthly_used + _estimated_micro_usd > v_policy.tenant_monthly_cap_micro_usd THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'tenant_monthly_cap',
      'remaining_micro_usd', GREATEST(v_policy.tenant_monthly_cap_micro_usd - v_tenant_monthly_used, 0)
    );
  END IF;

  IF v_policy.provider_caps_micro_usd ? _provider_id THEN
    v_provider_cap := (v_policy.provider_caps_micro_usd ->> _provider_id)::bigint;
    SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_micro_usd ELSE COALESCE(actual_micro_usd, 0) END), 0)
    INTO v_provider_daily_used
    FROM public.ai_budget_reservations
    WHERE tenant_id = _tenant_id
      AND provider_id = _provider_id
      AND status IN ('reserved', 'settled')
      AND created_at >= date_trunc('day', now());

    IF v_provider_daily_used + _estimated_micro_usd > v_provider_cap THEN
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'provider_cap',
        'remaining_micro_usd', GREATEST(v_provider_cap - v_provider_daily_used, 0)
      );
    END IF;
  END IF;

  INSERT INTO public.ai_budget_reservations (
    tenant_id, user_id, provider_id, model_id, feature, idempotency_key,
    estimated_micro_usd, reserved_micro_usd, unsettled_micro_usd, status, expires_at
  ) VALUES (
    _tenant_id, _user_id, _provider_id, _model_id, _feature, _idempotency_key,
    _estimated_micro_usd, _estimated_micro_usd, _estimated_micro_usd, 'reserved',
    now() + make_interval(secs => GREATEST(COALESCE(_ttl_seconds, 120), 10))
  )
  RETURNING id INTO v_new_id;

  INSERT INTO public.ai_budget_ledger (
    tenant_id, user_id, reservation_id, provider_id, model_id, event_type, amount_micro_usd
  ) VALUES (
    _tenant_id, _user_id, v_new_id, _provider_id, _model_id, 'reserve', _estimated_micro_usd
  );

  RETURN jsonb_build_object(
    'allowed', true,
    'reservation_id', v_new_id,
    'reserved_micro_usd', _estimated_micro_usd,
    'remaining_micro_usd', GREATEST(v_tenant_daily_used + _estimated_micro_usd, 0)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.ai_settle_budget(
  _tenant_id uuid,
  _reservation_id uuid,
  _actual_micro_usd bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_res public.ai_budget_reservations%ROWTYPE;
  v_policy public.ai_budget_policies%ROWTYPE;
  v_final_micro_usd bigint;
BEGIN
  IF _actual_micro_usd < 0 THEN
    RAISE EXCEPTION 'invalid_actual_cost';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':ai_budget'));

  SELECT * INTO v_res
  FROM public.ai_budget_reservations
  WHERE id = _reservation_id AND tenant_id = _tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reservation_not_found';
  END IF;

  IF auth.uid() IS NOT NULL AND v_res.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden_user_spoof';
  END IF;

  -- Idempotent settlement: never double-charge on duplicate callbacks
  IF v_res.status = 'settled' THEN
    RETURN jsonb_build_object(
      'settled', true,
      'actual_micro_usd', v_res.actual_micro_usd,
      'idempotent_replay', true
    );
  END IF;

  SELECT * INTO v_policy FROM public.ai_budget_policies WHERE tenant_id = _tenant_id;
  v_final_micro_usd := _actual_micro_usd;

  IF _actual_micro_usd > v_res.reserved_micro_usd AND COALESCE(v_policy.overrun_policy, 'reject_excess') = 'cap_at_remaining' THEN
    v_final_micro_usd := v_res.reserved_micro_usd;
  END IF;

  UPDATE public.ai_budget_reservations
  SET status = 'settled',
      actual_micro_usd = v_final_micro_usd,
      unsettled_micro_usd = 0,
      settled_at = now()
  WHERE id = v_res.id;

  INSERT INTO public.ai_budget_ledger (
    tenant_id, user_id, reservation_id, provider_id, model_id, event_type, amount_micro_usd
  ) VALUES (
    _tenant_id, v_res.user_id, v_res.id, v_res.provider_id, v_res.model_id, 'settle', v_final_micro_usd
  );

  RETURN jsonb_build_object(
    'settled', true,
    'actual_micro_usd', v_final_micro_usd,
    'idempotent_replay', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.ai_release_budget(
  _tenant_id uuid,
  _reservation_id uuid,
  _reason text DEFAULT 'released'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_res public.ai_budget_reservations%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':ai_budget'));

  SELECT * INTO v_res
  FROM public.ai_budget_reservations
  WHERE id = _reservation_id AND tenant_id = _tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reservation_not_found';
  END IF;

  IF auth.uid() IS NOT NULL AND v_res.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden_user_spoof';
  END IF;

  IF v_res.status IN ('released', 'settled', 'expired') THEN
    RETURN jsonb_build_object('released', true, 'idempotent_replay', true);
  END IF;

  UPDATE public.ai_budget_reservations
  SET status = 'released',
      actual_micro_usd = 0,
      unsettled_micro_usd = 0,
      settled_at = now()
  WHERE id = v_res.id;

  INSERT INTO public.ai_budget_ledger (
    tenant_id, user_id, reservation_id, provider_id, model_id, event_type, amount_micro_usd
  ) VALUES (
    _tenant_id, v_res.user_id, v_res.id, v_res.provider_id, v_res.model_id, 'release', -v_res.reserved_micro_usd
  );

  RETURN jsonb_build_object('released', true, 'idempotent_replay', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.ai_reserve_budget(uuid, uuid, text, text, text, text, bigint, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_settle_budget(uuid, uuid, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_release_budget(uuid, uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.ai_reserve_budget(uuid, uuid, text, text, text, text, bigint, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_settle_budget(uuid, uuid, bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_release_budget(uuid, uuid, text) TO authenticated, service_role;
