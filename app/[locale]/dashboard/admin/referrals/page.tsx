import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenant, getCurrentTenantId } from '@/lib/supabase/tenant'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { loadScopedReferrals } from '@/lib/referrals/load-referrals'
import type { SaasProductRecord } from '@/app/actions/platform/saas-products'
import { SaasProductsManager } from '@/components/platform/saas-products-manager'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { ReferralsManager } from '@/components/referrals/referrals-manager'

export default async function AdminReferralsPage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard/student')
  }

  const [tenantId, tenant, hdrs] = await Promise.all([
    getCurrentTenantId(),
    getCurrentTenant(),
    headers(),
  ])
  const host = hdrs.get('x-forwarded-host') || hdrs.get('host') || 'localhost:3000'
  const isLocal = host.includes('localhost') || host.includes('lvh.me') || host.startsWith('127.')
  const protocol = isLocal ? 'http' : (hdrs.get('x-forwarded-proto') || 'https')
  const baseShareUrl = `${protocol}://${host}/en/courses`

  const admin = createAdminClient()
  const [{ codes, redemptions }, { data: productsRaw }] = await Promise.all([
    loadScopedReferrals({ scope: 'school', tenantId }),
    admin
      .from('platform_saas_products')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: true }),
  ])

  const products: SaasProductRecord[] = (productsRaw ?? []).map((p) => ({
    ...p,
    default_commission_percent: Number(p.default_commission_percent),
    commission_type: p.commission_type as 'recurring' | 'one_time',
    status: p.status as 'active' | 'paused',
  }))

  return (
    <PageShell variant="default" data-testid="admin-referrals-page">
      <PageHeader
        title="Affiliates, Referrals & SaaS Products"
        description="Add your organization’s own SaaS products, issue affiliate codes, and verify commissions before payout."
      />
      <SaasProductsManager scope="school" tenantSlug={tenant?.slug} products={products} />
      <ReferralsManager
        scope="school"
        baseShareUrl={baseShareUrl}
        codes={codes}
        redemptions={redemptions}
      />
    </PageShell>
  )
}
