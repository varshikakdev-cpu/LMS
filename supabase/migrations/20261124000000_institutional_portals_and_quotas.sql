-- ============================================================================
-- Migration: 20261124000000_institutional_portals_and_quotas.sql
-- Description: Milestone 5 Slice 5.1 — Institutional Portals, Seat Quotas,
--              Department Taxonomy, Audit Logging, and Hardened Multi-Tenant RLS
-- ============================================================================

-- 1. Extend tenants table with seat quota, organizational taxonomy, and profile/brand attributes
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS seat_quota integer NOT NULL DEFAULT 50 CHECK (seat_quota > 0),
  ADD COLUMN IF NOT EXISTS departments jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_step text NOT NULL DEFAULT 'completed'
    CHECK (onboarding_step IN ('profile', 'branding', 'departments', 'invitations', 'completed')),
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS brand_primary text
    CHECK (brand_primary IS NULL OR brand_primary ~* '^#[0-9a-f]{6}$'),
  ADD COLUMN IF NOT EXISTS brand_secondary text
    CHECK (brand_secondary IS NULL OR brand_secondary ~* '^#[0-9a-f]{6}$'),
  ADD COLUMN IF NOT EXISTS brand_font text DEFAULT 'Inter';

COMMENT ON COLUMN public.tenants.seat_quota IS 'Maximum permitted active members plus pending invitations for this institution';
COMMENT ON COLUMN public.tenants.departments IS 'JSON array of institutional departments/units: [{id, name, code, lead_email}]';
COMMENT ON COLUMN public.tenants.onboarding_step IS 'Current lifecycle stage of institutional setup';

