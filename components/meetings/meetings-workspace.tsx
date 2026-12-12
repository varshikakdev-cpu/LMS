'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import {
  IconCalendarEvent,
  IconCheck,
  IconClock,
  IconCopy,
  IconExternalLink,
  IconMessageQuestion,
  IconPlayerPlay,
  IconPlus,
  IconSchool,
  IconUserCheck,
  IconVideo,
  IconX,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  adminFixTeacherRequest,
  adminScheduleTeacherMeet,
  teacherRequestAdminMeet,
  teacherScheduleStudentMeet,
  updateMeetingStatus,
  type MeetingProvider,
  type MeetingStatus,
  type OnlineMeetingView,
  type TenantCourseOption,
  type TenantTeacherOption,
} from '@/app/actions/online-meetings'

interface MeetingsWorkspaceProps {
  mode: 'admin' | 'teacher' | 'student'
  meetings: OnlineMeetingView[]
  teachers?: TenantTeacherOption[]
  courses?: TenantCourseOption[]
}

function defaultLocalDateTime(hoursFromNow = 2): string {
  const d = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000)
  d.setMinutes(0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function toInputDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return defaultLocalDateTime(2)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatWhen(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
}

function statusMeta(status: MeetingStatus): {
  label: string
  className: string
  pulse?: boolean
} {
  switch (status) {
    case 'live':
      return {
        label: 'Live Now',
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        pulse: true,
      }
    case 'requested':
      return {
        label: 'Instruction Requested',
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      }
    case 'completed':
      return {
        label: 'Completed',
        className: 'bg-muted text-muted-foreground border-border',
      }
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'bg-destructive/10 text-destructive border-destructive/20',
      }
    default:
      return {
        label: 'Scheduled',
        className: 'bg-primary/10 text-primary border-primary/20',
      }
  }
}

