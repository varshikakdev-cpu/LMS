'use server'

import crypto from 'crypto'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { resolveCourseAccessState } from '@/lib/services/course-access'

export type MeetingType = 'admin_teacher' | 'teacher_student'
export type MeetingProvider = 'builtin' | 'google_meet' | 'zoom' | 'custom'
export type MeetingStatus = 'requested' | 'scheduled' | 'live' | 'completed' | 'cancelled'

export interface OnlineMeetingView {
  id: string
  meetingType: MeetingType
  title: string
  description: string | null
  courseId: number | null
  courseTitle: string | null
  hostUserId: string
  hostName: string
  targetUserId: string | null
  targetName: string | null
  scheduledAt: string
  durationMinutes: number
  provider: MeetingProvider
  meetingUrl: string | null
  roomCode: string
  status: MeetingStatus
  adminNotes: string | null
  attendanceCount: number
  createdAt: string
}

export interface TenantTeacherOption {
  userId: string
  fullName: string
  email: string
  role: 'teacher' | 'admin'
}

export interface TenantCourseOption {
  courseId: number
  title: string
}

export interface ActionResult<T = unknown> {
  ok: boolean
  error?: string
  data?: T
}

function makeRoomCode(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex')
  const cleanPrefix = prefix.replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 16) || 'meet'
  return `lms-${cleanPrefix}-${rand}`
}

function normalizeMeetingUrl(provider: MeetingProvider, rawUrl?: string | null): string | null {
  if (provider === 'builtin') return null
  const trimmed = rawUrl?.trim() || ''
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

async function hydrateMeetings(
  supabase: ReturnType<typeof createAdminClient>,
  rows: Array<{
    id: string
    meeting_type: string
    title: string
    description: string | null
    course_id: number | null
    host_user_id: string
    target_user_id: string | null
    scheduled_at: string
    duration_minutes: number
    provider: string
    meeting_url: string | null
    room_code: string
    status: string
    admin_notes: string | null
    created_at: string
    courses?: { title: string } | { title: string }[] | null
  }>
): Promise<OnlineMeetingView[]> {
  if (rows.length === 0) return []

  const userIds = Array.from(
    new Set(
      rows.flatMap((r) => [r.host_user_id, r.target_user_id].filter((id): id is string => Boolean(id)))
    )
  )

  const { data: profiles } =
    userIds.length > 0
      ? await supabase.from('profiles').select('id, full_name').in('id', userIds)
      : { data: [] }

  const nameById = new Map<string, string>(
    (profiles ?? []).map((p) => [p.id, p.full_name || 'Member'])
  )

  const attendanceByMeeting = new Map<string, number>()
  const meetingIds = rows.map((r) => r.id)
  if (meetingIds.length > 0) {
    try {
      const { data: attRows } = await supabase
        .from('meeting_attendance')
        .select('meeting_id')
        .in('meeting_id', meetingIds)
        .limit(5000)
      for (const a of attRows ?? []) {
        attendanceByMeeting.set(a.meeting_id, (attendanceByMeeting.get(a.meeting_id) ?? 0) + 1)
      }
    } catch {
      // Ignore if attendance table is unavailable
    }
  }

  return rows.map((r) => {
    const courseRel = Array.isArray(r.courses) ? r.courses[0] : r.courses
    return {
      id: r.id,
      meetingType: r.meeting_type as MeetingType,
      title: r.title,
      description: r.description,
      courseId: r.course_id,
      courseTitle: courseRel?.title ?? null,
      hostUserId: r.host_user_id,
      hostName: nameById.get(r.host_user_id) || 'Instructor',
      targetUserId: r.target_user_id,
      targetName: r.target_user_id ? nameById.get(r.target_user_id) || 'Teacher' : null,
      scheduledAt: r.scheduled_at,
      durationMinutes: r.duration_minutes,
      provider: (r.provider || 'builtin') as MeetingProvider,
      meetingUrl: r.meeting_url,
      roomCode: r.room_code,
      status: r.status as MeetingStatus,
      adminNotes: r.admin_notes,
      attendanceCount: attendanceByMeeting.get(r.id) ?? 0,
      createdAt: r.created_at,
    }
  })
}

export async function listAdminMeetingsPageData(): Promise<{
  meetings: OnlineMeetingView[]
  teachers: TenantTeacherOption[]
  courses: TenantCourseOption[]
}> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || role !== 'admin') return { meetings: [], teachers: [], courses: [] }

  const supabase = createAdminClient()

  const [{ data: meetingRows }, { data: staffRows }, { data: courseRows }] = await Promise.all([
    supabase
      .from('online_meetings')
      .select('*, courses(title)')
      .eq('tenant_id', tenantId)
      .order('scheduled_at', { ascending: true }),
    supabase
      .from('tenant_users')
      .select('user_id, role')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .in('role', ['teacher', 'admin']),
    supabase
      .from('courses')
      .select('course_id, title')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
  ])

  const staffIds = (staffRows ?? []).map((s) => s.user_id)
  const [{ data: profiles }, { data: authList }] = await Promise.all([
    staffIds.length > 0
      ? supabase.from('profiles').select('id, full_name').in('id', staffIds)
      : Promise.resolve({ data: [] }),
    supabase.auth.admin.listUsers({ perPage: 200 }),
  ])

  const profileMap = new Map((profiles ?? []).map((p) => [p.id, p.full_name]))
  const emailMap = new Map((authList?.users ?? []).map((u) => [u.id, u.email || '']))

  const teachers: TenantTeacherOption[] = (staffRows ?? []).map((s) => ({
    userId: s.user_id,
    fullName: profileMap.get(s.user_id) || emailMap.get(s.user_id) || 'Teacher',
    email: emailMap.get(s.user_id) || '',
    role: s.role as 'teacher' | 'admin',
  }))

  const meetings = await hydrateMeetings(supabase, meetingRows ?? [])
  const courses: TenantCourseOption[] = (courseRows ?? []).map((c) => ({
    courseId: c.course_id,
    title: c.title,
  }))

  return { meetings, teachers, courses }
}

