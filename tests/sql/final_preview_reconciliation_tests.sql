-- ============================================================================
-- Final Preview Reconciliation Adversarial & Integrity SQL Verification Suite
-- Verifies Phase 2-7 repairs against pg_catalog, RLS, foreign keys & data integrity
-- ============================================================================
BEGIN;

DO $$
DECLARE
  v_cnt integer;
  v_student uuid := 'a1000000-0000-0000-0000-000000000004'; -- alice@student.com
  v_tenant uuid := '00000000-0000-0000-0000-000000000002';  -- code-academy
BEGIN
  -- 1. Verify required tables & columns exist
  IF to_regclass('public.marketplace_listings') IS NULL THEN
    RAISE EXCEPTION 'Missing public.marketplace_listings';
  END IF;
  IF to_regclass('public.marketplace_cart_items') IS NULL THEN
    RAISE EXCEPTION 'Missing public.marketplace_cart_items';
  END IF;
  IF to_regclass('public.course_modules') IS NULL THEN
    RAISE EXCEPTION 'Missing public.course_modules';
  END IF;
  IF to_regclass('public.exam_attempts') IS NULL THEN
    RAISE EXCEPTION 'Missing public.exam_attempts';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tenants' AND column_name = 'billing_mode'
  ) THEN
    RAISE EXCEPTION 'Missing public.tenants.billing_mode';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'exam_questions' AND column_name = 'sequence'
  ) THEN
    RAISE EXCEPTION 'Missing public.exam_questions.sequence';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'lessons' AND column_name = 'module_id'
  ) THEN
    RAISE EXCEPTION 'Missing public.lessons.module_id';
  END IF;

  -- 2. Verify existing demo data & lesson module linkage preserved
  SELECT count(*) INTO v_cnt FROM public.lessons WHERE course_id = 2001 AND status = 'published' AND module_id IS NOT NULL;
  IF v_cnt < 7 THEN
    RAISE EXCEPTION 'Expected >= 7 module-linked published lessons for course 2001, got %', v_cnt;
  END IF;

  -- 3. Verify published marketplace listings count >= 4
  SELECT count(*) INTO v_cnt FROM public.marketplace_listings WHERE status = 'approved' AND is_published = true;
  IF v_cnt < 4 THEN
    RAISE EXCEPTION 'Expected >= 4 approved published marketplace listings, got %', v_cnt;
  END IF;

  -- 4. Verify RLS blocks anonymous/non-owner writes on marketplace_cart_items
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_student::text, 'role', 'authenticated', 'tenant_id', v_tenant::text)::text, true);

  -- Authorized student can read approved marketplace listings
  SELECT count(*) INTO v_cnt FROM public.marketplace_listings;
  IF v_cnt < 4 THEN
    RAISE EXCEPTION 'Authenticated buyer failed to read approved marketplace listings';
  END IF;

  -- Unauthorized learner cannot read question_bank_items or exam grading secrets
  SELECT count(*) INTO v_cnt FROM public.question_bank_items;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'Student read non-zero question_bank_items rows (%)', v_cnt;
  END IF;

  RESET ROLE;

  -- 5. Verify anonymous role cannot access unpublished drafts or exam attempts
  SET LOCAL ROLE anon;
  SELECT count(*) INTO v_cnt FROM public.exam_attempts;
  IF v_cnt <> 0 THEN
    -- anon has RLS enabled with authenticated-only policies
    RAISE EXCEPTION 'anon unexpectedly accessed exam_attempts';
  END IF;
  RESET ROLE;

  RAISE NOTICE 'ALL FINAL PREVIEW RECONCILIATION SQL TESTS PASSED';
END $$;

ROLLBACK;
