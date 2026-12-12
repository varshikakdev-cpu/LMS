import { getTenantSupportTickets } from '@/app/actions/platform-tickets'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { SupportTicketsClient } from './support-client'

export const dynamic = 'force-dynamic'

export default async function AdminSupportPage() {
  const tickets = await getTenantSupportTickets()

  return (
    <PageShell variant="wide">
      <AdminBreadcrumb
        items={[
          { label: 'Admin', href: '/dashboard/admin' },
          { label: 'Support & Requests' },
        ]}
      />
      <PageHeader
        title="Platform Support & Requests"
        description="Submit requests directly to the Super Admin team for plan upgrades, comped offers, custom domains, billing, or technical help."
      />
      <SupportTicketsClient initialTickets={tickets} />
    </PageShell>
  )
}