export async function listTeacherMeetingsPageData(): Promise<{
  meetings: OnlineMeetingView[]
  courses: TenantCourseOption[]
}> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || (role !== 'teacher' && role !== 'admin')) {
    return { meetings: [], courses: [] }
  }

  const supabase = createAdminClient()

  let courseQuery = supabase
    .from('courses')
    .select('course_id, title')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (role === 'teacher') {
    courseQuery = courseQuery.eq('author_id', userId)
  }

  const [{ data: meetingRows }, { data: courseRows }] = await Promise.all([
    supabase
      .from('online_meetings')
      .select('*, courses(title)')
      .eq('tenant_id', tenantId)
      .order('scheduled_at', { ascending: true }),
    courseQuery,
  ])

  const filtered = (meetingRows ?? []).filter((m) => {
    if (role === 'admin') return true
    if (m.meeting_type === 'teacher_student') {
      return m.host_user_id === userId
    }
    return m.target_user_id === userId || m.requested_by === userId || m.host_user_id === userId
  })

  const meetings = await hydrateMeetings(supabase, filtered)
  const courses: TenantCourseOption[] = (courseRows ?? []).map((c) => ({
    courseId: c.course_id,
    title: c.title,
  }))

  return { meetings, courses }
}

export async function listStudentMeetings(courseIdFilter?: number): Promise<OnlineMeetingView[]> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) return []

  const supabase = createAdminClient()
  let query = supabase
    .from('online_meetings')
    .select('*, courses(title)')
    .eq('tenant_id', tenantId)
    .eq('meeting_type', 'teacher_student')
    .in('status', ['scheduled', 'live', 'completed'])
    .order('scheduled_at', { ascending: true })

  if (courseIdFilter && Number.isFinite(courseIdFilter)) {
    query = query.eq('course_id', courseIdFilter)
  }

  const { data: rows } = await query
  if (!rows || rows.length === 0) return []

  const uniqueCourseIds = Array.from(
    new Set(rows.map((r) => r.course_id).filter((id): id is number => id !== null))
  )

  const accessChecks = await Promise.all(
    uniqueCourseIds.map(async (cid) => ({
      courseId: cid,
      granted: (await resolveCourseAccessState(supabase, userId, cid)) === 'granted',
    }))
  )
  const allowedCourses = new Set(accessChecks.filter((c) => c.granted).map((c) => c.courseId))

  const visibleRows = rows.filter((r) => r.course_id !== null && allowedCourses.has(r.course_id))
  return hydrateMeetings(supabase, visibleRows)
}

