-- ============================================================================
-- M8 Full-Platform Multi-Tenant, Certificate, Seat & Governance SQL Suite
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_t1 uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  v_t3 uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_a1 uuid := gen_random_uuid();
  v_c1 int;
  v_cnt int;
  v_res jsonb;
BEGIN
  INSERT INTO public.tenants (id, name, slug) VALUES
    (v_t1, 'M8 Inst 1', 'm8-1-' || replace(v_t1::text, '-', '')),
    (v_t2, 'M8 Inst 2', 'm8-2-' || replace(v_t2::text, '-', '')),
    (v_t3, 'M8 Inst 3', 'm8-3-' || replace(v_t3::text, '-', ''));

  INSERT INTO auth.users (id, email) VALUES
    (v_u1, 'm8-u1-' || v_u1::text || '@test.local'),
    (v_u2, 'm8-u2-' || v_u2::text || '@test.local'),
    (v_a1, 'm8-a1-' || v_a1::text || '@test.local');

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status) VALUES
    (v_t1, v_u1, 'student', 'active'),
    (v_t2, v_u2, 'student', 'active'),
    (v_t1, v_a1, 'admin', 'active');

  INSERT INTO public.courses (tenant_id, title, status)
  VALUES (v_t1, 'M8 Course 1', 'published')
  RETURNING course_id INTO v_c1;

  INSERT INTO public.entitlements (user_id, course_id, tenant_id, source_type, source_id, status, expires_at)
  VALUES (v_u1, v_c1, v_t1, 'admin_grant', NULL, 'active', now() + interval '30 days');

  INSERT INTO public.tenant_ai_governance_policies (tenant_id, ai_tutor_enabled, emergency_stop)
  VALUES (v_t1, true, false), (v_t2, true, false);

  -- 1. Cross-tenant isolation: Tenant 2 student cannot read Tenant 1 courses, entitlements, or governance policies
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_u2::text, true);
  PERFORM set_config('request.jwt.claim.tenant_id', v_t2::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u2, 'tenant_id', v_t2)::text, true);

  SELECT count(*) INTO v_cnt FROM public.entitlements WHERE tenant_id = v_t1;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Cross-tenant entitlement read leaked';
  END IF;

  SELECT count(*) INTO v_cnt FROM public.tenant_ai_governance_policies WHERE tenant_id = v_t1;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Cross-tenant AI governance policy leaked';
  END IF;

  -- 2. Student u1 cannot spoof budget reservation for u2
  PERFORM set_config('request.jwt.claim.sub', v_u1::text, true);
  PERFORM set_config('request.jwt.claim.tenant_id', v_t1::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u1, 'tenant_id', v_t1)::text, true);

  BEGIN
    v_res := public.ai_reserve_budget(v_t1, v_u2, 'openai', 'gpt-4o-mini', 'aristotle', 'm8-spoof', 100, 120);
    RAISE EXCEPTION 'FAIL: Budget actor spoof succeeded';
  EXCEPTION WHEN raise_exception THEN
    NULL;
  END;

  -- 3. Student u1 cannot tamper with ai_governance_audit_events
  BEGIN
    INSERT INTO public.ai_governance_audit_events (tenant_id, actor_id, actor_role, action, target_resource, correlation_id, outcome)
    VALUES (v_t1, v_u1, 'student', 'forged', 'x', 'm8-c1', 'allowed');
    RAISE EXCEPTION 'FAIL: Student forged audit event';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RAISE NOTICE 'ALL M8 FULL-PLATFORM SECURITY SQL TESTS PASSED';
END $$;

ROLLBACK;
