-- Migration: 20261120210000_verifiable_credentials_hardening.sql
-- Description: Hardens Verifiable Credentials (Open Badges 3.0), multi-tenant issuer keys, credential status lists, and audit trails.

-- 1. Extend issuer_keys with tenant isolation and key lifecycle tracking
ALTER TABLE public.issuer_keys
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'active' CHECK (status IN ('active', 'rotated', 'revoked')),
  ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_issuer_keys_tenant ON public.issuer_keys(tenant_id);
CREATE INDEX IF NOT EXISTS idx_issuer_keys_status ON public.issuer_keys(status);

-- 2. Extend certificates with signing_key_id
ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS signing_key_id UUID REFERENCES public.issuer_keys(key_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS credential_status_id UUID;

CREATE INDEX IF NOT EXISTS idx_certificates_signing_key ON public.certificates(signing_key_id);

-- 3. Create credential_status_entries (W3C / 1EdTech Credential Status)
CREATE TABLE IF NOT EXISTS public.credential_status_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id UUID NOT NULL REFERENCES public.certificates(certificate_id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
  status VARCHAR(50) NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'suspended', 'revoked')),
  revocation_reason TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_credential_status_certificate UNIQUE (certificate_id)
);

CREATE INDEX IF NOT EXISTS idx_credential_status_cert ON public.credential_status_entries(certificate_id);
CREATE INDEX IF NOT EXISTS idx_credential_status_tenant ON public.credential_status_entries(tenant_id);
CREATE INDEX IF NOT EXISTS idx_credential_status_status ON public.credential_status_entries(status);

-- 4. Create credential_audit_events
CREATE TABLE IF NOT EXISTS public.credential_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id UUID REFERENCES public.certificates(certificate_id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id),
  event_type VARCHAR(50) NOT NULL CHECK (event_type IN ('issued', 'revoked', 'verified', 'key_rotated', 'tamper_detected')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credential_audit_cert ON public.credential_audit_events(certificate_id);
CREATE INDEX IF NOT EXISTS idx_credential_audit_tenant ON public.credential_audit_events(tenant_id);
CREATE INDEX IF NOT EXISTS idx_credential_audit_type ON public.credential_audit_events(event_type);
CREATE INDEX IF NOT EXISTS idx_credential_audit_created ON public.credential_audit_events(created_at);

-- 5. Enable Row Level Security
ALTER TABLE public.credential_status_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_status_entries FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credential_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_audit_events FORCE ROW LEVEL SECURITY;

-- 6. RLS Policies for credential_status_entries
-- Anyone can view status (required for public Open Badges 3.0 verification)
CREATE POLICY "public_view_credential_status" ON public.credential_status_entries
  FOR SELECT TO public
  USING (true);

-- Instructors and Admins can manage status for their school
CREATE POLICY "staff_manage_credential_status" ON public.credential_status_entries
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_status_entries.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

-- 7. RLS Policies for credential_audit_events
-- Staff can view audit logs for their school
CREATE POLICY "staff_view_credential_audit" ON public.credential_audit_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_audit_events.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

-- Insert policy for authenticated actors / services
CREATE POLICY "service_record_credential_audit" ON public.credential_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_audit_events.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

-- 8. Update issuer_keys RLS: Allow tenant instructors/admins to view and manage their tenant's keys
DROP POLICY IF EXISTS "tenant_staff_view_issuer_keys" ON public.issuer_keys;
CREATE POLICY "tenant_staff_view_issuer_keys" ON public.issuer_keys
  FOR SELECT TO authenticated
  USING (
    tenant_id IS NULL OR
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = issuer_keys.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

DROP POLICY IF EXISTS "tenant_staff_manage_issuer_keys" ON public.issuer_keys;
CREATE POLICY "tenant_staff_manage_issuer_keys" ON public.issuer_keys
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = issuer_keys.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
        AND tu.role::text = 'admin'
    )
  );
