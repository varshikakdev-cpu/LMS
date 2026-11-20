import { describe, it, expect } from 'vitest'
import {
  evaluateCurriculumProgression,
  type ProgressionLesson,
} from '@/lib/curriculum/progression'
import type { CourseModule } from '@/lib/curriculum/modules'

describe('Curriculum Progression Engine', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'
  const courseId = 101

  const mockModules: CourseModule[] = [
    {
      id: 'mod-1',
      course_id: courseId,
      tenant_id: tenantId,
      title: 'Module 1: Getting Started',
      description: null,
      sequence: 1,
      status: 'published',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    },
    {
      id: 'mod-2',
      course_id: courseId,
      tenant_id: tenantId,
      title: 'Module 2: Advanced Topics',
      description: null,
      sequence: 2,
      status: 'published',
      unlock_type: 'sequential',
      unlock_after_days: null,
      unlock_at: null,
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    },
    {
      id: 'mod-3',
      course_id: courseId,
      tenant_id: tenantId,
      title: 'Module 3: Special Release',
      description: null,
      sequence: 3,
      status: 'published',
      unlock_type: 'date',
      unlock_after_days: null,
      unlock_at: '2026-12-01T00:00:00Z',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    },
  ]

  const mockLessons: ProgressionLesson[] = [
    { id: 1, course_id: courseId, module_id: 'mod-1', title: 'Lesson 1.1', sequence: 1, status: 'published' },
    { id: 2, course_id: courseId, module_id: 'mod-1', title: 'Lesson 1.2', sequence: 2, status: 'published' },
    { id: 3, course_id: courseId, module_id: 'mod-2', title: 'Lesson 2.1', sequence: 3, status: 'published' },
    { id: 4, course_id: courseId, module_id: 'mod-2', title: 'Lesson 2.2', sequence: 4, status: 'published' },
    { id: 5, course_id: courseId, module_id: 'mod-3', title: 'Lesson 3.1', sequence: 5, status: 'published' },
    { id: 6, course_id: courseId, module_id: null, title: 'Unassigned Lesson', sequence: 6, status: 'published' },
  ]

  const currentTime = new Date('2026-11-19T12:00:00Z')

  it('evaluates immediate access correctly for beginner modules', () => {
    const result = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>(),
      currentTimestamp: currentTime,
    })

    // Module 1 is immediate -> unlocked
    expect(result.modules[0].progress.isLocked).toBe(false)
    expect(result.modules[0].lessons[0].progress.isLocked).toBe(false)
    expect(result.modules[0].lessons[1].progress.isLocked).toBe(false)

    // Module 2 is sequential and Module 1 has 0 completions -> locked
    expect(result.modules[1].progress.isLocked).toBe(true)
    expect(result.modules[1].lessons[0].progress.isLocked).toBe(true)
    expect(result.modules[1].lessons[1].progress.isLocked).toBe(true)
  })

  it('unlocks sequential module once prior module is fully completed', () => {
    // Student completes both lessons of Module 1
    const completed = new Set<number>([1, 2])
    const result = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: completed,
      currentTimestamp: currentTime,
    })

    // Module 1 is 100% completed
    expect(result.modules[0].progress.isCompleted).toBe(true)
    expect(result.modules[0].progress.progressPercent).toBe(100)

    // Module 2 is now unlocked!
    expect(result.modules[1].progress.isLocked).toBe(false)
    expect(result.modules[1].lessons[0].progress.isLocked).toBe(false)
    expect(result.modules[1].lessons[1].progress.isLocked).toBe(false)
  })

  it('evaluates date-locked modules correctly before and after scheduled release', () => {
    const completed = new Set<number>([1, 2, 3, 4])

    // Before release (2026-11-19 < 2026-12-01) -> locked
    const lockedResult = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: completed,
      currentTimestamp: currentTime,
    })
    expect(lockedResult.modules[2].progress.isLocked).toBe(true)
    expect(lockedResult.modules[2].progress.lockReason).toContain('Available on')

    // After release (2026-12-02 > 2026-12-01) -> unlocked
    const futureTime = new Date('2026-12-02T12:00:00Z')
    const unlockedResult = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: completed,
      currentTimestamp: futureTime,
    })
    expect(unlockedResult.modules[2].progress.isLocked).toBe(false)
    expect(unlockedResult.modules[2].lessons[0].progress.isLocked).toBe(false)
  })

  it('enforces course-level sequential prerequisite unlocking', () => {
    // When course requires sequential completion:
    const result = evaluateCurriculumProgression({
      modules: [mockModules[0]],
      lessons: [mockLessons[0], mockLessons[1]],
      completedLessonIds: new Set<number>(), // Neither completed
      requireSequentialCourse: true,
      currentTimestamp: currentTime,
    })

    // Lesson 1 is unlocked
    expect(result.modules[0].lessons[0].progress.isLocked).toBe(false)
    // Lesson 2 is locked waiting on Lesson 1
    expect(result.modules[0].lessons[1].progress.isLocked).toBe(true)
    expect(result.modules[0].lessons[1].progress.prevLessonForUnlock?.id).toBe(1)
  })

  it('computes resumeLessonId accurately based on learning records', () => {
    // Case A: Last viewed lesson is valid and unlocked
    const resA = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([1]),
      lastViewedLessonId: 2,
      currentTimestamp: currentTime,
    })
    expect(resA.resumeLessonId).toBe(2)

    // Case B: No last viewed lesson -> selects first uncompleted unlocked lesson
    const resB = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([1]),
      lastViewedLessonId: null,
      currentTimestamp: currentTime,
    })
    expect(resB.resumeLessonId).toBe(2)

    // Case C: All completed -> falls back to first lesson
    const resC = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([1, 2, 3, 4, 5, 6]),
      lastViewedLessonId: null,
      currentTimestamp: new Date('2026-12-05T00:00:00Z'),
    })
    expect(resC.resumeLessonId).toBe(1)
  })

  it('gracefully handles unassigned lessons in curriculum hierarchy', () => {
    const result = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([6]), // unassigned completed
      currentTimestamp: currentTime,
    })

    expect(result.unassignedLessons).toHaveLength(1)
    expect(result.unassignedLessons[0].id).toBe(6)
    expect(result.unassignedLessons[0].progress.isCompleted).toBe(true)
  })

  it('requires coding exercises to be completed before module is marked complete', () => {
    const moduleExerciseMap = new Map<string, number[]>([['mod-1', [901]]])

    // Scenario 1: All lessons in Mod 1 completed, but coding exercise 901 not completed
    const resultIncomplete = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([1, 2]),
      completedExerciseIds: new Set<number>(),
      moduleExerciseMap,
      currentTimestamp: currentTime,
    })

    expect(resultIncomplete.modules[0].progress.isCompleted).toBe(false)
    expect(resultIncomplete.modules[0].progress.progressPercent).toBe(67) // 2 of 3 items

    // Scenario 2: Coding exercise 901 is completed alongside lessons
    const resultComplete = evaluateCurriculumProgression({
      modules: mockModules,
      lessons: mockLessons,
      completedLessonIds: new Set<number>([1, 2]),
      completedExerciseIds: new Set<number>([901]),
      moduleExerciseMap,
      currentTimestamp: currentTime,
    })

    expect(resultComplete.modules[0].progress.isCompleted).toBe(true)
    expect(resultComplete.modules[0].progress.progressPercent).toBe(100)
  })
})
