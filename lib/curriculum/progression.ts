/**
 * Curriculum Progression Engine
 * Milestone 2 Slice 2.2
 *
 * Evaluates server-side progression rules:
 * - Immediate access
 * - Sequential lesson & module completion
 * - Scheduled availability (unlock_at timestamp)
 * - Score-threshold unlocking
 * - Derives module-level and course-level progress
 * - Identifies resume lesson target from learning records
 */

import type { CourseModule } from '@/lib/curriculum/modules'

export interface ProgressionLesson {
  id: number
  course_id: number
  module_id: string | null
  title: string
  sequence: number
  status: string
  is_preview?: boolean
  duration?: number | null
  description?: string | null
}

export interface LessonProgressState {
  lessonId: number
  isCompleted: boolean
  isLocked: boolean
  lockReason?: string
  prevLessonForUnlock?: { id: number; title: string }
}

export interface ModuleProgressState {
  moduleId: string
  totalLessons: number
  completedLessons: number
  progressPercent: number
  isCompleted: boolean
  isLocked: boolean
  lockReason?: string
}

export interface EvaluatedModule extends CourseModule {
  progress: ModuleProgressState
  lessons: Array<ProgressionLesson & { progress: LessonProgressState }>
}

export interface CurriculumProgressionResult {
  modules: EvaluatedModule[]
  unassignedLessons: Array<ProgressionLesson & { progress: LessonProgressState }>
  courseProgress: {
    totalLessons: number
    completedLessons: number
    progressPercent: number
    isCompleted: boolean
  }
  resumeLessonId: number | null
}

/**
 * Server-side evaluation of curriculum progression.
 * Guarantees that access rules are computed from trusted database state,
 * never from client input.
 */
