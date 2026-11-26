-- ============================================================================
-- M6.5: Enterprise AI Governance, Tenant Policies, Budgets & Audit Controls
-- ============================================================================

-- 1. Institution-level AI governance policies (conservative defaults)
CREATE TABLE IF NOT EXISTS public.tenant_ai_governance_policies (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  ai_tutor_enabled boolean NOT NULL DEFAULT true,
  emergency_stop boolean NOT NULL DEFAULT false,
  allowed_modes text[] NOT NULL DEFAULT ARRAY[
    'tutor_assistance',
    'coding_guidance',
    'assessment_feedback',
    'course_discovery'
  ]::text[],
  allowed_providers text[] NOT NULL DEFAULT ARRAY[]::text[],
  allowed_models text[] NOT NULL DEFAULT ARRAY[]::text[],
  allowed_source_types text[] NOT NULL DEFAULT ARRAY[
    'lesson',
    'exercise',
    'study_guide'
  ]::text[],
  academic_integrity_mode text NOT NULL DEFAULT 'strict'
    CHECK (academic_integrity_mode IN ('strict', 'standard')),
  minor_safe_mode boolean NOT NULL DEFAULT true,
  retention_policy text NOT NULL DEFAULT 'ephemeral_until_approved'
    CHECK (retention_policy IN ('ephemeral_until_approved', 'session_only', 'approved_90d')),
  per_user_monthly_cap_micro_usd bigint NOT NULL DEFAULT 5000000
    CHECK (per_user_monthly_cap_micro_usd >= 0),
  course_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Immutable governance audit trail (redacted, no secrets or private Tutor text)
CREATE TABLE IF NOT EXISTS public.ai_governance_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target_resource text NOT NULL,
  before_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  correlation_id text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied', 'error')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_gov_audit_tenant_created
  ON public.ai_governance_audit_events (tenant_id, created_at DESC);

-- 3. Extend M6.3 budget reservations & ledger with simulation/mode/course attribution
ALTER TABLE public.ai_budget_reservations
  ADD COLUMN IF NOT EXISTS is_simulated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mode text,
  ADD COLUMN IF NOT EXISTS course_id integer;

ALTER TABLE public.ai_budget_ledger
  ADD COLUMN IF NOT EXISTS is_simulated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mode text,
  ADD COLUMN IF NOT EXISTS course_id integer;

CREATE INDEX IF NOT EXISTS idx_ai_budget_res_tenant_sim_created
  ON public.ai_budget_reservations (tenant_id, is_simulated, created_at DESC);

-- 4. Enable RLS
ALTER TABLE public.tenant_ai_governance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_governance_audit_events ENABLE ROW LEVEL SECURITY;

-- Policies for tenant_ai_governance_policies
DROP POLICY IF EXISTS "Tenant members view own ai governance policy" ON public.tenant_ai_governance_policies;
CREATE POLICY "Tenant members view own ai governance policy"
  ON public.tenant_ai_governance_policies
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = tenant_ai_governance_policies.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
    )
  );

DROP POLICY IF EXISTS "Tenant admins manage own ai governance policy" ON public.tenant_ai_governance_policies;
CREATE POLICY "Tenant admins manage own ai governance policy"
  ON public.tenant_ai_governance_policies
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = tenant_ai_governance_policies.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = tenant_ai_governance_policies.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- Policies for ai_governance_audit_events (tenant admin SELECT only; writes via RPC/service_role)
DROP POLICY IF EXISTS "Tenant admins view own ai governance audit events" ON public.ai_governance_audit_events;
CREATE POLICY "Tenant admins view own ai governance audit events"
  ON public.ai_governance_audit_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = ai_governance_audit_events.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- 5. SECURITY DEFINER audit logging helper
