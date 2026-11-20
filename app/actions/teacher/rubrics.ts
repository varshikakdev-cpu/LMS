'use server'

import { actionHandler, requireTeacherOrAdmin, verifyCourseOwnership } from '@/lib/actions/utils'
import { revalidatePath } from 'next/cache'
import {
  type RubricCriterion,
  type GradingPolicy,
  validateRubricCriteria,
  sanitizeRubricForStudent,
} from '@/lib/rubrics/rubric-engine'

export interface CreateRubricInput {
  courseId: number
  exerciseId?: number | null
  examId?: number | null
  title: string
  description?: string | null
  criteria: RubricCriterion[]
  grading_policy?: GradingPolicy
  status?: 'draft' | 'published'
}

export interface UpdateRubricInput {
  title?: string
  description?: string | null
  criteria?: RubricCriterion[]
  grading_policy?: GradingPolicy
  status?: 'draft' | 'published' | 'archived'
}

/**
 * Creates a new grading rubric for a course, exercise, or examination.
 */
export async function createRubric(data: CreateRubricInput) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, data.courseId)

    if (!data.title?.trim()) {
      throw new Error('Rubric title is required')
    }

    const validation = validateRubricCriteria(data.criteria)
    if (!validation.valid) {
      throw new Error(`Invalid rubric criteria: ${validation.errors.join(', ')}`)
    }

    const { data: newRubric, error: insertError } = await ctx.supabase
      .from('rubrics')
      .insert({
        tenant_id: ctx.tenantId,
        course_id: data.courseId,
        exercise_id: data.exerciseId || null,
        exam_id: data.examId || null,
        title: data.title.trim(),
        description: data.description?.trim() || null,
        criteria: data.criteria,
        total_max_points: validation.totalPoints,
        grading_policy: data.grading_policy || 'auto_approve',
        status: data.status || 'draft',
        version: 1,
        created_by: ctx.userId,
      })
      .select('id, version')
      .single()

    if (insertError) throw insertError

    // If published immediately, record version snapshot
    if (data.status === 'published') {
      await ctx.supabase.from('rubric_versions').insert({
        rubric_id: newRubric.id,
        tenant_id: ctx.tenantId,
        version: 1,
        criteria: data.criteria,
        total_max_points: validation.totalPoints,
        grading_policy: data.grading_policy || 'auto_approve',
        published_by: ctx.userId,
        audit_note: 'Initial rubric publication',
      })
    }

    revalidatePath(`/dashboard/teacher/courses/${data.courseId}/rubrics`)
    return { rubricId: newRubric.id, version: newRubric.version }
  })
}

/**
 * Updates an existing rubric, creating an immutable version snapshot if published.
 */
export async function updateRubric(
  courseId: number,
  rubricId: string,
  data: UpdateRubricInput
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: existing, error: fetchError } = await ctx.supabase
      .from('rubrics')
      .select('*')
      .eq('id', rubricId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (fetchError || !existing) {
      throw new Error('Rubric not found')
    }

    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }

    if (data.title !== undefined) {
      if (!data.title.trim()) throw new Error('Title cannot be empty')
      updateData.title = data.title.trim()
    }
    if (data.description !== undefined) {
      updateData.description = data.description?.trim() || null
    }
    if (data.grading_policy !== undefined) {
      updateData.grading_policy = data.grading_policy
    }

    let criteriaToSave = (existing.criteria as unknown as RubricCriterion[]) || []
    if (data.criteria !== undefined) {
      const validation = validateRubricCriteria(data.criteria)
      if (!validation.valid) {
        throw new Error(`Invalid criteria: ${validation.errors.join(', ')}`)
      }
      criteriaToSave = data.criteria
      updateData.criteria = data.criteria
      updateData.total_max_points = validation.totalPoints
    }

    let nextVersion = existing.version
    const isNowPublished = data.status === 'published' || (existing.status === 'published' && data.criteria !== undefined)

    if (isNowPublished) {
      nextVersion = existing.version + 1
      updateData.version = nextVersion
      updateData.status = 'published'

      // Snapshot immutable version
      await ctx.supabase.from('rubric_versions').insert({
        rubric_id: rubricId,
        tenant_id: ctx.tenantId,
        version: nextVersion,
        criteria: criteriaToSave,
        total_max_points: (updateData.total_max_points as number) || existing.total_max_points,
        grading_policy: (updateData.grading_policy as string) || existing.grading_policy,
        published_by: ctx.userId,
        audit_note: `Published version ${nextVersion}`,
      })
    } else if (data.status !== undefined) {
      updateData.status = data.status
    }

    const { error: updateError } = await ctx.supabase
      .from('rubrics')
      .update(updateData)
      .eq('id', rubricId)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    revalidatePath(`/dashboard/teacher/courses/${courseId}/rubrics`)
    return { rubricId, version: nextVersion }
  })
}

/**
 * Loads the full rubric including secret guidance for authorized teachers.
 */
export async function getTeacherRubric(courseId: number, rubricId: string) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: rubric, error } = await ctx.supabase
      .from('rubrics')
      .select('*')
      .eq('id', rubricId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (error || !rubric) throw new Error('Rubric not found')

    const { data: versions } = await ctx.supabase
      .from('rubric_versions')
      .select('version, published_at, audit_note')
      .eq('rubric_id', rubricId)
      .order('version', { ascending: false })

    return { rubric, versions: versions || [] }
  })
}

/**
 * Loads public sanitized rubric for students without revealing grading secrets.
 */
export async function getStudentRubric(rubricId: string) {
  return actionHandler(async () => {
    const { createClient } = await import('@/lib/supabase/server')
    const supabase = await createClient()

    const { data: rubric, error } = await supabase
      .from('rubrics')
      .select('id, title, description, version, status, total_max_points, criteria, grading_policy, tenant_id')
      .eq('id', rubricId)
      .eq('status', 'published')
      .single()

    if (error || !rubric) throw new Error('Rubric not found or not published')

    const sanitized = sanitizeRubricForStudent({
      id: rubric.id,
      tenant_id: rubric.tenant_id,
      title: rubric.title,
      description: rubric.description,
      version: rubric.version,
      status: 'published',
      grading_policy: rubric.grading_policy as GradingPolicy,
      criteria: rubric.criteria as unknown as RubricCriterion[],
      total_max_points: rubric.total_max_points,
    })

    return { rubric: sanitized }
  })
}
