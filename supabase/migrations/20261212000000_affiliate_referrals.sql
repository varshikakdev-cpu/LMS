-- Affiliate & Referral System (Platform + School scopes)
-- Also populates the existing `referral_codes` / `referral_redemptions` hooks
-- checked via to_regclass() in `get_platform_stats()`.

CREATE TABLE IF NOT EXISTS public.referral_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  scope text NOT NULL CHECK (scope IN ('platform', 'school')),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer REFERENCES public.courses(course_id) ON DELETE SET NULL,
  referrer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text,
  commission_percent numeric(5,2) NOT NULL DEFAULT 15.00 CHECK (commission_percent >= 0 AND commission_percent <= 50),
  discount_percent numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (discount_percent >= 0 AND discount_percent <= 50),
  max_uses integer CHECK (max_uses IS NULL OR max_uses >= 1),
  uses_count integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'expired')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_codes_code_format CHECK (code ~ '^[A-Z0-9_-]{4,24}$'),
  CONSTRAINT referral_codes_scope_tenant CHECK (
    (scope = 'platform' AND tenant_id IS NULL)
    OR (scope = 'school' AND tenant_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_referral_codes_tenant ON public.referral_codes(tenant_id) WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_codes_referrer ON public.referral_codes(referrer_user_id);

CREATE TABLE IF NOT EXISTS public.referral_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_code_id uuid NOT NULL REFERENCES public.referral_codes(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('platform', 'school')),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer REFERENCES public.courses(course_id) ON DELETE SET NULL,
  referrer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_amount_cents integer NOT NULL DEFAULT 0 CHECK (order_amount_cents >= 0),
  commission_cents integer NOT NULL DEFAULT 0 CHECK (commission_cents >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  paid_at timestamptz,
  CONSTRAINT referral_no_self_referral CHECK (referrer_user_id IS DISTINCT FROM referred_user_id),
  CONSTRAINT referral_unique_per_user_code UNIQUE (referral_code_id, referred_user_id)
);

CREATE INDEX IF NOT EXISTS idx_referral_redemptions_tenant ON public.referral_redemptions(tenant_id) WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_referral_redemptions_referrer ON public.referral_redemptions(referrer_user_id);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_redemptions ENABLE ROW LEVEL SECURITY;

-- Users can view their own referral codes
DROP POLICY IF EXISTS "Users view own referral codes" ON public.referral_codes;
CREATE POLICY "Users view own referral codes"
  ON public.referral_codes FOR SELECT TO authenticated
  USING (
    referrer_user_id = (SELECT auth.uid())
    OR (scope = 'school' AND tenant_id IS NOT NULL AND public.is_staff_of(tenant_id))
    OR public.is_super_admin()
  );

-- School admins manage school-scoped codes; super admins manage platform codes
DROP POLICY IF EXISTS "Admins manage referral codes" ON public.referral_codes;
CREATE POLICY "Admins manage referral codes"
  ON public.referral_codes FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (scope = 'school' AND tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = referral_codes.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    ))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (scope = 'school' AND tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (SELECT auth.uid())
        AND tu.tenant_id = referral_codes.tenant_id
        AND tu.role = 'admin'
        AND tu.status = 'active'
    ))
  );

-- Redemptions visibility
DROP POLICY IF EXISTS "Users view own referral redemptions" ON public.referral_redemptions;
CREATE POLICY "Users view own referral redemptions"
  ON public.referral_redemptions FOR SELECT TO authenticated
  USING (
    referrer_user_id = (SELECT auth.uid())
    OR referred_user_id = (SELECT auth.uid())
    OR (scope = 'school' AND tenant_id IS NOT NULL AND public.is_staff_of(tenant_id))
    OR public.is_super_admin()
  );
