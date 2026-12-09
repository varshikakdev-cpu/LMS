'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import {
  IconArrowLeft,
  IconCalendarEvent,
  IconCheck,
  IconClock,
  IconCopy,
  IconExternalLink,
  IconShieldCheck,
  IconVideo,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { OnlineMeetingView } from '@/app/actions/online-meetings'

interface MeetingRoomClientProps {
  meeting: OnlineMeetingView
  participantName: string
  isModerator: boolean
  backHref: string
}

export function MeetingRoomClient({
  meeting,
  participantName,
  isModerator,
  backHref,
}: MeetingRoomClientProps) {
  const locale = useLocale()
  const [copied, setCopied] = useState(false)

  const jitsiUrl = `https://meet.jit.si/${encodeURIComponent(meeting.roomCode)}#config.prejoinPageEnabled=false&userInfo.displayName=${encodeURIComponent(participantName)}`
  const externalUrl = meeting.provider === 'builtin' ? jitsiUrl : meeting.meetingUrl

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      toast.success('Room link copied')
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Failed to copy link')
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6 h-[calc(100dvh-4rem)]" data-testid="meeting-room">
      {/* Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link href={`/${locale}${backHref}`}>
            <Button variant="ghost" size="sm" className="gap-1.5">
              <IconArrowLeft className="h-4 w-4" />
              Back
            </Button>
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold truncate">{meeting.title}</h1>
              <Badge variant="outline" className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {meeting.status === 'live' ? 'Live' : 'Ready'}
              </Badge>
              {isModerator && (
                <Badge variant="secondary" className="gap-1 text-[11px]">
                  <IconShieldCheck className="h-3 w-3" />
                  Host
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-0.5">
              {meeting.courseTitle && <span>Course: {meeting.courseTitle}</span>}
              <span className="inline-flex items-center gap-1">
                <IconCalendarEvent className="h-3.5 w-3.5" />
                {new Date(meeting.scheduledAt).toLocaleString()}
              </span>
              <span className="inline-flex items-center gap-1">
                <IconClock className="h-3.5 w-3.5" />
                {meeting.durationMinutes} min
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void handleCopy()}>
            {copied ? <IconCheck className="h-3.5 w-3.5 text-emerald-600" /> : <IconCopy className="h-3.5 w-3.5" />}
            Copy Link
          </Button>
          {externalUrl && (
            <a href={externalUrl} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="outline" className="gap-1.5">
                <IconExternalLink className="h-3.5 w-3.5" />
                Open in New Tab
              </Button>
            </a>
          )}
        </div>
      </div>

      {/* Main Content: Video Room + Agenda Sidebar */}
      <div className="grid flex-1 min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="relative min-h-[380px] overflow-hidden rounded-2xl border bg-zinc-950">
          {meeting.provider === 'builtin' ? (
            <iframe
              src={jitsiUrl}
              title={meeting.title}
              allow="camera; microphone; fullscreen; display-capture; autoplay"
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center text-white">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10">
                <IconVideo className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-bold">{meeting.title}</h2>
              <p className="mt-2 max-w-md text-sm text-zinc-300">
                This session uses an external meeting link ({meeting.provider.replace('_', ' ')}).
              </p>
              {meeting.meetingUrl && (
                <a href={meeting.meetingUrl} target="_blank" rel="noopener noreferrer" className="mt-6">
                  <Button size="lg" className="gap-2">
                    <IconExternalLink className="h-4 w-4" />
                    Launch External Meeting
                  </Button>
                </a>
              )}
            </div>
          )}
        </div>

        <Card className="flex flex-col overflow-hidden">
          <CardHeader className="border-b py-3 px-4">
            <CardTitle className="text-sm">Session Details & Instructions</CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4 overflow-y-auto text-sm">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Joined As
              </p>
              <p className="mt-0.5 font-medium">{participantName}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Host
              </p>
              <p className="mt-0.5 font-medium">{meeting.hostName}</p>
            </div>
            {meeting.description && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Agenda / Notes
                </p>
                <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground leading-relaxed">
                  {meeting.description}
                </p>
              </div>
            )}
            {meeting.adminNotes && (
              <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Admin Instructions
                </p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">
                  {meeting.adminNotes}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
