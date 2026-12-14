'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import {
  buildAdaptiveLearningProfile,
  DEFAULT_STUDY_PREFERENCES,
  type AdaptiveLessonInput,
  type AdaptiveLearningProfile,
  type AdaptiveScoreInput,
  type StudyPreferences,
} from '@/lib/learning/adaptive-engine'

function buildPrefsKey(userId: string): string {
  return `adaptive_prefs_${userId}`
}

const updatePrefsSchema = z.object({
  dailyMinutes: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]).optional(),
  dismissId: z.string().trim().min(1).max(120).optional(),
  snoozeId: z.string().trim().min(1).max(120).optional(),
  completeRevisionId: z.string().trim().min(1).max(120).optional(),
  resetDismissed: z.boolean().optional(),
})

async function loadStudentPreferences(tenantId: string, userId: string): Promise<StudyPreferences> {
  try {
    const admin = createAdminClient()
    const table = admin.from('tenant_settings')
    if (typeof table?.select !== 'function') return DEFAULT_STUDY_PREFERENCES
    const { data } = await table
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .eq('setting_key', buildPrefsKey(userId))
      .maybeSingle()

    const raw = data?.setting_value as Partial<StudyPreferences> | undefined
    if (!raw) return DEFAULT_STUDY_PREFERENCES
    return {
      dailyMinutes:
        raw.dailyMinutes === 15 ||
        raw.dailyMinutes === 30 ||
        raw.dailyMinutes === 45 ||
        raw.dailyMinutes === 60
          ? raw.dailyMinutes
          : 30,
      dismissedIds: Array.isArray(raw.dismissedIds) ? raw.dismissedIds.slice(0, 100) : [],
      completedRevisionIds: Array.isArray(raw.completedRevisionIds)
        ? raw.completedRevisionIds.slice(0, 200)
        : [],
      snoozedUntilById:
        raw.snoozedUntilById && typeof raw.snoozedUntilById === 'object'
          ? raw.snoozedUntilById
          : {},
    }
  } catch {
    return DEFAULT_STUDY_PREFERENCES
  }
}

export async function getStudentAdaptiveProfile(): Promise<{
  preferences: StudyPreferences
  profile: AdaptiveLearningProfile
}> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) {
    throw new Error('Unauthorized')
  }

  const supabase = await createClient()
  const preferences = await loadStudentPreferences(tenantId, userId)

  const { data: enrollments } = await supabase
    .from('enrollments')
    .select('course_id, courses(course_id, title)')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .limit(50)

  const courseIds = (enrollments ?? []).map((e) => e.course_id)
  if (courseIds.length === 0) {
    return {
      preferences,
      profile: buildAdaptiveLearningProfile({
        lessons: [],
        completions: [],
        viewedLessonIds: [],
        scores: [],
        preferences,
      }),
    }
  }

  const courseTitleMap = new Map<number, string>()
  for (const e of enrollments ?? []) {
    const c = (Array.isArray(e.courses) ? e.courses[0] : e.courses) as
      | { course_id: number; title: string }
      | null
    if (c) courseTitleMap.set(c.course_id, c.title)
  }

  const [lessonsRes, completionsRes, viewsRes, examSubsRes, evalsRes] = await Promise.all([
    supabase
      .from('lessons')
      .select('id, course_id, title, sequence, status, publish_at')
      .in('course_id', courseIds)
      .eq('status', 'published')
      .limit(400),
    supabase
      .from('lesson_completions')
      .select('lesson_id, completed_at')
      .eq('user_id', userId)
      .limit(400),
    supabase
      .from('lesson_views')
      .select('lesson_id')
      .eq('user_id', userId)
      .limit(400),
    supabase
      .from('exam_submissions')
      .select('exam_id, score, exams!inner(course_id, title)')
      .eq('student_id', userId)
      .eq('tenant_id', tenantId)
      .limit(100),
    supabase
      .from('exercise_evaluations')
      .select('score, exercises!inner(course_id, lesson_id, title)')
      .eq('student_id', userId)
      .eq('tenant_id', tenantId)
      .limit(100),
  ])

  const lessons: AdaptiveLessonInput[] = (lessonsRes.data ?? []).map((l) => ({
    id: l.id,
    courseId: l.course_id,
    courseTitle: courseTitleMap.get(l.course_id) ?? 'Course',
    title: l.title,
    sequence: l.sequence ?? 0,
    status: l.status,
    publishAt: l.publish_at ?? null,
    estimatedMinutes: null,
  }))

  const completions = (completionsRes.data ?? []).map((c) => ({
    lessonId: c.lesson_id,
    completedAt: c.completed_at,
  }))

  const viewedLessonIds = (viewsRes.data ?? []).map((v) => v.lesson_id)

  const scores: AdaptiveScoreInput[] = []
  for (const sub of examSubsRes.data ?? []) {
    const exam = (Array.isArray(sub.exams) ? sub.exams[0] : sub.exams) as
      | { course_id: number; title: string }
      | null
    if (!exam) continue
    scores.push({
      courseId: exam.course_id,
      lessonId: null,
      label: exam.title,
      score: sub.score ?? null,
      kind: 'exam',
    })
  }
  for (const ev of evalsRes.data ?? []) {
    const ex = (Array.isArray(ev.exercises) ? ev.exercises[0] : ev.exercises) as
      | { course_id: number; lesson_id?: number | null; title: string }
      | null
    if (!ex) continue
    scores.push({
      courseId: ex.course_id,
      lessonId: ex.lesson_id ?? null,
      label: ex.title,
      score: ev.score ?? null,
      kind: 'exercise',
    })
  }

  return {
    preferences,
    profile: buildAdaptiveLearningProfile({
      lessons,
      completions,
      viewedLessonIds,
      scores,
      preferences,
    }),
  }
}

export async function updateStudyPreferencesAction(
  input: z.input<typeof updatePrefsSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) {
    return { ok: false, error: 'Unauthorized' }
  }

  const parsed = updatePrefsSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Invalid study preference update' }
  }

  const current = await loadStudentPreferences(tenantId, userId)
  const next: StudyPreferences = {
    dailyMinutes: parsed.data.dailyMinutes ?? current.dailyMinutes,
    dismissedIds: parsed.data.resetDismissed
      ? []
      : parsed.data.dismissId
        ? Array.from(new Set([...current.dismissedIds, parsed.data.dismissId])).slice(0, 100)
        : current.dismissedIds,
    completedRevisionIds: parsed.data.completeRevisionId
      ? Array.from(
          new Set([...current.completedRevisionIds, parsed.data.completeRevisionId]),
        ).slice(0, 200)
      : current.completedRevisionIds,
    snoozedUntilById: parsed.data.snoozeId
      ? {
          ...current.snoozedUntilById,
          [parsed.data.snoozeId]: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }
      : current.snoozedUntilById,
  }

  const admin = createAdminClient()
  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: buildPrefsKey(userId),
      setting_value: next,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/student/progress', 'page')
  revalidatePath('/[locale]/dashboard/student', 'page')
  return { ok: true }
}
