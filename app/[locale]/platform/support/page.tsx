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
    <main className="min-w-0 flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8" data-testid="platform-support-page">
      <PlatformPageHeader
        title="Organization Requests & Tickets"
        description="Review and respond to upgrade requests, comped offers, custom domain help, and support tickets from organizations."
      />
      <PlatformSupportClient initialTickets={tickets} activeFilter={status || 'all'} />
    </main>
  )
}
