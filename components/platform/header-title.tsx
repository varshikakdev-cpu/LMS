'use client'

import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'

/** Section path segment -> key in the `platform.sidebar` namespace. */
const SECTION_KEYS: Record<string, string> = {
  '': 'overview',
  tenants: 'schools',
  marketplace: 'marketplace',
  support: 'support',
  revenue: 'revenue',
  payouts: 'payouts',
  referrals: 'referrals',
  billing: 'paymentRequests',
  'billing-health': 'billingHealth',
  plans: 'plans',
  'bank-accounts': 'bankAccounts',
  webhooks: 'webhooks',
}

/**
 * The top bar names the section the operator is in. The sidebar header already
 * says "Platform", so repeating it here told them nothing.
 */
export function PlatformHeaderTitle() {
  const t = useTranslations('platform.sidebar')
  const tNav = useTranslations('userNav')
  const pathname = usePathname()
  const afterPlatform = pathname.replace(/^\/(en|es|ta)/, '').replace(/^\/platform\/?/, '')
  const section = afterPlatform.split('/')[0] ?? ''
  const label =
    section === 'profile'
      ? tNav('profile')
      : section === 'settings'
        ? tNav('settings')
        : t(SECTION_KEYS[section] ?? 'brand')
  return (
    <span className="text-sm font-medium" aria-current="page">
      {label}
    </span>
  )
}
