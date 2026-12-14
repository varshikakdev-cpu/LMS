import { redirect } from 'next/navigation'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { getStudentCareerWorkspace } from '@/app/actions/student/career'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { StudentCareerClient } from './career-client'

export const dynamic = 'force-dynamic'

export default async function StudentCareerPage() {
  const userId = await getCurrentUserId()
  if (!userId) {
    redirect('/auth/login')
  }

  const data = await getStudentCareerWorkspace()

  return (
    <PageShell>
      <PageHeader
        title="Career & Placements"
        description="Build your verified skills portfolio, prepare for interviews with Aristotle, and track academy placement opportunities."
      />
      <StudentCareerClient
        initialProfile={data.profile}
        certificates={data.certificates}
        opportunities={data.opportunities}
        initialApplications={data.applications}
      />
    </PageShell>
  )
}
