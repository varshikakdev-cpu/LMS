'use server'

import { actionHandler, requireTeacherOrAdmin, verifyCourseOwnership } from '@/lib/actions/utils'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'
import { track } from '@/lib/analytics/server'
import { revalidatePath } from 'next/cache'
import {
  type CodingLabRuntime,
  type VisibleTestCase,
  getDefaultStarterFiles,
  normalizeRuntime,
} from '@/lib/exercises/coding-lab-service'
import { withGradingSecrets, GRADING_SECRETS_EMBED } from '@/lib/exercises/grading-secrets'

export interface CodingLabInput {
  title: string
  description?: string | null
  instructions: string
  difficulty_level?: 'beginner' | 'intermediate' | 'advanced'
  time_limit?: number | null
  runtime_template?: CodingLabRuntime
  module_id?: string | null
  lesson_id?: number | null
  starter_files?: Record<string, string>
  visible_tests?: VisibleTestCase[]
  evaluation_criteria?: string
  passing_score?: number
  max_attempts?: number | null
  status?: 'draft' | 'published' | 'archived'
  active_file?: string | null
  visible_files?: string[] | null
  system_prompt?: string | null
}

/**
 * Creates a new coding laboratory exercise within a course and optional module/lesson.
 */
export async function createCodingLab(courseId: number, data: CodingLabInput) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    if (!data.title?.trim()) throw new Error('Title is required')

    const runtime = normalizeRuntime(data.runtime_template)
    const starterFiles =
      data.starter_files && Object.keys(data.starter_files).length > 0
        ? data.starter_files
        : getDefaultStarterFiles(runtime)

    const passingScore =
      typeof data.passing_score === 'number'
        ? Math.min(100, Math.max(0, data.passing_score))
        : 70

    const maxAttempts =
      typeof data.max_attempts === 'number' && data.max_attempts >= 1
        ? Math.floor(data.max_attempts)
        : null

    // If module_id is specified, verify it belongs to this course
    if (data.module_id) {
      const { data: moduleRow, error: moduleError } = await ctx.supabase
        .from('course_modules')
        .select('id')
        .eq('id', data.module_id)
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .maybeSingle()

      if (moduleError || !moduleRow) {
        throw new Error('Specified module does not belong to this course')
      }
    }

    // Prepare config with evaluation criteria (trigger will lift secret keys into exercise_grading_secrets)
    const exerciseConfig: Record<string, unknown> = {
      passing_score: passingScore,
    }
    if (data.evaluation_criteria?.trim()) {
      exerciseConfig.evaluation_criteria = data.evaluation_criteria.trim()
    }

    const exerciseData: Record<string, unknown> = {
      course_id: courseId,
      tenant_id: ctx.tenantId,
      lesson_id: data.lesson_id || null,
      module_id: data.module_id || null,
      title: data.title.trim(),
      description: data.description?.trim() || null,
      instructions: data.instructions || '',
      exercise_type: 'coding_challenge',
      difficulty_level: data.difficulty_level || 'beginner',
      time_limit: data.time_limit || null,
      runtime_template: runtime,
      passing_score: passingScore,
      max_attempts: maxAttempts,
      starter_files: starterFiles,
      visible_tests: data.visible_tests || [],
      active_file: data.active_file || Object.keys(starterFiles)[0] || null,
      visible_files: data.visible_files || Object.keys(starterFiles),
      exercise_config: exerciseConfig,
      system_prompt: data.system_prompt || null,
      status: data.status || 'draft',
      created_by: ctx.userId,
    }

    const { data: newExercise, error: insertError } = await ctx.supabase
      .from('exercises')
      .insert(exerciseData)
      .select('id')
      .single()

    if (insertError) throw insertError

    // Backwards-compatible sync into exercise_files
    const fileInserts = Object.entries(starterFiles).map(([path, content]) => ({
      exercise_id: newExercise.id,
      file_path: path,
      content,
      file_type: 'code',
    }))

    if (fileInserts.length > 0) {
      await ctx.supabase.from('exercise_files').insert(fileInserts).select('id')
    }

    await track(
      ANALYTICS_EVENTS.EXERCISE_CREATED,
      {
        exercise_id: newExercise.id,
        course_id: courseId,
        module_id: data.module_id || null,
        lesson_id: data.lesson_id || null,
        type: 'coding_challenge',
        runtime_template: runtime,
        difficulty_level: data.difficulty_level || 'beginner',
        published: data.status === 'published',
      },
      { userId: ctx.userId, tenantId: ctx.tenantId, role: ctx.role }
    )

    revalidatePath(`/dashboard/teacher/courses/${courseId}/exercises`)

    return { exerciseId: newExercise.id }
  })
}

/**
 * Updates an existing coding laboratory exercise.
 */
