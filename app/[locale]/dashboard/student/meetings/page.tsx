import { redirect } from 'next/navigation'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { listStudentMeetings } from '@/app/actions/online-meetings'
import { MeetingsWorkspace } from '@/components/meetings/meetings-workspace'

export default async function StudentMeetingsPage() {
  const userId = await getCurrentUserId()
  if (!userId) redirect('/auth/login')

  const meetings = await listStudentMeetings()

  return <MeetingsWorkspace mode="student" meetings={meetings} />
}