export function MeetingsWorkspace({
  mode,
  meetings,
  teachers = [],
  courses = [],
}: MeetingsWorkspaceProps) {
  const locale = useLocale()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const defaultTab =
    mode === 'admin' ? 'admin_teacher' : mode === 'teacher' ? 'teacher_student' : 'upcoming'
  const [tab, setTab] = useState<string>(defaultTab)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Modal state
  const [adminScheduleOpen, setAdminScheduleOpen] = useState(false)
  const [fixingMeeting, setFixingMeeting] = useState<OnlineMeetingView | null>(null)
  const [teacherClassOpen, setTeacherClassOpen] = useState(false)
  const [teacherRequestOpen, setTeacherRequestOpen] = useState(false)

  // Form fields (shared cleanly per active modal)
  const [selectedTeacherId, setSelectedTeacherId] = useState(teachers[0]?.userId ?? '')
  const [selectedCourseId, setSelectedCourseId] = useState(
    courses[0]?.courseId ? String(courses[0].courseId) : ''
  )
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [adminNotes, setAdminNotes] = useState('')
  const [scheduledAt, setScheduledAt] = useState(() => defaultLocalDateTime(2))
  const [durationMinutes, setDurationMinutes] = useState('45')
  const [provider, setProvider] = useState<MeetingProvider>('builtin')
  const [meetingUrl, setMeetingUrl] = useState('')

  const counts = useMemo(() => {
    const live = meetings.filter((m) => m.status === 'live').length
    const scheduled = meetings.filter((m) => m.status === 'scheduled').length
    const requested = meetings.filter(
      (m) => m.meetingType === 'admin_teacher' && m.status === 'requested'
    ).length
    const completed = meetings.filter((m) => m.status === 'completed').length
    return { live, scheduled, requested, completed }
  }, [meetings])

  const filteredMeetings = useMemo(() => {
    if (mode === 'admin') {
      if (tab === 'requests') {
        return meetings.filter(
          (m) => m.meetingType === 'admin_teacher' && m.status === 'requested'
        )
      }
      if (tab === 'admin_teacher') {
        return meetings.filter((m) => m.meetingType === 'admin_teacher')
      }
      return meetings.filter((m) => m.meetingType === 'teacher_student')
    }

    if (mode === 'teacher') {
      return meetings.filter((m) => m.meetingType === tab)
    }

    if (tab === 'upcoming') {
      return meetings.filter((m) => m.status === 'live' || m.status === 'scheduled')
    }
    return meetings.filter((m) => m.status === 'completed')
  }, [meetings, mode, tab])

  const resetForm = (hoursAhead = 2) => {
    setTitle('')
    setDescription('')
    setAdminNotes('')
    setScheduledAt(defaultLocalDateTime(hoursAhead))
    setDurationMinutes('45')
    setProvider('builtin')
    setMeetingUrl('')
  }

  const openFixModal = (meeting: OnlineMeetingView) => {
    setFixingMeeting(meeting)
    setScheduledAt(toInputDateTime(meeting.scheduledAt))
    setDurationMinutes(String(meeting.durationMinutes))
    setProvider(meeting.provider)
    setMeetingUrl(meeting.meetingUrl || '')
    setAdminNotes(meeting.adminNotes || '')
  }

  const handleCopyLink = async (meeting: OnlineMeetingView) => {
    const shareUrl = `${window.location.origin}/${locale}/dashboard/meetings/${meeting.id}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopiedId(meeting.id)
      toast.success('Meeting link copied')
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      toast.error('Unable to copy link')
    }
  }

  const handleAdminSchedule = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await adminScheduleTeacherMeet({
        teacherId: selectedTeacherId,
        title,
        description,
        adminNotes,
        scheduledAt: new Date(scheduledAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        provider,
        meetingUrl,
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to schedule meeting')
        return
      }
      toast.success('Teacher online meet scheduled')
      setAdminScheduleOpen(false)
      resetForm()
      router.refresh()
    })
  }

  const handleAdminFix = (e: React.FormEvent) => {
    e.preventDefault()
    if (!fixingMeeting) return
    startTransition(async () => {
      const res = await adminFixTeacherRequest({
        meetingId: fixingMeeting.id,
        scheduledAt: new Date(scheduledAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        provider,
        meetingUrl,
        adminNotes,
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to confirm meeting')
        return
      }
      toast.success('Online meet fixed & confirmed for teacher')
      setFixingMeeting(null)
      resetForm()
      router.refresh()
    })
  }

  const handleTeacherScheduleStudent = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await teacherScheduleStudentMeet({
        courseId: Number(selectedCourseId),
        title,
        description,
        scheduledAt: new Date(scheduledAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        provider,
        meetingUrl,
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to schedule student meet')
        return
      }
      toast.success('Scheduled online meet for students')
      setTeacherClassOpen(false)
      resetForm()
      router.refresh()
    })
  }

  const handleTeacherRequestAdmin = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await teacherRequestAdminMeet({
        title,
        description,
        preferredAt: new Date(scheduledAt).toISOString(),
        durationMinutes: Number(durationMinutes),
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to send request')
        return
      }
      toast.success('Instruction meet requested from Admin')
      setTeacherRequestOpen(false)
      setTab('admin_teacher')
      resetForm()
      router.refresh()
    })
  }

  const handleStatusChange = (meetingId: string, status: MeetingStatus) => {
    startTransition(async () => {
      const res = await updateMeetingStatus({ meetingId, status })
      if (!res.ok) {
        toast.error(res.error || 'Update failed')
        return
      }
      toast.success(`Meeting marked ${status}`)
      router.refresh()
    })
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-6 lg:p-8" data-testid="meetings-workspace">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <IconVideo className="h-5 w-5" />
            </span>
            {mode === 'admin'
              ? 'Online Meets & Teacher Instructions'
              : mode === 'teacher'
                ? 'Scheduled Online Meets'
                : 'Live Online Classes'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === 'admin'
              ? 'Fix scheduled online meets for teachers requesting instructions and oversee live student classes.'
              : mode === 'teacher'
                ? 'Schedule live online meets for your course students or request an instruction meet with Admin.'
                : 'Join scheduled live online classes and Q&A sessions hosted by your instructors.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'admin' && (
            <Button
              onClick={() => {
                resetForm(2)
                setAdminScheduleOpen(true)
              }}
              disabled={teachers.length === 0}
              data-testid="admin-schedule-teacher-meet-btn"
              className="gap-2"
            >
              <IconPlus className="h-4 w-4" />
              Schedule Teacher Meet
            </Button>
          )}

          {mode === 'teacher' && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  resetForm(24)
                  setTeacherRequestOpen(true)
                }}
                data-testid="teacher-request-admin-meet-btn"
                className="gap-2"
              >
                <IconMessageQuestion className="h-4 w-4" />
                Ask Admin Instruction
              </Button>
              <Button
                onClick={() => {
                  resetForm(2)
                  setTeacherClassOpen(true)
                }}
                disabled={courses.length === 0}
                data-testid="teacher-schedule-student-meet-btn"
                className="gap-2"
              >
                <IconPlus className="h-4 w-4" />
                Schedule Student Meet
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Live Now</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{counts.live}</p>
            </div>
            <div className="h-9 w-9 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <IconPlayerPlay className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Scheduled</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{counts.scheduled}</p>
            </div>
            <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <IconCalendarEvent className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
        {mode !== 'student' ? (
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Instruction Requests
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{counts.requested}</p>
              </div>
              <div className="h-9 w-9 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center">
                <IconMessageQuestion className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Total Classes</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{meetings.length}</p>
              </div>
              <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <IconSchool className="h-4 w-4" />
              </div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Completed</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{counts.completed}</p>
            </div>
            <div className="h-9 w-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center">
              <IconCheck className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        {mode === 'admin' && (
          <>
            <Button
              size="sm"
              variant={tab === 'admin_teacher' ? 'default' : 'ghost'}
              onClick={() => setTab('admin_teacher')}
            >
              Teacher Instruction Meets
            </Button>
            <Button
              size="sm"
              variant={tab === 'requests' ? 'default' : 'ghost'}
              onClick={() => setTab('requests')}
              data-testid="admin-requests-tab"
            >
              Pending Requests ({counts.requested})
            </Button>
            <Button
              size="sm"
              variant={tab === 'teacher_student' ? 'default' : 'ghost'}
              onClick={() => setTab('teacher_student')}
            >
              Student Class Meets
            </Button>
          </>
        )}

        {mode === 'teacher' && (
          <>
            <Button
              size="sm"
              variant={tab === 'teacher_student' ? 'default' : 'ghost'}
              onClick={() => setTab('teacher_student')}
            >
              Student Class Meets
            </Button>
            <Button
              size="sm"
              variant={tab === 'admin_teacher' ? 'default' : 'ghost'}
              onClick={() => setTab('admin_teacher')}
              data-testid="teacher-admin-meets-tab"
            >
              Admin Instruction Meets
            </Button>
          </>
        )}

        {mode === 'student' && (
          <>
            <Button
              size="sm"
              variant={tab === 'upcoming' ? 'default' : 'ghost'}
              onClick={() => setTab('upcoming')}
            >
              Upcoming & Live
            </Button>
            <Button
              size="sm"
              variant={tab === 'past' ? 'default' : 'ghost'}
              onClick={() => setTab('past')}
            >
              Past Sessions
            </Button>
          </>
        )}
      </div>

      {/* Meeting Cards */}
      {filteredMeetings.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
              <IconVideo className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-base font-semibold">No online meets in this view</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {mode === 'admin'
                ? 'Schedule an online meet with a teacher or approve a pending instruction request.'
                : mode === 'teacher'
                  ? 'Schedule a live online class for your students or ask Admin for an instruction meet.'
                  : 'Upcoming live classes scheduled by your instructors will appear here.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredMeetings.map((m) => {
            const meta = statusMeta(m.status)
            const joinHref = `/${locale}/dashboard/meetings/${m.id}`
            const canJoin = m.status === 'scheduled' || m.status === 'live'
            const isHostOrAdmin = mode === 'admin' || (mode === 'teacher' && m.meetingType === 'teacher_student')

            return (
              <Card
                key={m.id}
                data-testid="meeting-card"
                className="overflow-hidden transition-shadow hover:shadow-md"
              >
                <CardContent className="p-5 flex flex-col gap-4 h-full justify-between">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <Badge variant="outline" className={cn('gap-1.5', meta.className)}>
                            {meta.pulse && (
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            )}
                            {meta.label}
                          </Badge>
                          {m.courseTitle && (
                            <Badge variant="secondary" className="text-[11px]">
                              {m.courseTitle}
                            </Badge>
                          )}
                          {m.meetingType === 'admin_teacher' && (
                            <Badge variant="secondary" className="text-[11px] gap-1">
                              <IconUserCheck className="h-3 w-3" />
                              {m.targetName || 'Teacher'}
                            </Badge>
                          )}
                        </div>
                        <h3 className="text-base font-semibold leading-snug">{m.title}</h3>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <IconCalendarEvent className="h-3.5 w-3.5 text-primary" />
                        {formatWhen(m.scheduledAt)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <IconClock className="h-3.5 w-3.5" />
                        {m.durationMinutes} min
                      </span>
                      <span>Host: {m.hostName}</span>
                      <span>Attended: {m.attendanceCount}</span>
                    </div>

                    {m.description && (
                      <p className="text-xs text-muted-foreground leading-relaxed bg-muted/40 rounded-lg p-2.5">
                        {m.description}
                      </p>
                    )}

                    {m.adminNotes && (
                      <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-xs">
                        <span className="font-semibold text-primary">Admin Instructions: </span>
                        <span className="text-foreground">{m.adminNotes}</span>
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {mode === 'admin' && m.meetingType === 'admin_teacher' && m.status === 'requested' && (
                        <Button
                          size="sm"
                          onClick={() => openFixModal(m)}
                          data-testid="admin-fix-request-btn"
                          className="h-8 gap-1.5"
                        >
                          <IconCheck className="h-3.5 w-3.5" />
                          Fix Time & Approve
                        </Button>
                      )}

                      {canJoin && (
                        <Link href={joinHref}>
                          <Button size="sm" variant={m.status === 'live' ? 'default' : 'default'} className="h-8 gap-1.5">
                            <IconVideo className="h-3.5 w-3.5" />
                            {m.status === 'live' ? 'Join Live Room' : 'Open Meet Room'}
                          </Button>
                        </Link>
                      )}

                      {m.meetingUrl && (
                        <a href={m.meetingUrl} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="outline" className="h-8 gap-1">
                            <IconExternalLink className="h-3.5 w-3.5" />
                            External
                          </Button>
                        </a>
                      )}

                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-xs"
                        onClick={() => void handleCopyLink(m)}
                      >
                        {copiedId === m.id ? (
                          <IconCheck className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <IconCopy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>

                    {isHostOrAdmin && (m.status === 'scheduled' || m.status === 'live') && (
                      <div className="flex items-center gap-1">
                        {m.status === 'scheduled' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            disabled={isPending}
                            onClick={() => handleStatusChange(m.id, 'live')}
                          >
                            Go Live
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          disabled={isPending}
                          onClick={() => handleStatusChange(m.id, 'completed')}
                        >
                          Done
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                          disabled={isPending}
                          onClick={() => handleStatusChange(m.id, 'cancelled')}
                        >
                          <IconX className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Admin: Schedule New Teacher Instruction Meet */}
      <Dialog open={adminScheduleOpen} onOpenChange={setAdminScheduleOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Schedule Online Meet for Teacher</DialogTitle>
            <DialogDescription>
              Set a time, room provider, and clear instruction notes for the teacher.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdminSchedule} className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="admin-teacher-select">Teacher / Staff</Label>
              <select
                id="admin-teacher-select"
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                required
              >
                {teachers.map((t) => (
                  <option key={t.userId} value={t.userId}>
                    {t.fullName} ({t.email || t.role})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-meet-title">Topic / Title</Label>
              <Input
                id="admin-meet-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Course Rubric & Teaching Guidelines"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="admin-meet-when">Date & Time</Label>
                <Input
                  id="admin-meet-when"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="admin-meet-duration">Duration (min)</Label>
                <Input
                  id="admin-meet-duration"
                  type="number"
                  min={10}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="admin-meet-provider">Meeting Room</Label>
                <select
                  id="admin-meet-provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as MeetingProvider)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="builtin">Built-in HD Video Room</option>
                  <option value="google_meet">Google Meet Link</option>
                  <option value="zoom">Zoom Link</option>
                  <option value="custom">Custom Link</option>
                </select>
              </div>
              {provider !== 'builtin' && (
                <div className="grid gap-1.5">
                  <Label htmlFor="admin-meet-url">Meeting URL</Label>
                  <Input
                    id="admin-meet-url"
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    required
                  />
                </div>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-meet-notes">Admin Instructions</Label>
              <Textarea
                id="admin-meet-notes"
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Instructions or agenda items to cover with the teacher..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdminScheduleOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Scheduling...' : 'Confirm & Schedule'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Admin: Fix & Approve Teacher Instruction Request */}
      <Dialog open={Boolean(fixingMeeting)} onOpenChange={(open) => !open && setFixingMeeting(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Fix Online Meet for Teacher</DialogTitle>
            <DialogDescription>
              {fixingMeeting?.targetName} requested: &ldquo;{fixingMeeting?.title}&rdquo;
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdminFix} className="space-y-4">
            {fixingMeeting?.description && (
              <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Teacher&apos;s question: </span>
                {fixingMeeting.description}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="fix-meet-when">Confirmed Date & Time</Label>
                <Input
                  id="fix-meet-when"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="fix-meet-duration">Duration (min)</Label>
                <Input
                  id="fix-meet-duration"
                  type="number"
                  min={10}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="fix-meet-provider">Meeting Room</Label>
                <select
                  id="fix-meet-provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as MeetingProvider)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="builtin">Built-in HD Video Room</option>
                  <option value="google_meet">Google Meet Link</option>
                  <option value="zoom">Zoom Link</option>
                  <option value="custom">Custom Link</option>
                </select>
              </div>
              {provider !== 'builtin' && (
                <div className="grid gap-1.5">
                  <Label htmlFor="fix-meet-url">Meeting URL</Label>
                  <Input
                    id="fix-meet-url"
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    required
                  />
                </div>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="fix-meet-notes">Admin Instructions / Preparation</Label>
              <Textarea
                id="fix-meet-notes"
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Instructions for the teacher before joining..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFixingMeeting(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending} data-testid="admin-fix-submit-btn">
                {isPending ? 'Saving...' : 'Fix & Schedule Meet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Teacher: Schedule Live Class for Course Students */}
      <Dialog open={teacherClassOpen} onOpenChange={setTeacherClassOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Schedule Online Meet for Students</DialogTitle>
            <DialogDescription>
              All enrolled students in the selected course can join from their dashboard.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTeacherScheduleStudent} className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="teacher-course-select">Course</Label>
              <select
                id="teacher-course-select"
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                required
              >
                {courses.map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="teacher-class-title">Session Title</Label>
              <Input
                id="teacher-class-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Live Workshop & Q&A"
                data-testid="teacher-meet-title-input"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="teacher-class-when">Date & Time</Label>
                <Input
                  id="teacher-class-when"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="teacher-class-duration">Duration (min)</Label>
                <Input
                  id="teacher-class-duration"
                  type="number"
                  min={10}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="teacher-class-provider">Meeting Room</Label>
                <select
                  id="teacher-class-provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as MeetingProvider)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="builtin">Built-in HD Video Room</option>
                  <option value="google_meet">Google Meet Link</option>
                  <option value="zoom">Zoom Link</option>
                  <option value="custom">Custom Link</option>
                </select>
              </div>
              {provider !== 'builtin' && (
                <div className="grid gap-1.5">
                  <Label htmlFor="teacher-class-url">Meeting URL</Label>
                  <Input
                    id="teacher-class-url"
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    required
                  />
                </div>
              )}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="teacher-class-desc">Agenda / Notes for Students</Label>
              <Textarea
                id="teacher-class-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Topics we will cover and any files to review beforehand..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTeacherClassOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending} data-testid="teacher-meet-submit-btn">
                {isPending ? 'Scheduling...' : 'Schedule Student Meet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Teacher: Request Instruction Meet with Admin */}
      <Dialog open={teacherRequestOpen} onOpenChange={setTeacherRequestOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Request Online Meet with Admin</DialogTitle>
            <DialogDescription>
              Ask your organization admin for instructions, course review, or scheduling help.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTeacherRequestAdmin} className="space-y-4">
            <div className="grid gap-1.5">
              <Label htmlFor="req-title">Subject</Label>
              <Input
                id="req-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Need instruction on grading final exams"
                data-testid="teacher-req-title-input"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="req-when">Preferred Date & Time</Label>
                <Input
                  id="req-when"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="req-duration">Duration (min)</Label>
                <Input
                  id="req-duration"
                  type="number"
                  min={15}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="req-desc">What instruction do you need?</Label>
              <Textarea
                id="req-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your question so Admin can prepare instructions..."
                data-testid="teacher-req-desc-input"
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTeacherRequestOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending} data-testid="teacher-req-submit-btn">
                {isPending ? 'Sending...' : 'Request Meet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