export async function updateCodingLab(
  courseId: number,
  exerciseId: number,
  data: Partial<CodingLabInput>
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    // Verify existing exercise ownership
    const { data: existing, error: fetchError } = await ctx.supabase
      .from('exercises')
      .select('id, starter_files, exercise_config, runtime_template')
      .eq('id', exerciseId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (fetchError || !existing) throw new Error('Exercise not found')

    const updateData: Record<string, unknown> = {}

    if (data.title !== undefined) {
      if (!data.title.trim()) throw new Error('Title cannot be empty')
      updateData.title = data.title.trim()
    }
    if (data.description !== undefined) {
      updateData.description = data.description?.trim() || null
    }
    if (data.instructions !== undefined) {
      updateData.instructions = data.instructions
    }
    if (data.difficulty_level !== undefined) {
      updateData.difficulty_level = data.difficulty_level
    }
    if (data.time_limit !== undefined) {
      updateData.time_limit = data.time_limit
    }
    if (data.status !== undefined) {
      updateData.status = data.status
    }
    if (data.active_file !== undefined) {
      updateData.active_file = data.active_file
    }
    if (data.visible_files !== undefined) {
      updateData.visible_files = data.visible_files
    }
    if (data.system_prompt !== undefined) {
      updateData.system_prompt = data.system_prompt
    }
    if (data.lesson_id !== undefined) {
      updateData.lesson_id = data.lesson_id
    }

    if (data.module_id !== undefined) {
      if (data.module_id) {
        const { data: moduleRow, error: moduleError } = await ctx.supabase
          .from('course_modules')
          .select('id')
          .eq('id', data.module_id)
          .eq('course_id', courseId)
          .eq('tenant_id', ctx.tenantId)
          .maybeSingle()

        if (moduleError || !moduleRow) {
          throw new Error('Specified module does not belong to this course')
        }
      }
      updateData.module_id = data.module_id
    }

    if (data.runtime_template !== undefined) {
      updateData.runtime_template = normalizeRuntime(data.runtime_template)
    }

    if (data.passing_score !== undefined) {
      const score = Math.min(100, Math.max(0, data.passing_score))
      updateData.passing_score = score
      updateData.exercise_config = {
        ...((existing.exercise_config as Record<string, unknown>) || {}),
        passing_score: score,
      }
    }

    if (data.max_attempts !== undefined) {
      updateData.max_attempts =
        typeof data.max_attempts === 'number' && data.max_attempts >= 1
          ? Math.floor(data.max_attempts)
          : null
    }

    if (data.starter_files !== undefined) {
      updateData.starter_files = data.starter_files

      // Sync into exercise_files: delete old, insert new
      await ctx.supabase.from('exercise_files').delete().eq('exercise_id', exerciseId)
      const fileInserts = Object.entries(data.starter_files).map(([path, content]) => ({
        exercise_id: exerciseId,
        file_path: path,
        content,
        file_type: 'code',
      }))
      if (fileInserts.length > 0) {
        await ctx.supabase.from('exercise_files').insert(fileInserts)
      }
    }

    if (data.visible_tests !== undefined) {
      updateData.visible_tests = data.visible_tests
    }

    if (data.evaluation_criteria !== undefined) {
      const config = (updateData.exercise_config || existing.exercise_config || {}) as Record<string, unknown>
      updateData.exercise_config = {
        ...config,
        evaluation_criteria: data.evaluation_criteria.trim() || undefined,
      }
    }

    const { error: updateError } = await ctx.supabase
      .from('exercises')
      .update(updateData)
      .eq('id', exerciseId)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    revalidatePath(`/dashboard/teacher/courses/${courseId}/exercises`)
    revalidatePath(`/dashboard/teacher/courses/${courseId}/exercises/${exerciseId}`)

    return { exerciseId }
  })
}

/**
 * Changes publish status of a coding lab.
 */
export async function setCodingLabStatus(
  courseId: number,
  exerciseId: number,
  status: 'draft' | 'published' | 'archived'
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { error } = await ctx.supabase
      .from('exercises')
      .update({ status })
      .eq('id', exerciseId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)

    if (error) throw error

    revalidatePath(`/dashboard/teacher/courses/${courseId}/exercises`)
    return { exerciseId, status }
  })
}

/**
 * Loads full details of a coding lab including secrets for an authorized teacher.
 */
export async function getTeacherCodingLab(courseId: number, exerciseId: number) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: raw, error } = await ctx.supabase
      .from('exercises')
      .select(
        `*, ${GRADING_SECRETS_EMBED}, exercise_files(file_path, content)`
      )
      .eq('id', exerciseId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (error || !raw) throw new Error('Exercise not found')

    const exerciseWithSecrets = withGradingSecrets(raw)

    return { exercise: exerciseWithSecrets }
  })
}
