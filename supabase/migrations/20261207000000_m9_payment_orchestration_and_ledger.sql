-- ============================================================================
-- M9: Provider-Neutral Payment Orchestration, Webhook Inbox, Double-Entry Ledger & Seller Onboarding
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.payment_orchestration_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  course_id integer,
  provider_id text NOT NULL,
  environment_mode text NOT NULL CHECK (environment_mode IN ('SIMULATED', 'SANDBOX', 'LIVE')),
  status text NOT NULL DEFAULT 'CREATED' CHECK (
    status IN (
      'CREATED', 'PENDING_PROVIDER', 'AUTHORIZED', 'CAPTURED',
      'FAILED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED',
      'DISPUTED', 'RECONCILIATION_REQUIRED'
    )
  ),
  currency text NOT NULL DEFAULT 'INR',
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units > 0),
  platform_commission_minor_units bigint NOT NULL DEFAULT 0 CHECK (platform_commission_minor_units >= 0),
  seller_net_minor_units bigint NOT NULL DEFAULT 0 CHECK (seller_net_minor_units >= 0),
  refunded_minor_units bigint NOT NULL DEFAULT 0 CHECK (refunded_minor_units >= 0),
  idempotency_key text NOT NULL,
  provider_order_id text,
  provider_payment_id text,
  line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_m9_orders_tenant_status
  ON public.payment_orchestration_orders (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.payment_webhook_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id text NOT NULL,
  provider_event_id text NOT NULL,
  payload_sha256 text NOT NULL,
  signature_valid boolean NOT NULL DEFAULT false,
  processing_status text NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received', 'processed', 'duplicate', 'rejected')),
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, provider_event_id)
);

CREATE TABLE IF NOT EXISTS public.payment_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.payment_orchestration_orders(id) ON DELETE CASCADE,
  entry_type text NOT NULL CHECK (
    entry_type IN (
      'customer_charge', 'platform_commission', 'seller_earning',
      'refund', 'commission_reversal', 'chargeback', 'settlement_pending'
    )
  ),
  debit_account text NOT NULL,
  credit_account text NOT NULL,
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units > 0),
  currency text NOT NULL,
  environment_mode text NOT NULL CHECK (environment_mode IN ('SIMULATED', 'SANDBOX', 'LIVE')),
  source_event_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, entry_type, source_event_id)
);

CREATE INDEX IF NOT EXISTS idx_m9_ledger_tenant_created
  ON public.payment_ledger_entries (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.seller_onboarding_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  seller_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id text NOT NULL,
  provider_account_ref text,
  onboarding_status text NOT NULL DEFAULT 'not_started' CHECK (
    onboarding_status IN ('not_started', 'pending_documents', 'under_review', 'verified', 'restricted')
  ),
  payouts_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seller_user_id, provider_id)
);

ALTER TABLE public.payment_orchestration_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_onboarding_profiles ENABLE ROW LEVEL SECURITY;

-- Buyers view own orders; tenant admins view tenant orders
DROP POLICY IF EXISTS "Buyers and tenant admins view payment orders" ON public.payment_orchestration_orders;
CREATE POLICY "Buyers and tenant admins view payment orders"
  ON public.payment_orchestration_orders
  FOR SELECT
  TO authenticated
  USING (
    buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = payment_orchestration_orders.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- Ledger: tenant admins only (SELECT)
DROP POLICY IF EXISTS "Tenant admins view payment ledger entries" ON public.payment_ledger_entries;
CREATE POLICY "Tenant admins view payment ledger entries"
  ON public.payment_ledger_entries
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = payment_ledger_entries.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- Seller onboarding: seller views own profile; tenant admin manages tenant profiles
DROP POLICY IF EXISTS "Sellers and tenant admins view onboarding profiles" ON public.seller_onboarding_profiles;
CREATE POLICY "Sellers and tenant admins view onboarding profiles"
  ON public.seller_onboarding_profiles
  FOR SELECT
  TO authenticated
  USING (
    seller_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = seller_onboarding_profiles.tenant_id
        AND tu.user_id = auth.uid()
        AND tu.role = 'admin'
        AND tu.status = 'active'
    )
  );

