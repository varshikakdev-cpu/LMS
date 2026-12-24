import nextDynamic from 'next/dynamic'
import { Skeleton } from '@/components/ui/skeleton'
import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { PlatformPageHeader } from '@/components/platform/page-header'
import { StatStrip, type StatItem } from '@/components/platform/stat-strip'
import { PlatformPanel, PlatformSection, TD, TH, TH_RIGHT } from '@/components/platform/section'
import { PlanBadge } from '@/components/platform/badges'
import { BillingModeBadge } from '@/components/platform/billing-mode-badge'
import { normalizeBillingMode } from '@/lib/billing/billing-mode'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const PlatformRevenueCharts = nextDynamic(
  () => import('@/components/platform/platform-revenue-charts').then(m => m.PlatformRevenueCharts),
  { loading: () => <Skeleton className="mb-8 h-72 w-full rounded-xl" /> },
)

interface ProviderRow {
  provider: string
  gmv: number
  fees: number
  count: number
}
interface TenantRow {
  tenant_id: string
  name: string
  plan: string
  billing_mode?: string
  gmv: number
  fees: number
  count: number
}
interface MonthlyRow {
  month: string
  gmv: number
  fees: number
}
interface PlatformRevenue {
  gmv: number
  platform_fees: number
  transaction_count: number
  saas_mrr: number
  saas_mrr_waived?: number
  by_provider: ProviderRow[]
  by_tenant: TenantRow[]
  monthly: MonthlyRow[]
}

const usd = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n ?? 0)

const inr = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n ?? 0)

const PROVIDER_LABEL: Record<string, string> = {
  stripe: 'Stripe',
  paypal: 'PayPal',
  lemonsqueezy: 'Lemon Squeezy',
  solana: 'Solana',
  solana_subs: 'Solana subscriptions',
  binance: 'Binance Pay',
  manual: 'Manual / offline',
}

function monthLabel(ym: string) {
  // ym = "YYYY-MM"
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, 1).toLocaleString('en-US', { month: 'short', year: '2-digit' })
}

