import { headers } from 'next/headers'
import { getLocale } from 'next-intl/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadScopedReferrals } from '@/lib/referrals/load-referrals'
import type { SaasProductRecord } from '@/app/actions/platform/saas-products'
import { SaasProductsManager } from '@/components/platform/saas-products-manager'
import { ReferralsManager } from '@/components/referrals/referrals-manager'
import { PlatformPageHeader } from '@/components/platform/page-header'

export default async function PlatformReferralsPage() {
  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') || hdrs.get('host') || 'localhost:3000'
  const isLocal = host.includes('localhost') || host.includes('lvh.me') || host.startsWith('127.')
  const protocol = isLocal ? 'http' : (hdrs.get('x-forwarded-proto') || 'https')
  const locale = await getLocale()
  const baseShareUrl = `${protocol}://${host}/${locale}/create-school`

  const admin = createAdminClient()
  const [{ codes, redemptions }, { data: productsRaw }] = await Promise.all([
    loadScopedReferrals({ scope: 'platform' }),
    admin
      .from('platform_saas_products')
      .select('*')
      .is('tenant_id', null)
      .order('created_at', { ascending: true }),
  ])

  const products: SaasProductRecord[] = (productsRaw ?? []).map((p) => ({
    ...p,
    default_commission_percent: Number(p.default_commission_percent),
    commission_type: p.commission_type as 'recurring' | 'one_time',
    status: p.status as 'active' | 'paused',
  }))

  return (
    <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8" data-testid="platform-referrals-page">
      <PlatformPageHeader
        title="Multi-Product SaaS Affiliates & Referrals"
        description="Connect all of your SaaS products, issue partner referral codes, and verify cross-app paid conversions before payout."
      />
      <SaasProductsManager products={products} />
      <ReferralsManager
        scope="platform"
        baseShareUrl={baseShareUrl}
        codes={codes}
        redemptions={redemptions}
      />
    </main>
  )
}