-- 2. Create tenant_audit_logs table
CREATE TABLE IF NOT EXISTS public.tenant_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_audit_logs_tenant_created
  ON public.tenant_audit_logs(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_audit_logs_tenant_action
  ON public.tenant_audit_logs(tenant_id, action);

COMMENT ON TABLE public.tenant_audit_logs IS 'Immutable institutional audit events for governance, invitations, role and brand changes';

-- 3. Enable Row-Level Security on tenant_audit_logs
ALTER TABLE public.tenant_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tenant_admins_view_own_audit_logs" ON public.tenant_audit_logs;
CREATE POLICY "tenant_admins_view_own_audit_logs"
  ON public.tenant_audit_logs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_audit_logs.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.super_admins
      WHERE super_admins.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "service_role_manage_tenant_audit_logs" ON public.tenant_audit_logs;
CREATE POLICY "service_role_manage_tenant_audit_logs"
  ON public.tenant_audit_logs
  FOR ALL
  USING (auth.role() = 'service_role');

-- 4. Function to query seat utilization
CREATE OR REPLACE FUNCTION public.get_tenant_seat_utilization(p_tenant_id uuid)
RETURNS TABLE (
  active_seats bigint,
  invited_seats bigint,
  seat_quota integer,
  available_seats bigint,
  utilization_percent numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_quota integer;
  v_active bigint;
  v_invited bigint;
BEGIN
  SELECT t.seat_quota INTO v_quota
  FROM public.tenants t
  WHERE t.id = p_tenant_id;

  IF v_quota IS NULL OR v_quota <= 0 THEN
    v_quota := 50;
  END IF;

  SELECT count(*) INTO v_active
  FROM public.tenant_users tu
  WHERE tu.tenant_id = p_tenant_id AND tu.status = 'active';

  SELECT count(*) INTO v_invited
  FROM public.tenant_invitations ti
  WHERE ti.tenant_id = p_tenant_id AND ti.status = 'pending';

  RETURN QUERY SELECT
    v_active AS active_seats,
    v_invited AS invited_seats,
    v_quota AS seat_quota,
    GREATEST(0, (v_quota - (v_active + v_invited))) AS available_seats,
    ROUND(((v_active + v_invited)::numeric / GREATEST(v_quota, 1)::numeric) * 100, 1) AS utilization_percent;
END;
$$;

REVOKE ALL ON FUNCTION public.get_tenant_seat_utilization(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_tenant_seat_utilization(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_tenant_seat_utilization(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_tenant_seat_utilization(uuid) TO service_role;

-- 5. Trigger function to enforce seat quota
CREATE OR REPLACE FUNCTION public.enforce_tenant_seat_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_quota integer;
  v_active_count bigint;
  v_pending_count bigint;
  v_target_tenant_id uuid;
BEGIN
  v_target_tenant_id := NEW.tenant_id;

  -- Lock tenant row to serialize concurrent invitation/user operations
  SELECT seat_quota INTO v_quota
  FROM public.tenants
  WHERE id = v_target_tenant_id
  FOR UPDATE;

  IF v_quota IS NULL OR v_quota <= 0 THEN
    v_quota := 50;
  END IF;

  SELECT count(*) INTO v_active_count
  FROM public.tenant_users
  WHERE tenant_id = v_target_tenant_id AND status = 'active';

  SELECT count(*) INTO v_pending_count
  FROM public.tenant_invitations
  WHERE tenant_id = v_target_tenant_id AND status = 'pending';

  -- When inserting or reactivating a pending invitation
  IF TG_TABLE_NAME = 'tenant_invitations' THEN
    IF (TG_OP = 'INSERT' AND NEW.status = 'pending') OR
       (TG_OP = 'UPDATE' AND NEW.status = 'pending' AND (OLD.status IS NULL OR OLD.status != 'pending')) THEN
      IF (v_active_count + v_pending_count) >= v_quota THEN
        RAISE EXCEPTION 'tenant_seat_quota_exceeded: This institution has reached its seat quota of % seats.', v_quota
          USING ERRCODE = '54000';
      END IF;
    END IF;
  END IF;

  -- When inserting or activating a user
  IF TG_TABLE_NAME = 'tenant_users' THEN
    IF (TG_OP = 'INSERT' AND NEW.status = 'active') OR
       (TG_OP = 'UPDATE' AND NEW.status = 'active' AND (OLD.status IS NULL OR OLD.status != 'active')) THEN
      IF (v_active_count + v_pending_count) >= v_quota THEN
        RAISE EXCEPTION 'tenant_seat_quota_exceeded: This institution has reached its seat quota of % seats.', v_quota
          USING ERRCODE = '54000';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_tenant_seat_quota_invitations ON public.tenant_invitations;
CREATE TRIGGER trg_enforce_tenant_seat_quota_invitations
  BEFORE INSERT OR UPDATE OF status ON public.tenant_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_tenant_seat_quota();

DROP TRIGGER IF EXISTS trg_enforce_tenant_seat_quota_users ON public.tenant_users;
CREATE TRIGGER trg_enforce_tenant_seat_quota_users
  BEFORE INSERT OR UPDATE OF status ON public.tenant_users
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_tenant_seat_quota();

-- 6. Helper function to record audit events safely
CREATE OR REPLACE FUNCTION public.log_tenant_audit_event(
  _tenant_id uuid,
  _actor_id uuid,
  _actor_email text,
  _action text,
  _resource_type text,
  _resource_id text,
  _details jsonb DEFAULT '{}'::jsonb,
  _ip_address text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_log_id uuid;
BEGIN
  INSERT INTO public.tenant_audit_logs (
    tenant_id,
    actor_id,
    actor_email,
    action,
    resource_type,
    resource_id,
    details,
    ip_address
  ) VALUES (
    _tenant_id,
    _actor_id,
    _actor_email,
    _action,
    _resource_type,
    _resource_id,
    COALESCE(_details, '{}'::jsonb),
    _ip_address
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_tenant_audit_event(uuid, uuid, text, text, text, text, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.log_tenant_audit_event(uuid, uuid, text, text, text, text, jsonb, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.log_tenant_audit_event(uuid, uuid, text, text, text, text, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_tenant_audit_event(uuid, uuid, text, text, text, text, jsonb, text) TO service_role;
