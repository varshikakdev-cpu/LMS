-- ============================================================================
-- M9 Adversarial Payment Orchestration, Webhook & Ledger SQL Suite
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_t1 uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  v_buyer uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_order1 uuid;
  v_order2 uuid;
  v_res jsonb;
  v_cnt int;
BEGIN
  INSERT INTO public.tenants (id, name, slug) VALUES
    (v_t1, 'M9 Tenant 1', 'm9-1-' || replace(v_t1::text, '-', '')),
    (v_t2, 'M9 Tenant 2', 'm9-2-' || replace(v_t2::text, '-', ''));

  INSERT INTO auth.users (id, email) VALUES
    (v_buyer, 'm9-buyer-' || v_buyer::text || '@test.local'),
    (v_other, 'm9-other-' || v_other::text || '@test.local');

  INSERT INTO public.tenant_users (tenant_id, user_id, role, status) VALUES
    (v_t1, v_buyer, 'student', 'active'),
    (v_t2, v_other, 'admin', 'active');

  INSERT INTO public.payment_orchestration_orders (
    tenant_id, buyer_id, provider_id, environment_mode, status, currency,
    amount_minor_units, platform_commission_minor_units, seller_net_minor_units, idempotency_key
  ) VALUES (
    v_t1, v_buyer, 'razorpay', 'SIMULATED', 'CREATED', 'INR', 100000, 10000, 90000, 'm9-ord-1'
  ) RETURNING id INTO v_order1;

  INSERT INTO public.payment_orchestration_orders (
    tenant_id, buyer_id, provider_id, environment_mode, status, currency,
    amount_minor_units, idempotency_key
  ) VALUES (
    v_t1, v_buyer, 'razorpay', 'SIMULATED', 'CANCELLED', 'INR', 50000, 'm9-ord-2'
  ) RETURNING id INTO v_order2;

  -- 1. Legal capture transition creates balanced ledger entries
  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'PENDING_PROVIDER', 'evt-1', 0) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: PENDING_PROVIDER transition'; END IF;

  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'CAPTURED', 'evt-2', 0) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: CAPTURED transition'; END IF;

  SELECT count(*) INTO v_cnt FROM public.payment_ledger_entries WHERE order_id = v_order1;
  IF v_cnt <> 3 THEN RAISE EXCEPTION 'FAIL: Expected 3 ledger entries on capture, got %', v_cnt; END IF;

  -- 2. Stale capture on CANCELLED order rejected
  SELECT public.m9_transition_payment_order(v_t1, v_order2, 'CAPTURED', 'evt-stale', 0) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT FALSE OR (v_res->>'reason') <> 'illegal_state_transition' THEN
    RAISE EXCEPTION 'FAIL: Stale capture on CANCELLED order allowed: %', v_res;
  END IF;

  -- 3. Negative refund & over-refund rejected
  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'REFUNDED', 'evt-neg', -100) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'FAIL: Negative refund allowed'; END IF;

  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'REFUNDED', 'evt-over', 150000) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'FAIL: Over-refund allowed'; END IF;

  -- 4. Partial refund -> full refund works within captured bounds
  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'PARTIALLY_REFUNDED', 'evt-ref1', 40000) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: Partial refund failed'; END IF;

  SELECT public.m9_transition_payment_order(v_t1, v_order1, 'REFUNDED', 'evt-ref2', 60000) INTO v_res;
  IF (v_res->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: Remaining refund failed'; END IF;

  -- 5. Cross-tenant RLS & RPC execute revocation
  IF has_function_privilege('anon', 'public.m9_transition_payment_order(uuid, uuid, text, text, bigint)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.m9_transition_payment_order(uuid, uuid, text, text, bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated has EXECUTE on m9_transition_payment_order';
  END IF;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_other::text, true);
  SELECT count(*) INTO v_cnt FROM public.payment_orchestration_orders WHERE tenant_id = v_t1;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Cross-tenant order leak'; END IF;

  SELECT count(*) INTO v_cnt FROM public.payment_ledger_entries WHERE tenant_id = v_t1;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Cross-tenant ledger leak'; END IF;

  RAISE NOTICE 'ALL M9 ADVERSARIAL PAYMENT & LEDGER SQL TESTS PASSED';
END $$;

ROLLBACK;