-- SECURITY DEFINER state-machine transition + double-entry ledger RPC
CREATE OR REPLACE FUNCTION public.m9_transition_payment_order(
  _tenant_id uuid,
  _order_id uuid,
  _next_status text,
  _source_event_id text,
  _refund_delta_minor_units bigint DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.payment_orchestration_orders%ROWTYPE;
  v_valid boolean := false;
BEGIN
  IF _refund_delta_minor_units < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_negative_refund');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(_order_id::text || ':m9_order'));

  SELECT * INTO v_order
  FROM public.payment_orchestration_orders
  WHERE id = _order_id AND tenant_id = _tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'order_not_found');
  END IF;

  -- Legal state transitions
  v_valid := CASE v_order.status
    WHEN 'CREATED' THEN _next_status IN ('PENDING_PROVIDER', 'CANCELLED', 'FAILED')
    WHEN 'PENDING_PROVIDER' THEN _next_status IN ('AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'RECONCILIATION_REQUIRED')
    WHEN 'AUTHORIZED' THEN _next_status IN ('CAPTURED', 'FAILED', 'CANCELLED', 'RECONCILIATION_REQUIRED')
    WHEN 'CAPTURED' THEN _next_status IN ('PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED', 'RECONCILIATION_REQUIRED')
    WHEN 'PARTIALLY_REFUNDED' THEN _next_status IN ('PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED')
    WHEN 'DISPUTED' THEN _next_status IN ('CAPTURED', 'REFUNDED', 'RECONCILIATION_REQUIRED')
    ELSE false
  END;

  IF NOT v_valid THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'illegal_state_transition', 'from', v_order.status, 'to', _next_status);
  END IF;

  IF _next_status IN ('REFUNDED', 'PARTIALLY_REFUNDED') THEN
    IF v_order.refunded_minor_units + _refund_delta_minor_units > v_order.amount_minor_units THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'refund_exceeds_captured_amount');
    END IF;
    UPDATE public.payment_orchestration_orders
    SET status = _next_status,
        refunded_minor_units = refunded_minor_units + _refund_delta_minor_units,
        updated_at = now()
    WHERE id = _order_id;

    IF _refund_delta_minor_units > 0 THEN
      INSERT INTO public.payment_ledger_entries (
        tenant_id, order_id, entry_type, debit_account, credit_account,
        amount_minor_units, currency, environment_mode, source_event_id
      ) VALUES (
        _tenant_id, _order_id, 'refund', 'platform_revenue', 'customer_refund_payable',
        _refund_delta_minor_units, v_order.currency, v_order.environment_mode, _source_event_id
      ) ON CONFLICT (order_id, entry_type, source_event_id) DO NOTHING;
    END IF;
  ELSE
    UPDATE public.payment_orchestration_orders
    SET status = _next_status, updated_at = now()
    WHERE id = _order_id;

    IF _next_status = 'CAPTURED' THEN
      INSERT INTO public.payment_ledger_entries (
        tenant_id, order_id, entry_type, debit_account, credit_account,
        amount_minor_units, currency, environment_mode, source_event_id
      ) VALUES (
        _tenant_id, _order_id, 'customer_charge', 'provider_clearing', 'unallocated_receipts',
        v_order.amount_minor_units, v_order.currency, v_order.environment_mode, _source_event_id
      ) ON CONFLICT (order_id, entry_type, source_event_id) DO NOTHING;

      IF v_order.platform_commission_minor_units > 0 THEN
        INSERT INTO public.payment_ledger_entries (
          tenant_id, order_id, entry_type, debit_account, credit_account,
          amount_minor_units, currency, environment_mode, source_event_id
        ) VALUES (
          _tenant_id, _order_id, 'platform_commission', 'unallocated_receipts', 'platform_commission_revenue',
          v_order.platform_commission_minor_units, v_order.currency, v_order.environment_mode, _source_event_id
        ) ON CONFLICT (order_id, entry_type, source_event_id) DO NOTHING;
      END IF;

      IF v_order.seller_net_minor_units > 0 THEN
        INSERT INTO public.payment_ledger_entries (
          tenant_id, order_id, entry_type, debit_account, credit_account,
          amount_minor_units, currency, environment_mode, source_event_id
        ) VALUES (
          _tenant_id, _order_id, 'seller_earning', 'unallocated_receipts', 'seller_payable',
          v_order.seller_net_minor_units, v_order.currency, v_order.environment_mode, _source_event_id
        ) ON CONFLICT (order_id, entry_type, source_event_id) DO NOTHING;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'status', _next_status);
END;
$$;

REVOKE ALL ON FUNCTION public.m9_transition_payment_order(uuid, uuid, text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.m9_transition_payment_order(uuid, uuid, text, text, bigint) TO service_role;
