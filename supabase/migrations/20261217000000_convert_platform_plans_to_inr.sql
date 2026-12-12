-- Add Indian Rupee (INR) to currency_type enum and update platform_plans to INR pricing

ALTER TYPE public.currency_type ADD VALUE IF NOT EXISTS 'inr';

UPDATE public.platform_plans
SET price_monthly = 799, price_yearly = 7990
WHERE slug = 'starter';

UPDATE public.platform_plans
SET price_monthly = 2499, price_yearly = 24990
WHERE slug = 'pro';

UPDATE public.platform_plans
SET price_monthly = 6499, price_yearly = 64990
WHERE slug = 'business';

UPDATE public.platform_plans
SET price_monthly = 16999, price_yearly = 169990
WHERE slug = 'enterprise';
