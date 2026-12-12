import { getAllPlatformSupportTickets } from '@/app/actions/platform-tickets'
import { PlatformPageHeader } from '@/components/platform/page-header'
import { PlatformSupportClient } from './support-client'

export const dynamic = 'force-dynamic'

export default async function PlatformSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>
}) {
  const { status } = await searchParams
  const tickets = await getAllPlatformSupportTickets(status)

  return (
    <div className="space-y-6">
      <PlatformPageHeader
        title="Organization Requests & Tickets"
        description="Review and respond to upgrade requests, comped offers, custom domain help, and support tickets from organizations."
      />
      <PlatformSupportClient initialTickets={tickets} activeFilter={status || 'all'} />
    </div>
  )
}
