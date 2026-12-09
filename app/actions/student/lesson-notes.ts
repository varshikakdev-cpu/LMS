'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { resolveCourseAccessState } from '@/lib/services/course-access'

export interface CourseStudyNoteItem {
  id: string
  lessonId: number
  lessonTitle: string
  lessonSequence: number
  content: string
  updatedAt: string
}

const MAX_NOTE_LENGTH = 50_000

/**
 * Loads all saved study notes for the authenticated student in a given course.
 */
export async function getCourseStudyNotes(courseId: number): Promise<CourseStudyNoteItem[]> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId || !Number.isFinite(courseId)) return []

  const supabase = createAdminClient()
  const accessState = await resolveCourseAccessState(supabase, userId, courseId)
  if (accessState !== 'granted') return []

  const { data, error } = await supabase
    .from('lesson_notes')
    .select('id, lesson_id, content, updated_at, lessons(id, title, sequence)')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .eq('course_id', courseId)
    .order('updated_at', { ascending: false })

  if (error || !data) return []

  return data.map((row) => {
    const lessonMeta = Array.isArray(row.lessons) ? row.lessons[0] : row.lessons
    return {
      id: row.id,
      lessonId: row.lesson_id,
      lessonTitle: lessonMeta?.title || `Lesson ${row.lesson_id}`,
      lessonSequence: lessonMeta?.sequence ?? 0,
      content: row.content,
      updatedAt: row.updated_at,
    }
  })
}

export type SaveLessonNoteResult =
  | { ok: true; deleted: boolean; updatedAt: string; noteId?: string }
  | { ok: false; error: string }

/**
 * Saves (or deletes when empty) the student's study note for a specific lesson.
 */
export async function saveLessonNote(input: {
  courseId: number
  lessonId: number
  content: string
}): Promise<SaveLessonNoteResult> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) return { ok: false, error: 'Unauthorized' }

  const courseId = Number(input.courseId)
  const lessonId = Number(input.lessonId)
  if (!Number.isFinite(courseId) || !Number.isFinite(lessonId)) {
    return { ok: false, error: 'Invalid lesson reference' }
  }

  const content = typeof input.content === 'string' ? input.content.slice(0, MAX_NOTE_LENGTH) : ''

  const supabase = createAdminClient()
  const accessState = await resolveCourseAccessState(supabase, userId, courseId)
  if (accessState !== 'granted') {
    return { ok: false, error: 'Course access required' }
  }

  // Ensure the lesson actually belongs to this course and tenant.
  const { data: lessonRow } = await supabase
    .from('lessons')
    .select('id')
    .eq('id', lessonId)
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!lessonRow) {
    return { ok: false, error: 'Lesson not found in this course' }
  }

  const now = new Date().toISOString()

  if (content.trim().length === 0) {
    const { error } = await supabase
      .from('lesson_notes')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .eq('lesson_id', lessonId)

    if (error) return { ok: false, error: 'Failed to clear note' }
    return { ok: true, deleted: true, updatedAt: now }
  }

  const { data, error } = await supabase
    .from('lesson_notes')
    .upsert(
      {
        tenant_id: tenantId,
        user_id: userId,
        course_id: courseId,
        lesson_id: lessonId,
        content,
        updated_at: now,
      },
      { onConflict: 'tenant_id,user_id,lesson_id' }
    )
    .select('id, updated_at')
    .single()

  if (error || !data) {
    return { ok: false, error: 'Failed to save note' }
  }

  return { ok: true, deleted: false, updatedAt: data.updated_at, noteId: data.id }
}
