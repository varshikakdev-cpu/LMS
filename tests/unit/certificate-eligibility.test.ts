import { describe, it, expect } from 'vitest'
import {
  evaluateEligibilityRules,
  type CourseCompletionRequirementCriteria,
} from '@/lib/certificates/eligibility-service'

describe('Certificate Eligibility Service (Authoritative Policy)', () => {
  const baseCriteria: CourseCompletionRequirementCriteria = {
    minLessonCompletionPct: 100,
    minExamPassScore: 70,
    requiresAllExams: true,
  }

  const defaultParams = {
    studentId: 'student-123',
    courseId: 101,
    tenantId: 'tenant-abc',
    criteria: baseCriteria,
    totalLessons: 5,
    completedLessonIds: [1, 2, 3, 4, 5],
    moduleLessonMap: new Map([
      ['mod-1', [1, 2, 3]],
      ['mod-2', [4, 5]],
    ]),
    totalExams: 1,
    examScores: [{ examId: 501, score: 85 }],
    totalExercises: 2,
    completedExerciseIds: [901, 902],
    aiEvaluations: [
      { status: 'approved_grade', passed: true, score: 90 },
      { status: 'finalized_grade', passed: true, score: 85 },
    ],
    hasActiveEnrollment: true,
  }

  it('approves an eligible student meeting all course, module, exam, exercise, and AI rubric requirements', () => {
    const result = evaluateEligibilityRules(defaultParams)

    expect(result.eligible).toBe(true)
    expect(result.reason).toBeUndefined()
    expect(result.completionSnapshot.allModulesCompleted).toBe(true)
    expect(result.completionSnapshot.allExamsPassed).toBe(true)
    expect(result.completionSnapshot.allExercisesPassed).toBe(true)
    expect(result.completionSnapshot.aiEvaluationsFinalized).toBe(true)
  })

  it('rejects a student with incomplete lessons below threshold', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      completedLessonIds: [1, 2, 3], // 3 of 5 = 60% < 100%
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Lesson completion (60.0%) is below required threshold')
  })

  it('rejects when a specific mandatory lesson is missing', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      criteria: {
        ...baseCriteria,
        minLessonCompletionPct: 80,
        requiredLessonIds: [5], // Lesson 5 is strictly mandatory
      },
      completedLessonIds: [1, 2, 3, 4], // 4 of 5 = 80%, but lesson 5 missing
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Mandatory lesson ID 5 has not been completed')
  })

  it('rejects when requireAllModules is true and a module has uncompleted lessons', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      criteria: {
        ...baseCriteria,
        minLessonCompletionPct: 70,
        requireAllModules: true,
      },
      completedLessonIds: [1, 2, 3, 4], // Module 2 (lessons 4, 5) has lesson 5 missing
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Module mod-2 has incomplete lessons')
  })

  it('rejects when exam score falls below passing threshold', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      examScores: [{ examId: 501, score: 65 }], // 65 < 70
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('did not meet the passing score')
  })

  it('rejects when an unsubmitted exam is required', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      totalExams: 2,
      examScores: [{ examId: 501, score: 90 }], // 1 of 2 submitted
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('completed 1 of 2 required exams')
  })

  it('vacuously satisfies exam requirement when a course has zero published exams (#696)', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      totalExams: 0,
      examScores: [],
    })

    expect(result.eligible).toBe(true)
    expect(result.completionSnapshot.allExamsPassed).toBe(true)
  })

  it('rejects when a mandatory coding exercise is incomplete', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      criteria: {
        ...baseCriteria,
        requiredExerciseIds: [901, 902, 903],
      },
      completedExerciseIds: [901, 902], // 903 missing
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Mandatory coding exercise ID 903 has not been completed')
  })

  it('strictly rejects when an AI evaluation is provisional or in review', () => {
    const provisionalStates = [
      'pending_ai',
      'instructor_review_required',
      'rejected_evaluation',
      'reassessment_requested',
    ]

    for (const status of provisionalStates) {
      const result = evaluateEligibilityRules({
        ...defaultParams,
        aiEvaluations: [
          { status: 'approved_grade', passed: true, score: 90 },
          { status, passed: false, score: null },
        ],
      })

      expect(result.eligible).toBe(false)
      expect(result.reason).toContain('Provisional or unfinalized AI evaluation pending instructor review')
    }
  })

  it('strictly rejects when an AI evaluation is finalized with failing grade', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      aiEvaluations: [
        { status: 'approved_grade', passed: true, score: 90 },
        { status: 'instructor_adjusted_grade', passed: false, score: 55 },
      ],
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('One or more graded assignments have not met passing criteria')
  })

  it('rejects when student has no active enrollment', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      hasActiveEnrollment: false,
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('does not have an active enrollment')
  })

  it('rejects an empty course with no published content', () => {
    const result = evaluateEligibilityRules({
      ...defaultParams,
      totalLessons: 0,
      totalExams: 0,
      totalExercises: 0,
      completedLessonIds: [],
    })

    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Course has no published lessons, exams, or exercises')
  })
})