export async function adminScheduleTeacherMeet(input: {
  teacherId: string
  title: string
  description?: string
  adminNotes?: string
  scheduledAt: string
  durationMinutes: number
  provider: MeetingProvider
  meetingUrl?: string
}): Promise<ActionResult<{ id: string }>> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || role !== 'admin') return { ok: false, error: 'Admin access required' }

  const title = input.title.trim()
  if (!title) return { ok: false, error: 'Meeting title is required' }

  const scheduledDate = new Date(input.scheduledAt)
  if (Number.isNaN(scheduledDate.getTime())) {
    return { ok: false, error: 'Valid scheduled date & time is required' }
  }

  const duration = Math.min(480, Math.max(10, Number(input.durationMinutes) || 30))
  const meetingUrl = normalizeMeetingUrl(input.provider, input.meetingUrl)
  if (input.provider !== 'builtin' && !meetingUrl) {
    return { ok: false, error: 'Please enter a valid https:// meeting URL' }
  }

  const supabase = createAdminClient()
  const { data: targetMember } = await supabase
    .from('tenant_users')
    .select('user_id')
    .eq('tenant_id', tenantId)
    .eq('user_id', input.teacherId)
    .eq('status', 'active')
    .in('role', ['teacher', 'admin'])
    .maybeSingle()

  if (!targetMember) return { ok: false, error: 'Selected teacher is not active in this organization' }

  const { data, error } = await supabase
    .from('online_meetings')
    .insert({
      tenant_id: tenantId,
      meeting_type: 'admin_teacher',
      title,
      description: input.description?.trim() || null,
      admin_notes: input.adminNotes?.trim() || null,
      host_user_id: userId,
      target_user_id: input.teacherId,
      scheduled_at: scheduledDate.toISOString(),
      duration_minutes: duration,
      provider: input.provider,
      meeting_url: meetingUrl,
      room_code: makeRoomCode('admin'),
      status: 'scheduled',
    })
    .select('id')
    .single()

  if (error || !data) return { ok: false, error: 'Failed to schedule teacher meeting' }

  revalidatePath('/[locale]/dashboard/admin/meetings', 'page')
  revalidatePath('/[locale]/dashboard/teacher/meetings', 'page')
  return { ok: true, data: { id: data.id } }
}

export async function adminFixTeacherRequest(input: {
  meetingId: string
  scheduledAt: string
  durationMinutes: number
  provider: MeetingProvider
  meetingUrl?: string
  adminNotes?: string
}): Promise<ActionResult> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || role !== 'admin') return { ok: false, error: 'Admin access required' }

  const scheduledDate = new Date(input.scheduledAt)
  if (Number.isNaN(scheduledDate.getTime())) {
    return { ok: false, error: 'Valid scheduled date & time is required' }
  }

  const duration = Math.min(480, Math.max(10, Number(input.durationMinutes) || 30))
  const meetingUrl = normalizeMeetingUrl(input.provider, input.meetingUrl)
  if (input.provider !== 'builtin' && !meetingUrl) {
    return { ok: false, error: 'Please enter a valid https:// meeting URL' }
  }

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('online_meetings')
    .update({
      host_user_id: userId,
      scheduled_at: scheduledDate.toISOString(),
      duration_minutes: duration,
      provider: input.provider,
      meeting_url: meetingUrl,
      admin_notes: input.adminNotes?.trim() || null,
      status: 'scheduled',
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.meetingId)
    .eq('tenant_id', tenantId)
    .eq('meeting_type', 'admin_teacher')

  if (error) return { ok: false, error: 'Failed to confirm & schedule meeting' }

  revalidatePath('/[locale]/dashboard/admin/meetings', 'page')
  revalidatePath('/[locale]/dashboard/teacher/meetings', 'page')
  return { ok: true }
}

