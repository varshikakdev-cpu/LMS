-- Multi-Product SaaS Affiliate Support
-- Allows Super Admin to register 2+ SaaS products and receive verified
-- paid-conversion webhooks from external SaaS apps into `referral_redemptions`.

CREATE TABLE IF NOT EXISTS public.platform_saas_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{2,40}$'),
  name text NOT NULL,
  app_url text NOT NULL,
  commission_type text NOT NULL DEFAULT 'recurring' CHECK (commission_type IN ('recurring', 'one_time')),
  default_commission_percent numeric(5,2) NOT NULL DEFAULT 20.00 CHECK (default_commission_percent >= 0 AND default_commission_percent <= 50),
  hold_days integer NOT NULL DEFAULT 14 CHECK (hold_days >= 0 AND hold_days <= 90),
  featured_in_lms boolean NOT NULL DEFAULT false,
  tagline text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_saas_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admins manage saas products" ON public.platform_saas_products;
CREATE POLICY "Super admins manage saas products"
  ON public.platform_saas_products FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

ALTER TABLE public.referral_redemptions
  ALTER COLUMN referred_user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS referred_email text,
  ADD COLUMN IF NOT EXISTS saas_product_id uuid REFERENCES public.platform_saas_products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_order_id text,
  ADD COLUMN IF NOT EXISTS available_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_redemptions_external_order
  ON public.referral_redemptions (saas_product_id, external_order_id)
  WHERE saas_product_id IS NOT NULL AND external_order_id IS NOT NULL;

-- Seed 2 example SaaS products so Super Admin can test multi-product links immediately
INSERT INTO public.platform_saas_products (slug, name, app_url, commission_type, default_commission_percent, hold_days, featured_in_lms, tagline, status)
VALUES
  ('lms-platform', 'LMS Platform', 'http://localhost:3000/en/create-school', 'recurring', 20.00, 14, false, 'All-in-one multi-tenant LMS for academies and creators.', 'active'),
  ('crm-suite', 'Business CRM Suite', 'https://crm.example.com/signup', 'recurring', 25.00, 14, true, 'Manage leads, invoices, and client pipelines in one workspace.', 'active')
ON CONFLICT (slug) DO NOTHING;
