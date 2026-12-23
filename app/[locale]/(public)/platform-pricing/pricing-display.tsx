'use client'
import { PLAN_FEATURE_KEYS, PLAN_FEATURE_LABELS } from '@/lib/plans/features'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { IconCheck, IconX, IconArrowRight, IconSchool, IconSparkles } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

interface PlanData {
  plan_id: string
  slug: string
  name: string
  description: string
  price_monthly: number
  price_yearly: number
  transaction_fee_percent: number
  features: Record<string, boolean | string>
  limits: { max_courses: number; max_students: number }
}

// One list for every comparison surface (#662) — the pricing page must not
// promise a feature the server does not gate, and `api_access` is no longer a
// plan feature (the MCP server is open on every plan).
const FEATURE_KEYS = PLAN_FEATURE_KEYS

const PLAN_ACCENTS: Record<string, { gradient: string; glow: string; badge: string; ring: string }> = {
  free: {
    gradient: 'from-zinc-400 to-zinc-600',
    glow: 'bg-zinc-500/5',
    badge: 'bg-zinc-800 text-zinc-400 border-zinc-700',
    ring: 'ring-zinc-700/50',
  },
  starter: {
    gradient: 'from-emerald-400 to-teal-500',
    glow: 'bg-emerald-500/5',
    badge: 'bg-emerald-950 text-emerald-400 border-emerald-800',
    ring: 'ring-emerald-500/30',
  },
  pro: {
    gradient: 'from-blue-400 via-indigo-400 to-violet-500',
    glow: 'bg-blue-500/8',
    badge: 'bg-blue-950 text-blue-400 border-blue-800',
    ring: 'ring-blue-500/40',
  },
  business: {
    gradient: 'from-amber-400 to-orange-500',
    glow: 'bg-amber-500/5',
    badge: 'bg-amber-950 text-amber-400 border-amber-800',
    ring: 'ring-amber-500/30',
  },
  enterprise: {
    gradient: 'from-rose-400 via-pink-400 to-fuchsia-500',
    glow: 'bg-rose-500/5',
    badge: 'bg-rose-950 text-rose-400 border-rose-800',
    ring: 'ring-rose-500/30',
  },
}

