-- ============================================================================
-- Migration: 20261125000000_enterprise_custom_domains_and_routing.sql
-- Description: Milestone 5 Slice 5.2 — Enterprise Custom Domains, Cloudflare
--              for SaaS Registry, SSL Lifecycle Tracking, and Trusted Routing
-- ============================================================================

-- 1. Create tenant_domains registry
CREATE TABLE IF NOT EXISTS public.tenant_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  hostname text NOT NULL,
  domain_type text NOT NULL DEFAULT 'custom' CHECK (domain_type IN ('custom', 'subdomain')),
  provider text NOT NULL DEFAULT 'cloudflare_saas' CHECK (provider IN ('cloudflare_saas', 'mock')),
  provider_custom_hostname_id text,
  
  -- Granular verification states
  ownership_status text NOT NULL DEFAULT 'pending'
    CHECK (ownership_status IN ('pending', 'verified', 'failed')),
  dns_status text NOT NULL DEFAULT 'pending'
    CHECK (dns_status IN ('pending', 'verified', 'failed')),
  ssl_status text NOT NULL DEFAULT 'pending_validation'
    CHECK (ssl_status IN ('pending_validation', 'initializing', 'active', 'failed', 'expired')),
  
  -- Overall lifecycle state machine
  status text NOT NULL DEFAULT 'requested'
    CHECK (
      status IN (
        'requested',
        'pending_ownership',
        'pending_dns',
        'pending_certificate',
        'ready',
        'active',
        'failed',
        'suspended',
        'removing',
        'removed'
      )
    ),
  
  is_primary boolean NOT NULL DEFAULT false,
  verification_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_reason text,
  
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz
);

COMMENT ON TABLE public.tenant_domains IS 'Enterprise custom domain registry tracking ownership verification, SSL status, and routing';

-- 2. Performance & Unique Constraint Indexes
-- Prevent two institutions from claiming the same hostname simultaneously (unless removed)
CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_domains_hostname_unique
  ON public.tenant_domains (lower(hostname))
  WHERE status != 'removed';

CREATE INDEX IF NOT EXISTS idx_tenant_domains_tenant
  ON public.tenant_domains (tenant_id);

CREATE INDEX IF NOT EXISTS idx_tenant_domains_status
  ON public.tenant_domains (status);

CREATE INDEX IF NOT EXISTS idx_tenant_domains_active_lookup
  ON public.tenant_domains (lower(hostname), tenant_id)
  WHERE status = 'active';

-- Only one primary domain per tenant
CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_domains_primary_per_tenant
  ON public.tenant_domains (tenant_id)
  WHERE is_primary = true AND status != 'removed';

-- 3. Enable Row-Level Security
ALTER TABLE public.tenant_domains ENABLE ROW LEVEL SECURITY;

-- Admins can view/manage custom domains for their own tenant
DROP POLICY IF EXISTS "tenant_admins_manage_own_domains" ON public.tenant_domains;
CREATE POLICY "tenant_admins_manage_own_domains"
  ON public.tenant_domains
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_domains.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.super_admins
      WHERE super_admins.user_id = auth.uid()
    )
  );

-- Service role full access
DROP POLICY IF EXISTS "service_role_manage_tenant_domains" ON public.tenant_domains;
CREATE POLICY "service_role_manage_tenant_domains"
  ON public.tenant_domains
  FOR ALL
  USING (auth.role() = 'service_role');

-- 4. Sync trigger between tenant_domains and tenants.domain
CREATE OR REPLACE FUNCTION public.sync_tenant_primary_domain()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  -- When a domain becomes active and primary, sync to tenants.domain
  IF (NEW.status = 'active' AND NEW.is_primary = true) THEN
    -- Demote other primary domains for this tenant
    UPDATE public.tenant_domains
    SET is_primary = false, updated_at = now()
    WHERE tenant_id = NEW.tenant_id AND id != NEW.id AND is_primary = true;

    UPDATE public.tenants
    SET domain = lower(NEW.hostname), updated_at = now()
    WHERE id = NEW.tenant_id;
  END IF;

  -- When an active primary domain is suspended, removed or demoted
  IF (OLD.is_primary = true AND (NEW.is_primary = false OR NEW.status IN ('suspended', 'removed', 'removing', 'failed'))) THEN
    -- Check if another active domain exists for this tenant
    UPDATE public.tenants
    SET domain = (
      SELECT lower(hostname) FROM public.tenant_domains
      WHERE tenant_id = NEW.tenant_id AND status = 'active' AND id != NEW.id
      ORDER BY is_primary DESC, created_at ASC
      LIMIT 1
    ),
    updated_at = now()
    WHERE id = NEW.tenant_id;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_tenant_primary_domain ON public.tenant_domains;
CREATE TRIGGER trg_sync_tenant_primary_domain
  BEFORE UPDATE ON public.tenant_domains
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_tenant_primary_domain();
