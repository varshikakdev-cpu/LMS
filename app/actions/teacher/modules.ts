'use server'

import { actionHandler, requireTeacherOrAdmin, verifyCourseOwnership } from '@/lib/actions/utils'
import { revalidatePath } from 'next/cache'
import type {
  CourseCurriculumHierarchy,
  CreateModuleInput,
  ModuleWithLessons,
  ReorderCurriculumInput,
  UpdateModuleInput,
} from '@/lib/curriculum/modules'

/**
 * Creates a new module for a course.
 */
export async function createModule(courseId: number, data: CreateModuleInput) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    if (!data.title?.trim()) {
      throw new Error('Title is required')
    }

    let nextSequence = data.sequence
    if (nextSequence === undefined || nextSequence === null) {
      const { data: maxSeqData } = await ctx.supabase
        .from('course_modules')
        .select('sequence')
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .order('sequence', { ascending: false })
        .limit(1)

      const highest = maxSeqData?.[0]?.sequence ?? 0
      nextSequence = highest + 1
    }

    const { data: newModule, error } = await ctx.supabase
      .from('course_modules')
      .insert({
        course_id: courseId,
        tenant_id: ctx.tenantId,
        title: data.title.trim(),
        description: data.description?.trim() || null,
        sequence: nextSequence,
        status: data.status || 'published',
        unlock_type: data.unlock_type || 'immediate',
        unlock_after_days: data.unlock_after_days ?? null,
        unlock_at: data.unlock_at ?? null,
      })
      .select('*')
      .single()

    if (error) throw error

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { module: newModule }
  })
}

/**
 * Updates an existing module.
 */
export async function updateModule(
  courseId: number,
  moduleId: string,
  data: UpdateModuleInput
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: existing, error: findError } = await ctx.supabase
      .from('course_modules')
      .select('id')
      .eq('id', moduleId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (findError || !existing) {
      throw new Error('Module not found')
    }

    const payload: Record<string, unknown> = {}
    if (data.title !== undefined) {
      if (!data.title.trim()) throw new Error('Title cannot be empty')
      payload.title = data.title.trim()
    }
    if (data.description !== undefined) {
      payload.description = data.description ? data.description.trim() : null
    }
    if (data.sequence !== undefined) {
      payload.sequence = data.sequence
    }
    if (data.status !== undefined) {
      payload.status = data.status
    }
    if (data.unlock_type !== undefined) {
      payload.unlock_type = data.unlock_type
    }
    if (data.unlock_after_days !== undefined) {
      payload.unlock_after_days = data.unlock_after_days
    }
    if (data.unlock_at !== undefined) {
      payload.unlock_at = data.unlock_at
    }

    const { error: updateError } = await ctx.supabase
      .from('course_modules')
      .update(payload)
      .eq('id', moduleId)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}

/**
 * Deletes a module. Any lessons in this module will have their module_id set to NULL.
 */
export async function deleteModule(courseId: number, moduleId: string) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: existing, error: findError } = await ctx.supabase
      .from('course_modules')
      .select('id')
      .eq('id', moduleId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (findError || !existing) {
      throw new Error('Module not found')
    }

    const { error: deleteError } = await ctx.supabase
      .from('course_modules')
      .delete()
      .eq('id', moduleId)
      .eq('tenant_id', ctx.tenantId)

    if (deleteError) throw deleteError

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}

/**
 * Reorders modules for a course.
 */
export async function reorderModules(courseId: number, moduleIds: string[]) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    if (!Array.isArray(moduleIds) || moduleIds.length === 0) {
      throw new Error('Module IDs array must not be empty')
    }

    const { data: existingModules, error: queryError } = await ctx.supabase
      .from('course_modules')
      .select('id')
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .in('id', moduleIds)

    if (queryError || !existingModules || existingModules.length !== moduleIds.length) {
      throw new Error('One or more modules do not exist or do not belong to this course')
    }

    for (let index = 0; index < moduleIds.length; index++) {
      const id = moduleIds[index]
      const { error: seqError } = await ctx.supabase
        .from('course_modules')
        .update({ sequence: index + 1 })
        .eq('id', id)
        .eq('tenant_id', ctx.tenantId)

      if (seqError) throw seqError
    }

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}

/**
 * Assigns or unassigns a lesson to a module.
 */
export async function assignLessonToModule(
  courseId: number,
  lessonId: number,
  moduleId: string | null
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: lesson, error: lessonError } = await ctx.supabase
      .from('lessons')
      .select('id, course_id')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (lessonError || !lesson) {
      throw new Error('Lesson not found in this course')
    }

    if (moduleId) {
      const { data: mod, error: modError } = await ctx.supabase
        .from('course_modules')
        .select('id')
        .eq('id', moduleId)
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .single()

      if (modError || !mod) {
        throw new Error('Target module not found in this course')
      }
    }

    const { error: updateError } = await ctx.supabase
      .from('lessons')
      .update({ module_id: moduleId })
      .eq('id', lessonId)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}

/**
 * Retrieves the complete course curriculum hierarchy (modules with lessons, plus unassigned lessons).
 */
