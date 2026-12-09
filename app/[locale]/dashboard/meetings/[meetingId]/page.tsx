import { notFound, redirect } from 'next/navigation'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { getMeetingRoomAccess } from '@/app/actions/online-meetings'
import { MeetingRoomClient } from '@/components/meetings/meeting-room-client'

export default async function LiveMeetingRoomPage({
  params,
}: {
  params: Promise<{ meetingId: string }>
}) {
  const userId = await getCurrentUserId()
  if (!userId) redirect('/auth/login')

  const { meetingId } = await params
  const { meeting, participantName, isModerator, backHref } = await getMeetingRoomAccess(meetingId)

  if (!meeting) {
    notFound()
  }

  return (
    <MeetingRoomClient
      meeting={meeting}
      participantName={participantName}
      isModerator={isModerator}
      backHref={backHref}
    />
  )
}
