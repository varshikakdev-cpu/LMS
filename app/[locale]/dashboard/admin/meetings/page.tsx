import { redirect } from 'next/navigation'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { listAdminMeetingsPageData } from '@/app/actions/online-meetings'
import { MeetingsWorkspace } from '@/components/meetings/meetings-workspace'

export default async function AdminMeetingsPage() {
  const [userId, role] = await Promise.all([getCurrentUserId(), getUserRole()])
  if (!userId) redirect('/auth/login')
  if (role !== 'admin') redirect(`/dashboard/${role || 'student'}`)

  const { meetings, teachers, courses } = await listAdminMeetingsPageData()

  return (
    <MeetingsWorkspace
      mode="admin"
      meetings={meetings}
      teachers={teachers}
      courses={courses}
    />
  )
}
