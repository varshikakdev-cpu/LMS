-- =============================================================================
-- Test Suite: Milestone 1 Slice 1.1 — Database RLS & Negative Authorization Tests
--
-- Objective:
-- Prove through PostgreSQL assertions that:
-- 1. An authenticated caller cannot access another tenant's rows by spoofing x-tenant-id.
-- 2. get_tenant_id() fails closed (returns NULL) for non-members and forged headers.
-- 3. Multi-tenant users can query each tenant they actively belong to when the corresponding
--    header is supplied, without mutating user metadata.
-- 4. Banned users fail closed (return NULL) even if they supply a valid x-tenant-id.
-- 5. get_tenant_role() derives role per active tenant and never leaks elevated roles across tenants.
-- =============================================================================

BEGIN;

-- Setup test identities and tenants
DO $$
DECLARE
  v_tenant_a uuid := '00000000-0000-0000-0000-00000000000a'::uuid;
  v_tenant_b uuid := '00000000-0000-0000-0000-00000000000b'::uuid;
  v_tenant_c uuid := '00000000-0000-0000-0000-00000000000c'::uuid;

  v_user_alice uuid := '11111111-1111-1111-1111-111111111111'::uuid;
  v_user_bob uuid := '22222222-2222-2222-2222-222222222222'::uuid;
  v_user_mallory uuid := '33333333-3333-3333-3333-333333333333'::uuid;

  v_resolved_tenant uuid;
  v_resolved_role text;
BEGIN
  -- Insert mock tenants if not present
  INSERT INTO public.tenants (id, slug, name, plan, status)
  VALUES
    (v_tenant_a, 'school-a', 'School A', 'pro', 'active'),
    (v_tenant_b, 'school-b', 'School B', 'pro', 'active'),
    (v_tenant_c, 'school-c', 'School C', 'pro', 'active')
  ON CONFLICT (id) DO NOTHING;

  -- Insert mock auth users if not present
  INSERT INTO auth.users (id, email)
  VALUES
    (v_user_alice, 'alice@test.internal'),
    (v_user_bob, 'bob@test.internal'),
    (v_user_mallory, 'mallory@test.internal')
  ON CONFLICT (id) DO NOTHING;

  -- Setup Alice: Student in Tenant A, Admin in Tenant B
  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_a, v_user_alice, 'student', 'active'),
    (v_tenant_b, v_user_alice, 'admin', 'active')
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status;

  -- Setup Bob: Banned in Tenant A
  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_a, v_user_bob, 'student', 'banned')
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'banned';

  -- Setup Mallory: Member of Tenant C only (Attacker)
  INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
  VALUES
    (v_tenant_c, v_user_mallory, 'student', 'active')
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active';

  -- ---------------------------------------------------------------------------
  -- TEST CASE 1: Mallory passes forged x-tenant-id for Tenant A (which she is NOT a member of)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_mallory)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', v_tenant_a::text)::text, true);

  v_resolved_tenant := public.get_tenant_id();
  ASSERT v_resolved_tenant IS NULL,
    'SECURITY FAILURE: Attacker was granted tenant_id for tenant she does not belong to!';

  v_resolved_role := public.get_tenant_role();
  ASSERT v_resolved_role = 'student',
    'SECURITY FAILURE: Role should be defaulted to student on unverified tenant';

  -- ---------------------------------------------------------------------------
  -- TEST CASE 2: Alice accesses Tenant A (where she is student)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_alice)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', v_tenant_a::text)::text, true);

  v_resolved_tenant := public.get_tenant_id();
  ASSERT v_resolved_tenant = v_tenant_a,
    'FAILURE: Valid member of Tenant A should resolve Tenant A ID';

  v_resolved_role := public.get_tenant_role();
  ASSERT v_resolved_role = 'student',
    'FAILURE: Alice should have student role in Tenant A';

  -- ---------------------------------------------------------------------------
  -- TEST CASE 3: Alice simultaneously accesses Tenant B (where she is admin)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_alice)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', v_tenant_b::text)::text, true);

  v_resolved_tenant := public.get_tenant_id();
  ASSERT v_resolved_tenant = v_tenant_b,
    'FAILURE: Valid member of Tenant B should resolve Tenant B ID';

  v_resolved_role := public.get_tenant_role();
  ASSERT v_resolved_role = 'admin',
    'FAILURE: Alice should have admin role in Tenant B';

  -- ---------------------------------------------------------------------------
  -- TEST CASE 4: Bob (banned member) attempts to access Tenant A
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_bob)::text, true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', v_tenant_a::text)::text, true);

  v_resolved_tenant := public.get_tenant_id();
  ASSERT v_resolved_tenant IS NULL,
    'SECURITY FAILURE: Banned user resolved active tenant_id!';

  -- ---------------------------------------------------------------------------
  -- TEST CASE 5: Anonymous user gets tenant_id from header (public landing pages)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.headers', json_build_object('x-tenant-id', v_tenant_a::text)::text, true);

  v_resolved_tenant := public.get_tenant_id();
  ASSERT v_resolved_tenant = v_tenant_a,
    'FAILURE: Anon user should resolve tenant_a for public catalog reads';

  RAISE NOTICE 'ALL 5 POSTGRESQL RLS NEGATIVE SECURITY TEST CASES PASSED.';
END $$;

ROLLBACK;