export function PlatformPricingDisplay({ plans }: { plans: PlanData[] }) {
  const [yearly, setYearly] = useState(false)
  const t = useTranslations('platformPricing')
  const tFeatures = useTranslations('featureGate.features')
  const proIndex = plans.findIndex((p) => p.slug === 'pro')

  const formatInr = (amount: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount)

  const formatLimit = (value: number) => {
    if (value === -1) return t('card.unlimited')
    if (value >= 1000) return `${(value / 1000).toFixed(0)}k`
    return value.toString()
  }

  const featureLabel = (key: string) => (tFeatures.has(key) ? tFeatures(key) : PLAN_FEATURE_LABELS[key] ?? key)

  const planName = (plan: PlanData) => {
    const key = `plans.${plan.slug}.name`
    return t.has(key) ? t(key) : plan.name
  }

  const planDescription = (plan: PlanData) => {
    const key = `plans.${plan.slug}.description`
    return t.has(key) ? t(key) : plan.description
  }

  return (
    <div className="relative bg-background text-foreground">
      {/* === HERO === */}
      <section className="relative pt-32 pb-16 overflow-hidden">
        {/* Hero glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-primary/10 blur-[150px] rounded-full pointer-events-none" />

        <div className="relative max-w-4xl mx-auto px-6 text-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-sm text-primary mb-8 font-medium">
            <IconSparkles className="w-3.5 h-3.5" />
            <span>{t('hero.badge')}</span>
          </div>

          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black tracking-tight text-foreground leading-[0.95] mb-6">
            {t('hero.titleLead')}
            <br />
            <span className="text-primary">
              {t('hero.titleHighlight')}
            </span>
          </h1>

          <p className="text-lg sm:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed mb-12">
            {t('hero.subtitle')}
          </p>

          {/* Billing Toggle */}
          <div className="inline-flex items-center rounded-2xl bg-muted border border-border p-1">
            <button
              type="button"
              onClick={() => setYearly(false)}
              className={cn(
                'px-6 py-2.5 rounded-xl text-sm font-bold transition-all duration-300',
                !yearly
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('toggle.monthly')}
            </button>
            <button
              type="button"
              onClick={() => setYearly(true)}
              className={cn(
                'px-6 py-2.5 rounded-xl text-sm font-bold transition-all duration-300 flex items-center gap-2',
                yearly
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('toggle.yearly')}
              <span className={cn(
                'text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full transition-colors',
                yearly
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
              )}>
                {t('toggle.save')}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* === PLAN CARDS === */}
      <section className="relative px-4 sm:px-6 pb-24 max-w-[1440px] mx-auto">
        {plans.length === 0 ? (
          <div
            data-testid="pricing-empty-state"
            className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-sm"
          >
            <IconSchool className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold text-foreground">
              Plans are temporarily unavailable
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Please refresh in a moment or contact our team to start your academy.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <Link href="/create-school">
                <Button size="sm">Create Your School</Button>
              </Link>
              <Link href="/contact">
                <Button size="sm" variant="outline">Contact Sales</Button>
              </Link>
            </div>
          </div>
        ) : (
        <div className={cn(
          'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5',
          plans.length >= 5 && 'xl:grid-cols-5',
        )}>
          {plans.map((plan, index) => {
            const accent = PLAN_ACCENTS[plan.slug] || PLAN_ACCENTS.free
            const isPopular = index === proIndex
            const price = yearly ? plan.price_yearly : plan.price_monthly
            const monthlyEquiv = yearly ? Math.round(plan.price_yearly / 12) : plan.price_monthly
            const ctaHref =
              plan.slug === 'enterprise'
                ? '/contact?plan=enterprise'
                : plan.slug === 'free'
                  ? '/create-school'
                  : `/create-school?plan=${plan.slug}&interval=${yearly ? 'yearly' : 'monthly'}`

            return (
              <div
                key={plan.plan_id}
                className={cn(
                  'group relative',
                  isPopular && 'xl:scale-[1.03] z-10',
                )}
              >
                {/* Popular glow */}
                {isPopular && (
                  <div className="absolute -inset-[1px] rounded-[2rem] bg-gradient-to-b from-primary/30 via-primary/15 to-transparent blur-sm" />
                )}

                <div
                  className={cn(
                    'relative h-full flex flex-col rounded-[2rem] border transition-all duration-300',
                    'bg-card text-card-foreground',
                    isPopular
                      ? 'border-primary shadow-xl shadow-primary/10'
                      : 'border-border hover:border-primary/40 shadow-sm',
                  )}
                >
                  {/* Popular badge */}
                  {isPopular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 z-20">
                      <div className="bg-primary text-primary-foreground text-[10px] font-black px-5 py-1.5 rounded-full uppercase tracking-[0.15em] shadow-md whitespace-nowrap">
                        {t('card.mostPopular')}
                      </div>
                    </div>
                  )}

                  {/* Card body */}
                  <div className="p-6 pt-8 flex-1 flex flex-col">
                    {/* Header */}
                    <div className="mb-5">
                      <div className="flex items-center gap-2.5 mb-2">
                        <div className={cn(
                          'w-2.5 h-2.5 rounded-full bg-gradient-to-br shrink-0',
                          accent.gradient
                        )} />
                        <h3 className="text-lg font-bold text-foreground">{planName(plan)}</h3>
                      </div>
                      <p className="text-sm text-muted-foreground leading-relaxed pl-[20px]">
                        {planDescription(plan)}
                      </p>
                    </div>

                    {/* Price */}
                    <div className="mb-6">
                      <div className="flex items-baseline gap-1">
                        <span className="text-4xl sm:text-5xl font-black text-foreground tracking-tighter">
                          {formatInr(monthlyEquiv)}
                        </span>
                        {plan.slug !== 'free' && (
                          <span className="text-muted-foreground font-medium">{t('card.perMonth')}</span>
                        )}
                      </div>
                      {yearly && plan.slug !== 'free' && (
                        <p className="text-xs text-muted-foreground mt-1.5 font-medium">
                          {t('card.billedAnnually', { price: formatInr(price) })}
                        </p>
                      )}
                      {plan.slug === 'free' && (
                        <p className="text-xs text-muted-foreground mt-1.5 font-medium">
                          {t('card.freeForever')}
                        </p>
                      )}
                    </div>

                    {/* CTA */}
                    <Button
                      nativeButton={false}
                      variant={isPopular ? 'default' : 'outline'}
                      className="w-full h-11 rounded-xl font-bold text-sm mb-6"
                      render={<Link href={ctaHref} />}
                    >
                      {plan.slug === 'free' ? t('card.startFree') : plan.slug === 'enterprise' ? t('card.contactSales') : t('card.getStarted')}
                      <IconArrowRight className="w-4 h-4 ml-2" />
                    </Button>

                    {/* Divider */}
                    <div className="h-px bg-border mb-5" />

                    {/* Limits */}
                    <div className="grid grid-cols-3 gap-1.5 mb-5">
                      <div className="min-w-0 text-center px-1.5 py-2 rounded-xl bg-muted/50 border border-border">
                        <div className="text-xs font-extrabold text-foreground truncate" title={formatLimit(plan.limits.max_courses)}>{formatLimit(plan.limits.max_courses)}</div>
                        <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mt-0.5 truncate">{t('card.courses')}</div>
                      </div>
                      <div className="min-w-0 text-center px-1.5 py-2 rounded-xl bg-muted/50 border border-border">
                        <div className="text-xs font-extrabold text-foreground truncate" title={formatLimit(plan.limits.max_students)}>{formatLimit(plan.limits.max_students)}</div>
                        <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mt-0.5 truncate">{t('card.students')}</div>
                      </div>
                      <div className="min-w-0 text-center px-1.5 py-2 rounded-xl bg-muted/50 border border-border">
                        <div className="text-xs font-extrabold text-foreground truncate">{plan.transaction_fee_percent}%</div>
                        <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mt-0.5 truncate">{t('card.txFee')}</div>
                      </div>
                    </div>

                    {/* Features */}
                    <div className="space-y-2.5 flex-1">
                      {FEATURE_KEYS.map((key) => {
                        const value = plan.features[key]
                        const has = value === true || (typeof value === 'string' && value !== 'false')
                        return (
                          <div key={key} className="flex items-center gap-2.5">
                            {has ? (
                              <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 bg-emerald-500/15 border border-emerald-500/25">
                                <IconCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              </div>
                            ) : (
                              <div className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 bg-muted border border-border">
                                <IconX className="w-2.5 h-2.5 text-muted-foreground/50" />
                              </div>
                            )}
                            <span className={cn(
                              'text-sm',
                              has ? 'text-foreground' : 'text-muted-foreground/60',
                            )}>
                              {featureLabel(key)}
                              {typeof value === 'string' && value !== 'true' && value !== 'false' && (
                                <span className="ml-1 text-xs text-muted-foreground">({value})</span>
                              )}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        )}
      </section>

      {/* === COMPARISON TABLE (desktop) === */}
      {plans.length > 0 && (
      <section className="relative px-6 pb-24 max-w-6xl mx-auto hidden lg:block">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-black text-foreground mb-3">{t('compare.title')}</h2>
          <p className="text-muted-foreground">{t('compare.subtitle')}</p>
        </div>

        <div className="rounded-2xl border border-border overflow-hidden bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left py-4 px-6 text-muted-foreground font-semibold w-[220px]">{t('compare.feature')}</th>
                {plans.map((plan) => {
                  const accent = PLAN_ACCENTS[plan.slug] || PLAN_ACCENTS.free
                  return (
                    <th key={plan.plan_id} className="py-4 px-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <div className={cn('w-2 h-2 rounded-full bg-gradient-to-br', accent.gradient)} />
                        <span className="font-bold text-foreground">{planName(plan)}</span>
                      </div>
                      <div className="text-muted-foreground font-normal mt-0.5">
                        {t('compare.pricePerMonth', { price: formatInr(yearly ? Math.round(plan.price_yearly / 12) : plan.price_monthly) })}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {/* Limits rows */}
              {[
                { label: t('compare.courses'), key: 'max_courses' as const },
                { label: t('compare.students'), key: 'max_students' as const },
                { label: t('compare.transactionFee'), key: 'fee' as const },
              ].map((row) => (
                <tr key={row.key} className="border-b border-border/60 hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-6 text-foreground font-medium">{row.label}</td>
                  {plans.map((plan) => (
                    <td key={plan.plan_id} className="py-3 px-4 text-center text-foreground font-semibold">
                      {row.key === 'fee'
                        ? `${plan.transaction_fee_percent}%`
                        : formatLimit(plan.limits[row.key as 'max_courses' | 'max_students'])
                      }
                    </td>
                  ))}
                </tr>
              ))}
              {/* Feature rows */}
              {FEATURE_KEYS.map((key) => (
                <tr key={key} className="border-b border-border/60 last:border-0 hover:bg-muted/30 transition-colors">
                  <td className="py-3 px-6 text-muted-foreground">{featureLabel(key)}</td>
                  {plans.map((plan) => {
                    const value = plan.features[key]
                    const has = value === true || (typeof value === 'string' && value !== 'false')
                    return (
                      <td key={plan.plan_id} className="py-3 px-4 text-center">
                        {has ? (
                          typeof value === 'string' && value !== 'true' ? (
                            <span className="text-foreground text-xs font-medium bg-muted px-2.5 py-0.5 rounded-full">{value}</span>
                          ) : (
                            <IconCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" />
                          )
                        ) : (
                          <span className="text-muted-foreground/40">&mdash;</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* === BOTTOM CTA === */}
      <section className="relative border-t border-border bg-muted/20">
        <div className="relative max-w-3xl mx-auto px-6 py-20 text-center">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary/10 text-primary mb-5">
            <IconSchool className="w-5 h-5" />
          </div>
          <h2 className="text-3xl sm:text-4xl font-black text-foreground mb-4">
            Ready to build your organization?
          </h2>
          <p className="text-muted-foreground text-lg mb-8 max-w-xl mx-auto">
            Launch your branded academy in minutes with courses, AI tools, certificates, and built-in payments.
          </p>
          <div className="flex items-center justify-center gap-4 flex-wrap">
            <Button
              nativeButton={false}
              size="lg"
              className="h-12 px-8 rounded-xl font-bold text-base"
              render={<Link href="/create-school" />}
            >
              Create Your Organization
              <IconArrowRight className="w-4 h-4 ml-2" />
            </Button>
            <Button
              nativeButton={false}
              variant="outline"
              size="lg"
              className="h-12 px-8 rounded-xl font-bold text-base"
              render={<Link href="/auth/login" />}
            >
              Sign In
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
