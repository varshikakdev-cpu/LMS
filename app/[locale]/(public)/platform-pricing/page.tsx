import { getPublicPlatformPlans } from '@/lib/plans/public-plans'
import { PlatformPricingDisplay } from './pricing-display'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { buildPageMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: 'seo' })
  return buildPageMetadata({ title: t('platformPricing.title'), description: t('platformPricing.description'), path: '/platform-pricing', locale })
}

export default async function PlatformPricingPage() {
  const plans = await getPublicPlatformPlans()
  return <PlatformPricingDisplay plans={plans} />
}
