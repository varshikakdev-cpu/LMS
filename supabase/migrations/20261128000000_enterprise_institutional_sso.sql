-- Migration: 20261128000000_enterprise_institutional_sso.sql
-- Description: Institutional SSO, SAML 2.0 & OIDC Federation Registry
-- Milestone 5 Slice 5.3

CREATE TABLE IF NOT EXISTS public.tenant_sso_providers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    provider_id TEXT, -- External / Supabase SSO Provider ID
    provider_name TEXT NOT NULL,
    protocol_type TEXT NOT NULL DEFAULT 'saml' CHECK (protocol_type IN ('saml', 'oidc')),
    issuer TEXT NOT NULL, -- EntityID or Issuer URL
    metadata_url TEXT,
    metadata_xml TEXT,
    email_domains TEXT[] NOT NULL DEFAULT '{}',
    attribute_mapping JSONB NOT NULL DEFAULT '{"email": "email", "firstName": "first_name", "lastName": "last_name"}'::jsonb,
    provisioning_policy TEXT NOT NULL DEFAULT 'invitation_only' CHECK (provisioning_policy IN ('invitation_only', 'jit_student')),
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'pending_approval', 'active', 'disabled', 'failed', 'removed')),
    failure_reason TEXT,
    last_verified_at TIMESTAMPTZ,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Indexing for fast tenant lookup & status checks
CREATE INDEX IF NOT EXISTS idx_tenant_sso_tenant_id ON public.tenant_sso_providers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_sso_status ON public.tenant_sso_providers(status);
CREATE INDEX IF NOT EXISTS idx_tenant_sso_email_domains ON public.tenant_sso_providers USING GIN (email_domains);

-- Ensure an issuer is not registered multiple times per tenant unless removed
CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_sso_unique_issuer_per_tenant 
ON public.tenant_sso_providers (tenant_id, lower(issuer)) 
WHERE status != 'removed';

-- Enable Row Level Security
ALTER TABLE public.tenant_sso_providers ENABLE ROW LEVEL SECURITY;

-- Policy 1: Tenant Admins can view SSO providers for their own institution
CREATE POLICY "tenant_admins_view_own_sso"
ON public.tenant_sso_providers
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.tenant_sso_providers.tenant_id
          AND tu.user_id = auth.uid()
          AND tu.role = 'admin'
          AND tu.status = 'active'
    )
    OR
    EXISTS (
        SELECT 1 FROM public.super_admins sa
        WHERE sa.user_id = auth.uid()
    )
);

-- Policy 2: Tenant Admins can submit an SSO request for their institution (must start in 'requested' status)
CREATE POLICY "tenant_admins_request_sso"
ON public.tenant_sso_providers
FOR INSERT
TO authenticated
WITH CHECK (
    status = 'requested'
    AND
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.tenant_sso_providers.tenant_id
          AND tu.user_id = auth.uid()
          AND tu.role = 'admin'
          AND tu.status = 'active'
    )
);

-- Policy 3: Super Admins hold full management privileges over SSO configurations
CREATE POLICY "super_admins_manage_sso"
ON public.tenant_sso_providers
FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.super_admins sa
        WHERE sa.user_id = auth.uid()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.super_admins sa
        WHERE sa.user_id = auth.uid()
    )
);

-- Policy 4: Public / anonymous users can read active provider discovery info (metadata stripped)
-- Note: A dedicated RPC or service function handles public login discovery safely.
