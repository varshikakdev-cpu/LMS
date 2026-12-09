import { redirect } from 'next/navigation'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { listTeacherMeetingsPageData } from '@/app/actions/online-meetings'
import { MeetingsWorkspace } from '@/components/meetings/meetings-workspace'

export default async function TeacherMeetingsPage() {
  const [userId, role] = await Promise.all([getCurrentUserId(), getUserRole()])
  if (!userId) redirect('/auth/login')
  if (role !== 'teacher' && role !== 'admin') redirect('/dashboard/student')

  const { meetings, courses } = await listTeacherMeetingsPageData()

  return (
    <MeetingsWorkspace
      mode="teacher"
      meetings={meetings}
      courses={courses}
    />
  )
}
