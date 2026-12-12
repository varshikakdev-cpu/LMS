-- Remove seeded placeholder partner tools (`crm.example.com` / `localhost`)
DELETE FROM public.platform_saas_products
WHERE tenant_id IS NULL
  AND (
    (slug = 'crm-suite' AND app_url = 'https://crm.example.com/signup')
    OR (slug = 'lms-platform' AND app_url LIKE 'http://localhost%')
  );
