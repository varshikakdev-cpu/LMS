-- Migration: 20261129000000_enterprise_audit_and_siem.sql
-- Description: Centralized Enterprise Audit Logging, Immutability & SIEM Export
-- Milestone 5 Slice 5.4

-- 1. Canonical Enterprise Audit Events Table
CREATE TABLE IF NOT EXISTS public.enterprise_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    schema_version INTEGER NOT NULL DEFAULT 1,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('auth', 'identity', 'domain', 'course', 'assessment', 'credential', 'security', 'billing', 'admin')),
    action TEXT NOT NULL,
    actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT,
    actor_type TEXT NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user', 'admin', 'super_admin', 'system')),
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    outcome TEXT NOT NULL DEFAULT 'success' CHECK (outcome IN ('success', 'failure', 'denied')),
    reason TEXT,
    correlation_id TEXT,
    trace_id TEXT,
    source_component TEXT NOT NULL DEFAULT 'web',
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address TEXT,
    user_agent TEXT,
    integrity_hash TEXT NOT NULL,
    previous_hash TEXT,
    sequence_number BIGSERIAL,
    classification TEXT NOT NULL DEFAULT 'confidential' CHECK (classification IN ('confidential', 'internal', 'public')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Indexing for enterprise search, timeline rendering, and SIEM filtering
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_created ON public.enterprise_audit_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_category ON public.enterprise_audit_events (tenant_id, category);
CREATE INDEX IF NOT EXISTS idx_audit_events_tenant_action ON public.enterprise_audit_events (tenant_id, action);
CREATE INDEX IF NOT EXISTS idx_audit_events_correlation ON public.enterprise_audit_events (correlation_id) WHERE correlation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_events_actor ON public.enterprise_audit_events (actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_events_outcome ON public.enterprise_audit_events (tenant_id, outcome);

-- 2. SIEM Destinations Table
CREATE TABLE IF NOT EXISTS public.tenant_siem_destinations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    destination_type TEXT NOT NULL DEFAULT 'https_webhook' CHECK (destination_type IN ('https_webhook', 'opentelemetry', 'splunk_hec', 'sentinel', 'elastic')),
    endpoint_url TEXT NOT NULL,
    auth_type TEXT NOT NULL DEFAULT 'bearer_token' CHECK (auth_type IN ('bearer_token', 'api_key', 'basic', 'none')),
    auth_secret_encrypted TEXT,
    selected_categories TEXT[] NOT NULL DEFAULT '{"auth", "identity", "domain", "security"}'::text[],
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'failing')),
    failure_count INTEGER NOT NULL DEFAULT 0,
    last_delivery_at TIMESTAMPTZ,
    last_error TEXT,
    signing_secret TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_siem_destinations_tenant ON public.tenant_siem_destinations (tenant_id);
CREATE INDEX IF NOT EXISTS idx_siem_destinations_status ON public.tenant_siem_destinations (status);

-- 3. Asynchronous SIEM Delivery Outbox Queue Table
CREATE TABLE IF NOT EXISTS public.tenant_siem_export_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    destination_id UUID NOT NULL REFERENCES public.tenant_siem_destinations(id) ON DELETE CASCADE,
    event_id UUID NOT NULL REFERENCES public.enterprise_audit_events(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'retry', 'dead_letter')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    delivered_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_siem_queue_pending ON public.tenant_siem_export_queue (status, next_retry_at) WHERE status IN ('pending', 'retry');
CREATE INDEX IF NOT EXISTS idx_siem_queue_tenant ON public.tenant_siem_export_queue (tenant_id, created_at DESC);

-- 4. Database Immutability Controls
-- Strictly prohibit UPDATE and DELETE for ordinary users and roles to guarantee audit tamper-evidence
REVOKE UPDATE, DELETE ON public.enterprise_audit_events FROM PUBLIC, authenticated, anon;

-- 5. Enable Row-Level Security
ALTER TABLE public.enterprise_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_siem_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_siem_export_queue ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies: enterprise_audit_events
CREATE POLICY "tenant_admins_view_own_audit_events"
ON public.enterprise_audit_events
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.enterprise_audit_events.tenant_id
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

-- Policy to allow trusted service-role or insert RPCs
CREATE POLICY "service_role_insert_audit_events"
ON public.enterprise_audit_events
FOR INSERT
TO authenticated
WITH CHECK (true);

-- 7. RLS Policies: tenant_siem_destinations
CREATE POLICY "tenant_admins_manage_siem_destinations"
ON public.tenant_siem_destinations
FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.tenant_siem_destinations.tenant_id
          AND tu.user_id = auth.uid()
          AND tu.role = 'admin'
          AND tu.status = 'active'
    )
    OR
    EXISTS (
        SELECT 1 FROM public.super_admins sa
        WHERE sa.user_id = auth.uid()
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.tenant_siem_destinations.tenant_id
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

-- 8. RLS Policies: tenant_siem_export_queue
CREATE POLICY "tenant_admins_view_siem_queue"
ON public.tenant_siem_export_queue
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.tenant_users tu
        WHERE tu.tenant_id = public.tenant_siem_export_queue.tenant_id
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