CREATE OR REPLACE FUNCTION public.log_ai_governance_event(
  _tenant_id uuid,
  _actor_id uuid,
  _actor_role text,
  _action text,
  _target_resource text,
  _before_state jsonb,
  _after_state jsonb,
  _correlation_id text,
  _outcome text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.ai_governance_audit_events (
    tenant_id, actor_id, actor_role, action, target_resource,
    before_state, after_state, correlation_id, outcome
  ) VALUES (
    _tenant_id, _actor_id, _actor_role, _action, _target_resource,
    COALESCE(_before_state, '{}'::jsonb), COALESCE(_after_state, '{}'::jsonb),
    _correlation_id, _outcome
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_ai_governance_event(uuid, uuid, text, text, text, jsonb, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_ai_governance_event(uuid, uuid, text, text, text, jsonb, jsonb, text, text) TO authenticated, service_role;

-- 6. Enhance ai_reserve_budget to enforce emergency_stop + per_user_monthly_cap_micro_usd
CREATE OR REPLACE FUNCTION public.ai_reserve_budget(
  _tenant_id uuid,
  _user_id uuid,
  _provider_id text,
  _model_id text,
  _feature text,
  _idempotency_key text,
  _estimated_micro_usd bigint,
  _ttl_seconds integer DEFAULT 120
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.ai_budget_reservations%ROWTYPE;
  v_policy public.ai_budget_policies%ROWTYPE;
  v_gov public.tenant_ai_governance_policies%ROWTYPE;
  v_user_daily_used bigint := 0;
  v_user_monthly_used bigint := 0;
  v_tenant_daily_used bigint := 0;
  v_tenant_monthly_used bigint := 0;
  v_provider_daily_used bigint := 0;
  v_provider_cap bigint := NULL;
  v_res_id uuid;
  v_day_start timestamptz := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_remaining bigint := 0;
BEGIN
  IF _estimated_micro_usd < 0 THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'invalid_amount');
  END IF;

  IF auth.uid() IS NOT NULL AND auth.uid() <> _user_id THEN
    RAISE EXCEPTION 'Unauthorized budget reservation actor';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':ai_budget'));

  SELECT * INTO v_gov
  FROM public.tenant_ai_governance_policies
  WHERE tenant_id = _tenant_id;

  IF FOUND AND (v_gov.emergency_stop OR NOT v_gov.ai_tutor_enabled) THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'emergency_stop', 'remaining_micro_usd', 0);
  END IF;

  -- Expire stale reservations
  UPDATE public.ai_budget_reservations
  SET status = 'expired', unsettled_micro_usd = 0
  WHERE tenant_id = _tenant_id
    AND status = 'reserved'
    AND expires_at < now();

  -- Idempotency check
  SELECT * INTO v_existing
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id AND idempotency_key = _idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', true,
      'reservation_id', v_existing.id,
      'reserved_micro_usd', v_existing.reserved_micro_usd,
      'idempotent_replay', true
    );
  END IF;

  -- Ensure policy row exists with conservative defaults
  INSERT INTO public.ai_budget_policies (tenant_id)
  VALUES (_tenant_id)
  ON CONFLICT (tenant_id) DO NOTHING;

  SELECT * INTO v_policy
  FROM public.ai_budget_policies
  WHERE tenant_id = _tenant_id;

  SELECT COALESCE(SUM(
    CASE WHEN status = 'settled' THEN COALESCE(actual_micro_usd, 0)
         WHEN status = 'reserved' AND expires_at >= now() THEN reserved_micro_usd
         ELSE 0 END
  ), 0) INTO v_user_daily_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id AND user_id = _user_id AND created_at >= v_day_start;

  IF v_user_daily_used + _estimated_micro_usd > v_policy.per_user_daily_cap_micro_usd THEN
    INSERT INTO public.ai_budget_ledger (tenant_id, user_id, provider_id, model_id, event_type, amount_micro_usd)
    VALUES (_tenant_id, _user_id, _provider_id, _model_id, 'overrun_reject', _estimated_micro_usd);
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'user_daily_cap',
      'remaining_micro_usd', GREATEST(0, v_policy.per_user_daily_cap_micro_usd - v_user_daily_used)
    );
  END IF;

  IF v_gov.tenant_id IS NOT NULL THEN
    SELECT COALESCE(SUM(
      CASE WHEN status = 'settled' THEN COALESCE(actual_micro_usd, 0)
           WHEN status = 'reserved' AND expires_at >= now() THEN reserved_micro_usd
           ELSE 0 END
    ), 0) INTO v_user_monthly_used
    FROM public.ai_budget_reservations
    WHERE tenant_id = _tenant_id AND user_id = _user_id AND created_at >= v_month_start;

    IF v_user_monthly_used + _estimated_micro_usd > v_gov.per_user_monthly_cap_micro_usd THEN
      INSERT INTO public.ai_budget_ledger (tenant_id, user_id, provider_id, model_id, event_type, amount_micro_usd)
      VALUES (_tenant_id, _user_id, _provider_id, _model_id, 'overrun_reject', _estimated_micro_usd);
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'user_monthly_cap',
        'remaining_micro_usd', GREATEST(0, v_gov.per_user_monthly_cap_micro_usd - v_user_monthly_used)
      );
    END IF;
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN status = 'settled' THEN COALESCE(actual_micro_usd, 0)
         WHEN status = 'reserved' AND expires_at >= now() THEN reserved_micro_usd
         ELSE 0 END
  ), 0) INTO v_tenant_daily_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id AND created_at >= v_day_start;

  IF v_tenant_daily_used + _estimated_micro_usd > v_policy.tenant_daily_cap_micro_usd THEN
    INSERT INTO public.ai_budget_ledger (tenant_id, user_id, provider_id, model_id, event_type, amount_micro_usd)
    VALUES (_tenant_id, _user_id, _provider_id, _model_id, 'overrun_reject', _estimated_micro_usd);
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'tenant_daily_cap',
      'remaining_micro_usd', GREATEST(0, v_policy.tenant_daily_cap_micro_usd - v_tenant_daily_used)
    );
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN status = 'settled' THEN COALESCE(actual_micro_usd, 0)
         WHEN status = 'reserved' AND expires_at >= now() THEN reserved_micro_usd
         ELSE 0 END
  ), 0) INTO v_tenant_monthly_used
  FROM public.ai_budget_reservations
  WHERE tenant_id = _tenant_id AND created_at >= v_month_start;

  IF v_tenant_monthly_used + _estimated_micro_usd > v_policy.tenant_monthly_cap_micro_usd THEN
    INSERT INTO public.ai_budget_ledger (tenant_id, user_id, provider_id, model_id, event_type, amount_micro_usd)
    VALUES (_tenant_id, _user_id, _provider_id, _model_id, 'overrun_reject', _estimated_micro_usd);
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'tenant_monthly_cap',
      'remaining_micro_usd', GREATEST(0, v_policy.tenant_monthly_cap_micro_usd - v_tenant_monthly_used)
    );
  END IF;

  IF v_policy.provider_caps_micro_usd ? _provider_id THEN
    v_provider_cap := (v_policy.provider_caps_micro_usd ->> _provider_id)::bigint;
    SELECT COALESCE(SUM(
      CASE WHEN status = 'settled' THEN COALESCE(actual_micro_usd, 0)
           WHEN status = 'reserved' AND expires_at >= now() THEN reserved_micro_usd
           ELSE 0 END
    ), 0) INTO v_provider_daily_used
    FROM public.ai_budget_reservations
    WHERE tenant_id = _tenant_id AND provider_id = _provider_id AND created_at >= v_day_start;

    IF v_provider_daily_used + _estimated_micro_usd > v_provider_cap THEN
      INSERT INTO public.ai_budget_ledger (tenant_id, user_id, provider_id, model_id, event_type, amount_micro_usd)
      VALUES (_tenant_id, _user_id, _provider_id, _model_id, 'overrun_reject', _estimated_micro_usd);
      RETURN jsonb_build_object(
        'allowed', false,
        'reason', 'provider_cap',
        'remaining_micro_usd', GREATEST(0, v_provider_cap - v_provider_daily_used)
      );
    END IF;
  END IF;

  INSERT INTO public.ai_budget_reservations (
    tenant_id, user_id, provider_id, model_id, feature,
    idempotency_key, estimated_micro_usd, reserved_micro_usd,
    unsettled_micro_usd, status, expires_at
  ) VALUES (
    _tenant_id, _user_id, _provider_id, _model_id, _feature,
    _idempotency_key, _estimated_micro_usd, _estimated_micro_usd,
    _estimated_micro_usd, 'reserved', now() + make_interval(secs => GREATEST(10, _ttl_seconds))
  ) RETURNING id INTO v_res_id;

  INSERT INTO public.ai_budget_ledger (
    tenant_id, user_id, reservation_id, provider_id, model_id, event_type, amount_micro_usd
  ) VALUES (
    _tenant_id, _user_id, v_res_id, _provider_id, _model_id, 'reserve', _estimated_micro_usd
  );

  v_remaining := LEAST(
    v_policy.per_user_daily_cap_micro_usd - (v_user_daily_used + _estimated_micro_usd),
    v_policy.tenant_daily_cap_micro_usd - (v_tenant_daily_used + _estimated_micro_usd),
    v_policy.tenant_monthly_cap_micro_usd - (v_tenant_monthly_used + _estimated_micro_usd)
  );

  RETURN jsonb_build_object(
    'allowed', true,
    'reservation_id', v_res_id,
    'reserved_micro_usd', _estimated_micro_usd,
    'remaining_micro_usd', GREATEST(0, v_remaining),
    'idempotent_replay', false
  );
END;
$$;