export default async function PlatformRevenuePage() {
  const [adminClient, locale] = [createAdminClient(), await getLocale()]

  const { data: raw } = await adminClient.rpc('get_platform_revenue')
  const rev = (raw || {}) as PlatformRevenue

  const platformFees = rev.platform_fees ?? 0
  const gmv = rev.gmv ?? 0
  const saasMrr = rev.saas_mrr ?? 0
  const mrrWaived = rev.saas_mrr_waived ?? 0
  const txCount = rev.transaction_count ?? 0
  const byProvider = rev.by_provider ?? []
  const byTenant = rev.by_tenant ?? []
  const monthly = rev.monthly ?? []
  const maxMonthlyFees = Math.max(...monthly.map((m) => m.fees), 0.0001)

  const metrics: StatItem[] = [
    {
      label: 'Platform fees earned',
      value: usd(platformFees),
      detail: 'Your cut of student sales, all time',
    },
    { label: 'Gross merchandise value', value: usd(gmv), detail: 'Total student purchase volume' },
    { label: 'SaaS MRR', value: inr(saasMrr), detail:
        mrrWaived > 0
          ? `Paying organizations only · ${inr(mrrWaived)}/mo given free to comped & internal`
          : 'Paying organizations only, normalised to monthly',
    },
    { label: 'Transactions', value: txCount.toLocaleString('en-US'), detail: 'Successful student payments' },
  ]

  return (
    <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8" data-testid="platform-revenue">
      <PlatformPageHeader
        title="Revenue"
        description="What the platform earns across all organizations — fees on student sales plus organization subscriptions."
      />

      <StatStrip stats={metrics} className="mb-8" data-testid="revenue-metrics" />

      <PlatformRevenueCharts
        monthly={monthly.map((m) => ({
          month: m.month,
          label: monthLabel(m.month),
          gmv: Number(m.gmv ?? 0),
          fees: Number(m.fees ?? 0),
        }))}
        providers={byProvider.map((p) => ({
          name: PROVIDER_LABEL[p.provider] ?? p.provider,
          gmv: Number(p.gmv ?? 0),
          fees: Number(p.fees ?? 0),
          count: Number(p.count ?? 0),
        }))}
        tenants={byTenant.map((t) => ({
          name: t.name,
          gmv: Number(t.gmv ?? 0),
          fees: Number(t.fees ?? 0),
        }))}
      />

      <div className="grid gap-8 lg:grid-cols-2">
        <PlatformSection title="Platform fees by month" data-testid="revenue-monthly">
          <PlatformPanel className="px-5 py-4">
            {monthly.length === 0 ? (
              <p className="text-sm text-muted-foreground">No fee-bearing sales yet.</p>
            ) : (
              <ol className="space-y-3">
                {monthly.map((m) => {
                  const pct = Math.round((m.fees / maxMonthlyFees) * 100)
                  return (
                    <li key={m.month} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 text-xs">
                      <span className="text-muted-foreground tabular-nums">{monthLabel(m.month)}</span>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${Math.max(pct, m.fees > 0 ? 2 : 0)}%` }}
                        />
                      </div>
                      <span className="w-20 text-right font-medium tabular-nums">{usd(m.fees)}</span>
                    </li>
                  )
                })}
              </ol>
            )}
          </PlatformPanel>
        </PlatformSection>

        <PlatformSection title="By payment provider" data-testid="revenue-by-provider">
          <PlatformPanel>
            {byProvider.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">No transactions yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-border">
                    <tr>
                      <th className={TH}>Provider</th>
                      <th className={TH_RIGHT}>GMV</th>
                      <th className={TH_RIGHT}>Fees</th>
                      <th className={TH_RIGHT}>Txns</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byProvider.map((p) => (
                      <tr key={p.provider}>
                        <td className={TD}>{PROVIDER_LABEL[p.provider] ?? p.provider}</td>
                        <td className={cn(TD, 'text-right tabular-nums')}>{usd(p.gmv)}</td>
                        <td className={cn(TD, 'text-right font-medium tabular-nums')}>{usd(p.fees)}</td>
                        <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>{p.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PlatformPanel>
        </PlatformSection>
      </div>

      <PlatformSection
        title="By organization"
        description="Platform fees are each organization's revenue-split percentage applied to sales through fee-bearing providers (e.g. Stripe Connect). Manual/offline sales settle directly to organizations and carry no fee."
        className="mt-8"
        data-testid="revenue-by-tenant"
      >
        <PlatformPanel>
          {byTenant.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">No organization sales yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border">
                  <tr>
                    <th className={TH}>Organization</th>
                    <th className={TH}>Plan</th>
                    <th className={TH}>Billing</th>
                    <th className={TH_RIGHT}>GMV</th>
                    <th className={TH_RIGHT}>Platform fees</th>
                    <th className={TH_RIGHT}>Txns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {byTenant.map((t) => (
                    <tr key={t.tenant_id}>
                      <td className={cn(TD, 'font-medium')}>
                        <Link
                          href={`/${locale}/platform/tenants/${t.tenant_id}`}
                          className="hover:text-primary hover:underline underline-offset-4"
                        >
                          {t.name}
                        </Link>
                      </td>
                      <td className={TD}>
                        <PlanBadge plan={t.plan} />
                      </td>
                      <td className={TD}>
                        <BillingModeBadge mode={normalizeBillingMode(t.billing_mode)} />
                      </td>
                      <td className={cn(TD, 'text-right tabular-nums')}>{usd(t.gmv)}</td>
                      <td className={cn(TD, 'text-right font-medium tabular-nums')}>{usd(t.fees)}</td>
                      <td className={cn(TD, 'text-right tabular-nums text-muted-foreground')}>{t.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PlatformPanel>
      </PlatformSection>
    </main>
  )
}