export async function teacherRequestAdminMeet(input: {
  title: string
  description: string
  preferredAt: string
  durationMinutes: number
}): Promise<ActionResult<{ id: string }>> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || (role !== 'teacher' && role !== 'admin')) {
    return { ok: false, error: 'Instructor access required' }
  }

  const title = input.title.trim()
  const description = input.description.trim()
  if (!title || !description) {
    return { ok: false, error: 'Please provide a topic and what instruction you need' }
  }

  const preferredDate = new Date(input.preferredAt)
  if (Number.isNaN(preferredDate.getTime())) {
    return { ok: false, error: 'Please choose a valid preferred date & time' }
  }

  const supabase = createAdminClient()
  const { data: adminMember } = await supabase
    .from('tenant_users')
    .select('user_id')
    .eq('tenant_id', tenantId)
    .eq('role', 'admin')
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  const { data, error } = await supabase
    .from('online_meetings')
    .insert({
      tenant_id: tenantId,
      meeting_type: 'admin_teacher',
      title,
      description,
      host_user_id: adminMember?.user_id || userId,
      target_user_id: userId,
      requested_by: userId,
      scheduled_at: preferredDate.toISOString(),
      duration_minutes: Math.min(240, Math.max(15, Number(input.durationMinutes) || 30)),
      provider: 'builtin',
      room_code: makeRoomCode('inst'),
      status: 'requested',
    })
    .select('id')
    .single()

  if (error || !data) return { ok: false, error: 'Failed to submit instruction meet request' }

  revalidatePath('/[locale]/dashboard/admin/meetings', 'page')
  revalidatePath('/[locale]/dashboard/teacher/meetings', 'page')
  return { ok: true, data: { id: data.id } }
}

export async function teacherScheduleStudentMeet(input: {
  courseId: number
  title: string
  description?: string
  scheduledAt: string
  durationMinutes: number
  provider: MeetingProvider
  meetingUrl?: string
}): Promise<ActionResult<{ id: string }>> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || (role !== 'teacher' && role !== 'admin')) {
    return { ok: false, error: 'Instructor access required' }
  }

  const title = input.title.trim()
  const courseId = Number(input.courseId)
  if (!title || !Number.isFinite(courseId)) {
    return { ok: false, error: 'Course and meeting title are required' }
  }

  const scheduledDate = new Date(input.scheduledAt)
  if (Number.isNaN(scheduledDate.getTime())) {
    return { ok: false, error: 'Valid scheduled date & time is required' }
  }

  const duration = Math.min(480, Math.max(10, Number(input.durationMinutes) || 60))
  const meetingUrl = normalizeMeetingUrl(input.provider, input.meetingUrl)
  if (input.provider !== 'builtin' && !meetingUrl) {
    return { ok: false, error: 'Please enter a valid https:// meeting URL' }
  }

  const supabase = createAdminClient()
  let courseCheck = supabase
    .from('courses')
    .select('course_id')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)

  if (role === 'teacher') {
    courseCheck = courseCheck.eq('author_id', userId)
  }

  const { data: courseRow } = await courseCheck.maybeSingle()
  if (!courseRow) return { ok: false, error: 'Course not found or not assigned to you' }

  const { data, error } = await supabase
    .from('online_meetings')
    .insert({
      tenant_id: tenantId,
      meeting_type: 'teacher_student',
      title,
      description: input.description?.trim() || null,
      course_id: courseId,
      host_user_id: userId,
      scheduled_at: scheduledDate.toISOString(),
      duration_minutes: duration,
      provider: input.provider,
      meeting_url: meetingUrl,
      room_code: makeRoomCode(`c${courseId}`),
      status: 'scheduled',
    })
    .select('id')
    .single()

  if (error || !data) return { ok: false, error: 'Failed to schedule student online meet' }

  revalidatePath('/[locale]/dashboard/admin/meetings', 'page')
  revalidatePath('/[locale]/dashboard/teacher/meetings', 'page')
  revalidatePath('/[locale]/dashboard/student/meetings', 'page')
  return { ok: true, data: { id: data.id } }
}