export function evaluateCurriculumProgression({
  modules,
  lessons,
  completedLessonIds,
  requireSequentialCourse = false,
  lastViewedLessonId = null,
  currentTimestamp = new Date(),
  examScoresByModuleId,
  completedExerciseIds,
  moduleExerciseMap,
}: {
  modules: CourseModule[]
  lessons: ProgressionLesson[]
  completedLessonIds: Set<number>
  requireSequentialCourse?: boolean
  lastViewedLessonId?: number | null
  currentTimestamp?: Date
  examScoresByModuleId?: Map<string, number>
  completedExerciseIds?: Set<number>
  moduleExerciseMap?: Map<string, number[]>
}): CurriculumProgressionResult {
  // 1. Sort modules and lessons deterministically
  const sortedModules = [...modules].sort((a, b) => a.sequence - b.sequence)
  const sortedLessons = [...lessons].sort((a, b) => a.sequence - b.sequence)

  // Map to store per-lesson state
  const lessonStateMap = new Map<number, LessonProgressState>()
  // Map to store per-module state
  const moduleStateMap = new Map<string, ModuleProgressState>()

  const nowMs = currentTimestamp.getTime()

  // Track overall sequence of lessons across the course
  let prevLessonInCourse: ProgressionLesson | null = null

  // 2. Evaluate Modules sequentially
  sortedModules.forEach((mod, modIndex) => {
    let isModLocked = false
    let lockReason: string | undefined

    // Check publication status
    if (mod.status !== 'published') {
      isModLocked = true
      lockReason = 'Module is in draft or archived status'
    }

    // Check date-based lock
    if (!isModLocked && mod.unlock_type === 'date' && mod.unlock_at) {
      const unlockTime = new Date(mod.unlock_at).getTime()
      if (unlockTime > nowMs) {
        isModLocked = true
        lockReason = `Available on ${new Date(mod.unlock_at).toLocaleDateString()}`
      }
    }

    // Check sequential module lock (prior module must be 100% completed)
    if (!isModLocked && mod.unlock_type === 'sequential' && modIndex > 0) {
      const prevMod = sortedModules[modIndex - 1]
      const prevModState = moduleStateMap.get(prevMod.id)
      if (prevModState && !prevModState.isCompleted) {
        isModLocked = true
        lockReason = `Complete "${prevMod.title}" to unlock this module`
      }
    }

    // Check score threshold module lock (requires passing assessment score)
    if (!isModLocked && mod.unlock_type === 'score_threshold' && mod.score_threshold_percent) {
      const requiredScore = Number(mod.score_threshold_percent)
      const prevModId = modIndex > 0 ? sortedModules[modIndex - 1].id : mod.id
      const actualScore = examScoresByModuleId?.get(prevModId) ?? examScoresByModuleId?.get(mod.id) ?? 0
      if (actualScore < requiredScore) {
        isModLocked = true
        lockReason = `Achieve at least ${requiredScore}% on assessment to unlock this module`
      }
    }

    // Filter lessons belonging to this module
    const modLessons = sortedLessons.filter((l) => l.module_id === mod.id)
    const totalModLessons = modLessons.length
    const completedModLessons = modLessons.filter((l) => completedLessonIds.has(l.id)).length

    // Evaluate module-assigned coding exercises
    const modExerciseIds = moduleExerciseMap?.get(mod.id) ?? []
    const totalModExercises = modExerciseIds.length
    const completedModExercises = modExerciseIds.filter((exId) => completedExerciseIds?.has(exId)).length

    const isLessonsCompleted = totalModLessons > 0 && completedModLessons === totalModLessons
    const isExercisesCompleted = totalModExercises === 0 || completedModExercises === totalModExercises

    const isCompleted = isLessonsCompleted && isExercisesCompleted
    const totalItems = totalModLessons + totalModExercises
    const completedItems = completedModLessons + completedModExercises
    const progressPercent = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0

    moduleStateMap.set(mod.id, {
      moduleId: mod.id,
      totalLessons: totalModLessons,
      completedLessons: completedModLessons,
      progressPercent,
      isCompleted,
      isLocked: isModLocked,
      lockReason,
    })

    // Evaluate lessons within this module
    modLessons.forEach((lesson) => {
      const isCompletedLesson = completedLessonIds.has(lesson.id)
      let isLessonLocked = false
      let lessonLockReason: string | undefined
      let prevUnlockTarget: { id: number; title: string } | undefined

      // If module is locked, all its lessons inherit the lock
      if (isModLocked) {
        isLessonLocked = true
        lessonLockReason = lockReason
      } else if (requireSequentialCourse) {
        // Sequential course requirement: preceding lesson must be completed
        if (prevLessonInCourse && !completedLessonIds.has(prevLessonInCourse.id)) {
          isLessonLocked = true
          lessonLockReason = `Complete "${prevLessonInCourse.title}" first`
          prevUnlockTarget = {
            id: prevLessonInCourse.id,
            title: prevLessonInCourse.title,
          }
        }
      }

      lessonStateMap.set(lesson.id, {
        lessonId: lesson.id,
        isCompleted: isCompletedLesson,
        isLocked: isLessonLocked,
        lockReason: lessonLockReason,
        prevLessonForUnlock: prevUnlockTarget,
      })

      prevLessonInCourse = lesson
    })
  })

  // 3. Evaluate unassigned lessons (lessons with module_id NULL)
  const unassigned = sortedLessons.filter((l) => !l.module_id)
  unassigned.forEach((lesson) => {
    const isCompletedLesson = completedLessonIds.has(lesson.id)
    let isLessonLocked = false
    let lessonLockReason: string | undefined
    let prevUnlockTarget: { id: number; title: string } | undefined

    if (requireSequentialCourse && prevLessonInCourse && !completedLessonIds.has(prevLessonInCourse.id)) {
      isLessonLocked = true
      lessonLockReason = `Complete "${prevLessonInCourse.title}" first`
      prevUnlockTarget = {
        id: prevLessonInCourse.id,
        title: prevLessonInCourse.title,
      }
    }

    lessonStateMap.set(lesson.id, {
      lessonId: lesson.id,
      isCompleted: isCompletedLesson,
      isLocked: isLessonLocked,
      lockReason: lessonLockReason,
      prevLessonForUnlock: prevUnlockTarget,
    })

    prevLessonInCourse = lesson
  })

  // 4. Compute overall course progress
  const totalLessonsCount = sortedLessons.length
  const completedLessonsCount = sortedLessons.filter((l) => completedLessonIds.has(l.id)).length
  const coursePercent = totalLessonsCount > 0 ? Math.round((completedLessonsCount / totalLessonsCount) * 100) : 0
  const isCourseCompleted = totalLessonsCount > 0 && completedLessonsCount === totalLessonsCount

  // 5. Determine resume lesson ID
  let resumeLessonId: number | null = null

  // Option A: Last viewed lesson if it is accessible and not locked
  if (lastViewedLessonId) {
    const viewedState = lessonStateMap.get(lastViewedLessonId)
    if (viewedState && !viewedState.isLocked) {
      resumeLessonId = lastViewedLessonId
    }
  }

  // Option B: First uncompleted, unlocked lesson
  if (!resumeLessonId) {
    const nextUncompleted = sortedLessons.find((l) => {
      const state = lessonStateMap.get(l.id)
      return state && !state.isCompleted && !state.isLocked
    })
    if (nextUncompleted) {
      resumeLessonId = nextUncompleted.id
    }
  }

  // Option C: Fallback to first accessible lesson
  if (!resumeLessonId && sortedLessons.length > 0) {
    const firstUnlocked = sortedLessons.find((l) => {
      const state = lessonStateMap.get(l.id)
      return state && !state.isLocked
    })
    resumeLessonId = firstUnlocked ? firstUnlocked.id : sortedLessons[0].id
  }

  // 6. Build structured response
  const evaluatedModules: EvaluatedModule[] = sortedModules.map((mod) => {
    const modProgress = moduleStateMap.get(mod.id)!
    const modLessons = sortedLessons
      .filter((l) => l.module_id === mod.id)
      .map((lesson) => ({
        ...lesson,
        progress: lessonStateMap.get(lesson.id)!,
      }))

    return {
      ...mod,
      progress: modProgress,
      lessons: modLessons,
    }
  })

  const evaluatedUnassigned = unassigned.map((lesson) => ({
    ...lesson,
    progress: lessonStateMap.get(lesson.id)!,
  }))

  return {
    modules: evaluatedModules,
    unassignedLessons: evaluatedUnassigned,
    courseProgress: {
      totalLessons: totalLessonsCount,
      completedLessons: completedLessonsCount,
      progressPercent: coursePercent,
      isCompleted: isCourseCompleted,
    },
    resumeLessonId,
  }
}
