-- Organization Admin -> Super Admin Support & Request Tickets

CREATE TABLE IF NOT EXISTS public.platform_support_tickets (
  ticket_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  category text NOT NULL DEFAULT 'support'
    CHECK (category IN ('plan_upgrade', 'comped_request', 'custom_domain', 'billing', 'technical', 'feature_request', 'support')),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_support_messages (
  message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.platform_support_tickets(ticket_id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id),
  sender_role text NOT NULL CHECK (sender_role IN ('tenant_admin', 'super_admin')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_support_tickets_tenant_created
  ON public.platform_support_tickets (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_support_tickets_status_created
  ON public.platform_support_tickets (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_support_messages_ticket_created
  ON public.platform_support_messages (ticket_id, created_at ASC);

ALTER TABLE public.platform_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_support_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.platform_support_tickets FROM anon;
REVOKE ALL ON TABLE public.platform_support_messages FROM anon;

DROP POLICY IF EXISTS "Tenant admins can view own org platform tickets" ON public.platform_support_tickets;
CREATE POLICY "Tenant admins can view own org platform tickets"
  ON public.platform_support_tickets FOR SELECT TO authenticated
  USING (
    tenant_id = get_tenant_id()
    AND get_tenant_role() = 'admin'
  );

DROP POLICY IF EXISTS "Tenant admins can create org platform tickets" ON public.platform_support_tickets;
CREATE POLICY "Tenant admins can create org platform tickets"
  ON public.platform_support_tickets FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = get_tenant_id()
    AND get_tenant_role() = 'admin'
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS "Tenant admins can view messages on own org platform tickets" ON public.platform_support_messages;
CREATE POLICY "Tenant admins can view messages on own org platform tickets"
  ON public.platform_support_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.platform_support_tickets t
      WHERE t.ticket_id = platform_support_messages.ticket_id
        AND t.tenant_id = get_tenant_id()
    )
    AND get_tenant_role() = 'admin'
  );

DROP POLICY IF EXISTS "Tenant admins can reply on own org platform tickets" ON public.platform_support_messages;
CREATE POLICY "Tenant admins can reply on own org platform tickets"
  ON public.platform_support_messages FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND sender_role = 'tenant_admin'
    AND EXISTS (
      SELECT 1 FROM public.platform_support_tickets t
      WHERE t.ticket_id = platform_support_messages.ticket_id
        AND t.tenant_id = get_tenant_id()
    )
    AND get_tenant_role() = 'admin'
  );
