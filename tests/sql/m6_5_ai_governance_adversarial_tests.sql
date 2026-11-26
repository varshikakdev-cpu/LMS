-- ============================================================================
-- M6.5 Adversarial PostgreSQL RLS, Budget & Governance Tests
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_tenant_a uuid := gen_random_uuid();
  v_tenant_b uuid := gen_random_uuid();
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_admin_a uuid := gen_random_uuid();
  v_count int;
  v_res jsonb;
  v_res_id uuid;
BEGIN
  INSERT INTO public.tenants (id, name, slug) VALUES
    (v_tenant_a, 'Gov Tenant A', 'gov-a-' || replace(v_tenant_a::text, '-', '')),
    (v_tenant_b, 'Gov Tenant B', 'gov-b-' || replace(v_tenant_b::text, '-', ''));

  INSERT INTO auth.users (id, email) VALUES
    (v_user_a, 'student-a-' || v_user_a::text || '@test.local'),
    (v_user_b, 'student-b-' || v_user_b::text || '@test.local'),
    (v_admin_a, 'admin-a-' || v_admin_a::text || '@test.local');

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status) VALUES
    (v_tenant_a, v_user_a, 'student', 'active'),
    (v_tenant_b, v_user_b, 'student', 'active'),
    (v_tenant_a, v_admin_a, 'admin', 'active');

  INSERT INTO public.tenant_ai_governance_policies (tenant_id, ai_tutor_enabled, emergency_stop, per_user_monthly_cap_micro_usd)
  VALUES
    (v_tenant_a, true, false, 100000),
    (v_tenant_b, true, false, 100000);

  PERFORM public.log_ai_governance_event(
    v_tenant_b, v_user_b, 'admin', 'policy_updated', 'tenant:b', '{}'::jsonb, '{"ok":true}'::jsonb, 'corr-b', 'allowed'
  );

  -- 1. Cross-tenant RLS isolation: Admin A cannot read Tenant B policy or audit events
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_admin_a::text, true);

  SELECT count(*) INTO v_count FROM public.tenant_ai_governance_policies WHERE tenant_id = v_tenant_b;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Admin A read Tenant B AI governance policy';
  END IF;

  SELECT count(*) INTO v_count FROM public.ai_governance_audit_events WHERE tenant_id = v_tenant_b;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Admin A read Tenant B AI governance audit events';
  END IF;

  -- 2. Student A cannot mutate Tenant A AI governance policy
  PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
  BEGIN
    UPDATE public.tenant_ai_governance_policies SET emergency_stop = true WHERE tenant_id = v_tenant_a;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      RAISE EXCEPTION 'FAIL: Student mutated tenant_ai_governance_policies';
    END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- 3. Budget monthly cap & emergency stop enforcement via ai_reserve_budget
  RESET ROLE;
  SELECT public.ai_reserve_budget(v_tenant_a, v_user_a, 'openai', 'gpt-4o-mini', 'aristotle', 'm65-k1', 60000, 120) INTO v_res;
  IF COALESCE((v_res->>'allowed')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: Expected initial reservation to succeed, got %', v_res;
  END IF;
  v_res_id := (v_res->>'reservation_id')::uuid;

  -- Idempotent replay must not double reserve
  SELECT public.ai_reserve_budget(v_tenant_a, v_user_a, 'openai', 'gpt-4o-mini', 'aristotle', 'm65-k1', 60000, 120) INTO v_res;
  IF COALESCE((v_res->>'idempotent_replay')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: Expected idempotent_replay=true';
  END IF;

  -- Second reservation (60000) exceeds per_user_monthly_cap_micro_usd (100000)
  SELECT public.ai_reserve_budget(v_tenant_a, v_user_a, 'openai', 'gpt-4o-mini', 'aristotle', 'm65-k2', 60000, 120) INTO v_res;
  IF COALESCE((v_res->>'allowed')::boolean, true) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: Expected monthly cap overrun rejection, got %', v_res;
  END IF;

  -- Release first reservation
  PERFORM public.ai_release_budget(v_tenant_a, v_res_id, 'cancelled');

  -- Emergency stop blocks even tiny reservations
  UPDATE public.tenant_ai_governance_policies SET emergency_stop = true WHERE tenant_id = v_tenant_a;
  SELECT public.ai_reserve_budget(v_tenant_a, v_user_a, 'openai', 'gpt-4o-mini', 'aristotle', 'm65-k3', 1, 120) INTO v_res;
  IF COALESCE((v_res->>'allowed')::boolean, true) IS NOT FALSE OR (v_res->>'reason') <> 'emergency_stop' THEN
    RAISE EXCEPTION 'FAIL: Expected emergency_stop block, got %', v_res;
  END IF;

  RAISE NOTICE 'ALL M6.5 ADVERSARIAL GOVERNANCE & BUDGET TESTS PASSED';
END $$;

ROLLBACK;
