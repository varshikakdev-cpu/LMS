import { getLocale } from 'next-intl/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getCompedOfferNotice } from '@/lib/billing/comped-offer-notice'
import { CompedOfferModal } from '@/components/shared/comped-offer-modal'

/**
 * Server wrapper rendered inside the Admin Dashboard layout. Fetches active
 * complimentary / internal billing offer metadata and renders nothing when no
 * unacknowledged offer is present.
 */
export async function CompedOfferBanner() {
  const tenantId = await getCurrentTenantId()
  if (!tenantId) return null

  const notice = await getCompedOfferNotice(tenantId)
  if (!notice) return null

  const locale = await getLocale()
  const formattedExpiryDate = notice.compedUntil
    ? new Date(notice.compedUntil).toLocaleDateString(locale, { dateStyle: 'long' })
    : null

  return <CompedOfferModal notice={notice} formattedExpiryDate={formattedExpiryDate} />
}
