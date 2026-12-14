import { redirect } from 'next/navigation'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getAcademyWorkspaceState } from '@/app/actions/admin/academy-workspace'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { AcademyWorkspaceClient } from './academy-workspace-client'

export const dynamic = 'force-dynamic'

export default async function AdminAcademyWorkspacePage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard')
  }

  const initialState = await getAcademyWorkspaceState()

  return (
    <PageShell>
      <AdminBreadcrumb items={[{ label: 'AI Academy' }]} />
      <PageHeader
        title="AI Academy"
        description="Turn an education business idea into a launch-ready academy across Course Architect, Page Architect, Pricing, Marketing, CRM, and Aristotle AI Tutor."
      />
      <AcademyWorkspaceClient initialState={initialState} />
    </PageShell>
  )
}