export async function updateMeetingStatus(input: {
  meetingId: string
  status: MeetingStatus
}): Promise<ActionResult> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || (role !== 'teacher' && role !== 'admin')) {
    return { ok: false, error: 'Instructor or admin access required' }
  }

  const supabase = createAdminClient()
  const { data: meeting } = await supabase
    .from('online_meetings')
    .select('id, host_user_id, target_user_id, meeting_type')
    .eq('id', input.meetingId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!meeting) return { ok: false, error: 'Meeting not found' }

  const canModify =
    role === 'admin' ||
    meeting.host_user_id === userId ||
    (meeting.meeting_type === 'admin_teacher' && meeting.target_user_id === userId && input.status === 'cancelled')

  if (!canModify) return { ok: false, error: 'Not authorized to update this meeting' }

  const { error } = await supabase
    .from('online_meetings')
    .update({ status: input.status, updated_at: new Date().toISOString() })
    .eq('id', input.meetingId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: 'Failed to update meeting status' }

  revalidatePath('/[locale]/dashboard/admin/meetings', 'page')
  revalidatePath('/[locale]/dashboard/teacher/meetings', 'page')
  revalidatePath('/[locale]/dashboard/student/meetings', 'page')
  return { ok: true }
}

export async function getMeetingRoomAccess(meetingId: string): Promise<{
  meeting: OnlineMeetingView | null
  participantName: string
  isModerator: boolean
  backHref: string
}> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])

  const backHref =
    role === 'admin'
      ? '/dashboard/admin/meetings'
      : role === 'teacher'
        ? '/dashboard/teacher/meetings'
        : '/dashboard/student/meetings'

  if (!userId || !role) {
    return { meeting: null, participantName: 'Guest', isModerator: false, backHref }
  }

  const supabase = createAdminClient()
  const [{ data: row }, { data: profile }] = await Promise.all([
    supabase
      .from('online_meetings')
      .select('*, courses(title)')
      .eq('id', meetingId)
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
  ])

  const participantName = profile?.full_name || 'Learner'
  if (!row) return { meeting: null, participantName, isModerator: false, backHref }

  let allowed = false
  let isModerator = false

  if (role === 'admin') {
    allowed = true
    isModerator = true
  } else if (row.meeting_type === 'admin_teacher') {
    allowed = row.target_user_id === userId || row.host_user_id === userId || row.requested_by === userId
    isModerator = row.host_user_id === userId
  } else if (row.meeting_type === 'teacher_student') {
    if (row.host_user_id === userId) {
      allowed = true
      isModerator = true
    } else if (row.course_id !== null) {
      allowed = (await resolveCourseAccessState(supabase, userId, row.course_id)) === 'granted'
    }
  }

  if (!allowed) return { meeting: null, participantName, isModerator: false, backHref }

  // Record attendance silently (idempotent per user + meeting)
  try {
    await supabase
      .from('meeting_attendance')
      .upsert(
        {
          tenant_id: tenantId,
          meeting_id: row.id,
          user_id: userId,
          joined_at: new Date().toISOString(),
        },
        { onConflict: 'meeting_id,user_id' },
      )
  } catch {
    // Do not block meeting entry if attendance table is not migrated yet
  }

  const [hydrated] = await hydrateMeetings(supabase, [row])
  return { meeting: hydrated ?? null, participantName, isModerator, backHref }
}
