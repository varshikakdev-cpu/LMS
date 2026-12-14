import { redirect } from 'next/navigation'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getAdminPlacementsDesk } from '@/app/actions/admin/placements'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { AdminPlacementsClient } from './placements-client'

export const dynamic = 'force-dynamic'

export default async function AdminPlacementsPage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard')
  }

  const data = await getAdminPlacementsDesk()

  return (
    <PageShell>
      <AdminBreadcrumb items={[{ label: 'Placements' }]} />
      <PageHeader
        title="Career & Placements"
        description="Post organization-scoped job and internship opportunities and view opted-in student portfolios."
      />
      <AdminPlacementsClient
        opportunities={data.opportunities}
        optedInStudents={data.optedInStudents}
        applicationCounts={data.applicationCounts}
      />
    </PageShell>
  )
}