export async function getCourseCurriculum(
  courseId: number
): Promise<{ success: true; data: CourseCurriculumHierarchy } | { success: false; error: string }> {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: modules, error: modError } = await ctx.supabase
      .from('course_modules')
      .select('*')
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .order('sequence', { ascending: true })

    if (modError) throw modError

    const { data: lessons, error: lessError } = await ctx.supabase
      .from('lessons')
      .select('id, course_id, module_id, title, sequence, status, is_preview')
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .order('sequence', { ascending: true })

    if (lessError) throw lessError

    const unassignedLessons = (lessons || []).filter((l) => !l.module_id)

    const modulesWithLessons: ModuleWithLessons[] = (modules || []).map((m) => {
      const modLessons = (lessons || []).filter((l) => l.module_id === m.id)
      return {
        ...m,
        lessons: modLessons,
      }
    })

    return {
      courseId,
      modules: modulesWithLessons,
      unassignedLessons,
    }
  })
}


/**
 * Reorders lessons within a module (or the unassigned pool).
 * Also handles moving a lesson to a different module by updating module_id.
 */
export async function reorderLessons(
  courseId: number,
  targetModuleId: string | null,
  lessonIds: number[]
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    if (!Array.isArray(lessonIds) || lessonIds.length === 0) {
      throw new Error('Lesson IDs array must not be empty')
    }

    // Verify all lessons belong to this course and tenant
    const { data: existingLessons, error: queryError } = await ctx.supabase
      .from('lessons')
      .select('id, module_id')
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .in('id', lessonIds)

    if (queryError || !existingLessons || existingLessons.length !== lessonIds.length) {
      throw new Error('One or more lessons do not exist or do not belong to this course')
    }

    // If a target module is specified, verify it belongs to this course
    if (targetModuleId) {
      const { data: mod, error: modError } = await ctx.supabase
        .from('course_modules')
        .select('id')
        .eq('id', targetModuleId)
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .single()

      if (modError || !mod) {
        throw new Error('Target module not found in this course')
      }
    }

    // Update each lesson's sequence and module_id
    for (let index = 0; index < lessonIds.length; index++) {
      const id = lessonIds[index]
      const { error: seqError } = await ctx.supabase
        .from('lessons')
        .update({ sequence: index + 1, module_id: targetModuleId })
        .eq('id', id)
        .eq('tenant_id', ctx.tenantId)

      if (seqError) throw seqError
    }

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}

/**
 * Atomic batch reorder of modules and lessons for a course.
 * Accepts the full desired ordering and applies it in a single logical operation.
 */
export async function reorderCurriculum(
  courseId: number,
  data: ReorderCurriculumInput
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const moduleUpdates = data.modules ?? []
    const lessonUpdates = data.lessons ?? []

    if (moduleUpdates.length === 0 && lessonUpdates.length === 0) {
      throw new Error('No reorder data provided')
    }

    // Validate modules belong to this course
    if (moduleUpdates.length > 0) {
      const moduleIds = moduleUpdates.map((m) => m.id)
      const { data: existingModules, error: modQueryError } = await ctx.supabase
        .from('course_modules')
        .select('id')
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .in('id', moduleIds)

      if (modQueryError || !existingModules || existingModules.length !== moduleIds.length) {
        throw new Error('One or more modules do not exist or do not belong to this course')
      }

      // Check for duplicate sequences
      const seqs = new Set(moduleUpdates.map((m) => m.sequence))
      if (seqs.size !== moduleUpdates.length) {
        throw new Error('Duplicate module sequences are not allowed')
      }
    }

    // Validate lessons belong to this course
    if (lessonUpdates.length > 0) {
      const lessonIds = lessonUpdates.map((l) => l.id)
      const { data: existingLessons, error: lessQueryError } = await ctx.supabase
        .from('lessons')
        .select('id')
        .eq('course_id', courseId)
        .eq('tenant_id', ctx.tenantId)
        .in('id', lessonIds)

      if (lessQueryError || !existingLessons || existingLessons.length !== lessonIds.length) {
        throw new Error('One or more lessons do not exist or do not belong to this course')
      }

      // Validate target modules exist within this course
      const targetModuleIds = [
        ...new Set(lessonUpdates.map((l) => l.moduleId).filter(Boolean)),
      ] as string[]
      if (targetModuleIds.length > 0) {
        const { data: validModules, error: validModError } = await ctx.supabase
          .from('course_modules')
          .select('id')
          .eq('course_id', courseId)
          .eq('tenant_id', ctx.tenantId)
          .in('id', targetModuleIds)

        if (validModError || !validModules || validModules.length !== targetModuleIds.length) {
          throw new Error('One or more target modules do not exist in this course')
        }
      }
    }

    // Apply module reordering
    for (const mod of moduleUpdates) {
      const { error } = await ctx.supabase
        .from('course_modules')
        .update({ sequence: mod.sequence })
        .eq('id', mod.id)
        .eq('tenant_id', ctx.tenantId)

      if (error) throw error
    }

    // Apply lesson reordering (including module reassignment)
    for (const lesson of lessonUpdates) {
      const { error } = await ctx.supabase
        .from('lessons')
        .update({ sequence: lesson.sequence, module_id: lesson.moduleId })
        .eq('id', lesson.id)
        .eq('tenant_id', ctx.tenantId)

      if (error) throw error
    }

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/courses/${courseId}`)

    return { success: true }
  })
}
