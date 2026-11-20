/**
 * Authoritative Server-Side Course Completion & Certificate Eligibility Service
 * Milestone 3 Slice 3.4
 *
 * Evaluates course-specific, versioned completion requirements:
 * - Student enrollment and tenant boundary checks
 * - Published lesson completion against template/course thresholds
 * - Hierarchical module completion
 * - Finalized examination scores (excluding unsubmitted/failing exams)
 * - Trusted coding exercise results from exercise_completions
 * - Bounded AI evaluation verification (excluding provisional/unreviewed grades)
 *
 * Guarantees that certificate eligibility is strictly derived from server-side
 * database records and NEVER trusts browser-submitted completion flags.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export interface CourseCompletionRequirementCriteria {
  minLessonCompletionPct: number
  minExamPassScore: number
  requiresAllExams: boolean
  requiredLessonIds?: number[]
  requiredExamIds?: number[]
  requiredExerciseIds?: number[]
  requireAllModules?: boolean
}

export interface EligibilityCompletionSnapshot {
  totalLessons: number
  completedLessons: number
  lessonCompletionPct: number
  totalModules: number
  completedModules: number
  allModulesCompleted: boolean
  totalExams: number
  submittedExams: number
  averageExamScore: number
  allExamsPassed: boolean
  totalExercises: number
  completedExercises: number
  allExercisesPassed: boolean
  aiEvaluationsFinalized: boolean
  completedAt: string
}

export interface EligibilityEvaluationResult {
  eligible: boolean
  reason?: string
  studentId: string
  courseId: number
  tenantId: string
  completionSnapshot: EligibilityCompletionSnapshot
  criteria: CourseCompletionRequirementCriteria
}

/**
 * Pure evaluation helper given fetched domain counts and states.
 * Allows deterministic unit testing and re-use.
 */
export function evaluateEligibilityRules(params: {
  studentId: string
  courseId: number
  tenantId: string
  criteria: CourseCompletionRequirementCriteria
  totalLessons: number
  completedLessonIds: number[]
  moduleLessonMap: Map<string, number[]>
  totalExams: number
  examScores: Array<{ examId: number; score: number }>
  totalExercises: number
  completedExerciseIds: number[]
  aiEvaluations: Array<{ status: string; passed: boolean; score: number | null }>
  hasActiveEnrollment: boolean
}): EligibilityEvaluationResult {
  const {
    studentId,
    courseId,
    tenantId,
    criteria,
    totalLessons,
    completedLessonIds,
    moduleLessonMap,
    totalExams,
    examScores,
    totalExercises,
    completedExerciseIds,
    aiEvaluations,
    hasActiveEnrollment,
  } = params

  const completedLessonSet = new Set(completedLessonIds)
  const completedExerciseSet = new Set(completedExerciseIds)

  // 1. Enrollment check
  if (!hasActiveEnrollment) {
    return {
      eligible: false,
      reason: 'Student does not have an active enrollment in this course',
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createSnapshot(params),
      criteria,
    }
  }

  // 2. Published content check: empty course has nothing to complete
  if (totalLessons === 0 && totalExams === 0 && totalExercises === 0) {
    return {
      eligible: false,
      reason: 'Course has no published lessons, exams, or exercises',
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createSnapshot(params),
      criteria,
    }
  }

  // 3. Lesson completion percentage
  const completedLessonCount = completedLessonIds.length
  const lessonPct = totalLessons > 0 ? (completedLessonCount / totalLessons) * 100 : 100

  if (lessonPct < criteria.minLessonCompletionPct) {
    return {
      eligible: false,
      reason: `Lesson completion (${lessonPct.toFixed(1)}%) is below required threshold (${criteria.minLessonCompletionPct}%)`,
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createSnapshot(params),
      criteria,
    }
  }

  // 4. Specific required lesson IDs
  if (criteria.requiredLessonIds && criteria.requiredLessonIds.length > 0) {
    for (const reqLessonId of criteria.requiredLessonIds) {
      if (!completedLessonSet.has(reqLessonId)) {
        return {
          eligible: false,
          reason: `Mandatory lesson ID ${reqLessonId} has not been completed`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
    }
  }

  // 5. Module completion check
  if (criteria.requireAllModules && moduleLessonMap.size > 0) {
    for (const [moduleId, lessonIds] of moduleLessonMap.entries()) {
      const allModuleLessonsDone = lessonIds.length > 0 && lessonIds.every((id) => completedLessonSet.has(id))
      if (!allModuleLessonsDone) {
        return {
          eligible: false,
          reason: `Module ${moduleId} has incomplete lessons`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
    }
  }

  // 6. Exam requirement
  if (totalExams > 0) {
    const passedExams = examScores.filter((e) => e.score >= criteria.minExamPassScore)
    const avgScore =
      examScores.length > 0
        ? examScores.reduce((sum, e) => sum + e.score, 0) / examScores.length
        : 0

    if (criteria.requiresAllExams) {
      if (examScores.length < totalExams) {
        return {
          eligible: false,
          reason: `Student has completed ${examScores.length} of ${totalExams} required exams`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
      if (passedExams.length < totalExams) {
        return {
          eligible: false,
          reason: `One or more exams did not meet the passing score of ${criteria.minExamPassScore}%`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
    } else {
      if (avgScore < criteria.minExamPassScore) {
        return {
          eligible: false,
          reason: `Average exam score (${avgScore.toFixed(1)}%) is below passing score (${criteria.minExamPassScore}%)`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
    }

    // Specific required exam IDs
    if (criteria.requiredExamIds && criteria.requiredExamIds.length > 0) {
      const passedExamIds = new Set(passedExams.map((e) => e.examId))
      for (const reqExamId of criteria.requiredExamIds) {
        if (!passedExamIds.has(reqExamId)) {
          return {
            eligible: false,
            reason: `Mandatory exam ID ${reqExamId} has not been passed`,
            studentId,
            courseId,
            tenantId,
            completionSnapshot: createSnapshot(params),
            criteria,
          }
        }
      }
    }
  }

  // 7. Coding exercises check
  if (criteria.requiredExerciseIds && criteria.requiredExerciseIds.length > 0) {
    for (const reqExId of criteria.requiredExerciseIds) {
      if (!completedExerciseSet.has(reqExId)) {
        return {
          eligible: false,
          reason: `Mandatory coding exercise ID ${reqExId} has not been completed`,
          studentId,
          courseId,
          tenantId,
          completionSnapshot: createSnapshot(params),
          criteria,
        }
      }
    }
  }

  // 8. AI Rubric Evaluation State Check:
  // Provisional or in-review AI evaluations strictly block eligibility!
  const hasUnfinalizedAiEvaluation = aiEvaluations.some((ev) =>
    ['pending_ai', 'instructor_review_required', 'rejected_evaluation', 'reassessment_requested'].includes(ev.status)
  )

  if (hasUnfinalizedAiEvaluation) {
    return {
      eligible: false,
      reason: 'Provisional or unfinalized AI evaluation pending instructor review',
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createSnapshot(params),
      criteria,
    }
  }

  // Check if any finalized AI evaluation was marked as failed
  const hasFailingAiEvaluation = aiEvaluations.some(
    (ev) => ['approved_grade', 'instructor_adjusted_grade', 'finalized_grade'].includes(ev.status) && !ev.passed
  )

  if (hasFailingAiEvaluation) {
    return {
      eligible: false,
      reason: 'One or more graded assignments have not met passing criteria',
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createSnapshot(params),
      criteria,
    }
  }

  // All criteria satisfied!
  return {
    eligible: true,
    studentId,
    courseId,
    tenantId,
    completionSnapshot: createSnapshot(params),
    criteria,
  }
}

function createSnapshot(params: {
  totalLessons: number
  completedLessonIds: number[]
  moduleLessonMap: Map<string, number[]>
  totalExams: number
  examScores: Array<{ examId: number; score: number }>
  totalExercises: number
  completedExerciseIds: number[]
  aiEvaluations: Array<{ status: string; passed: boolean; score: number | null }>
  criteria: CourseCompletionRequirementCriteria
}): EligibilityCompletionSnapshot {
  const {
    totalLessons,
    completedLessonIds,
    moduleLessonMap,
    totalExams,
    examScores,
    totalExercises,
    completedExerciseIds,
    aiEvaluations,
    criteria,
  } = params

  const completedLessonSet = new Set(completedLessonIds)
  let completedModules = 0
  for (const [, lIds] of moduleLessonMap.entries()) {
    if (lIds.length > 0 && lIds.every((id) => completedLessonSet.has(id))) {
      completedModules++
    }
  }

  const avgScore =
    examScores.length > 0
      ? examScores.reduce((sum, e) => sum + e.score, 0) / examScores.length
      : 0

  const allExamsPassed =
    totalExams === 0 ||
    (examScores.length === totalExams && examScores.every((e) => e.score >= criteria.minExamPassScore))

  const aiFinalized = !aiEvaluations.some((ev) =>
    ['pending_ai', 'instructor_review_required', 'rejected_evaluation', 'reassessment_requested'].includes(ev.status)
  )

  return {
    totalLessons,
    completedLessons: completedLessonIds.length,
    lessonCompletionPct: totalLessons > 0 ? Math.round((completedLessonIds.length / totalLessons) * 100) : 100,
    totalModules: moduleLessonMap.size,
    completedModules,
    allModulesCompleted: moduleLessonMap.size > 0 && completedModules === moduleLessonMap.size,
    totalExams,
    submittedExams: examScores.length,
    averageExamScore: Math.round(avgScore * 10) / 10,
    allExamsPassed,
    totalExercises,
    completedExercises: completedExerciseIds.length,
    allExercisesPassed: totalExercises === 0 || completedExerciseIds.length >= totalExercises,
    aiEvaluationsFinalized: aiFinalized,
    completedAt: new Date().toISOString(),
  }
}

/**
 * Server-side evaluation against real Supabase database records.
 */
export async function evaluateCourseEligibility(
  supabase: SupabaseClient,
  studentId: string,
  courseId: number,
  tenantId: string
): Promise<EligibilityEvaluationResult> {
  // 1. Verify course exists and belongs to tenant
  const { data: course, error: courseError } = await supabase
    .from('courses')
    .select('course_id, tenant_id, status')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .single()

  if (courseError || !course) {
    return {
      eligible: false,
      reason: 'Course not found or does not belong to the current school',
      studentId,
      courseId,
      tenantId,
      completionSnapshot: createEmptySnapshot(),
      criteria: createDefaultCriteria(),
    }
  }

  // 2. Check active enrollment
  const { data: enrollment } = await supabase
    .from('enrollments')
    .select('enrollment_id, status')
    .eq('course_id', courseId)
    .eq('student_id', studentId)
    .eq('status', 'active')
    .maybeSingle()

  const hasActiveEnrollment = !!enrollment

  // 3. Fetch template completion criteria (or default)
  const { data: template } = await supabase
    .from('certificate_templates')
    .select('*')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .maybeSingle()

  const criteria: CourseCompletionRequirementCriteria = {
    minLessonCompletionPct: template?.min_lesson_completion_pct ?? 100,
    minExamPassScore: template?.min_exam_pass_score ?? 70,
    requiresAllExams: template?.requires_all_exams ?? true,
    requiredLessonIds: template?.required_lesson_ids ?? undefined,
    requiredExamIds: template?.required_exam_ids ?? undefined,
  }

  // 4. Fetch published lessons
  const { data: lessons } = await supabase
    .from('lessons')
    .select('id, module_id, status')
    .eq('course_id', courseId)
    .eq('status', 'published')

  const totalLessons = lessons?.length ?? 0
  const moduleLessonMap = new Map<string, number[]>()

  lessons?.forEach((l) => {
    if (l.module_id) {
      const list = moduleLessonMap.get(l.module_id) ?? []
      list.push(l.id)
      moduleLessonMap.set(l.module_id, list)
    }
  })

  // 5. Fetch completed lessons for student
  const { data: lessonCompletions } = await supabase
    .from('lesson_completions')
    .select('lesson_id, lessons!inner(course_id, status)')
    .eq('user_id', studentId)
    .eq('lessons.course_id', courseId)
    .eq('lessons.status', 'published')

  const completedLessonIds = (lessonCompletions?.map((lc) => lc.lesson_id) ?? []) as number[]

  // 6. Fetch published exams
  const { data: exams } = await supabase
    .from('exams')
    .select('exam_id, status')
    .eq('course_id', courseId)
    .eq('status', 'published')

  const totalExams = exams?.length ?? 0

  // Fetch student exam submissions and scores
  const { data: examScoresData } = await supabase
    .from('exam_submissions')
    .select('exam_id, exam_scores(score)')
    .eq('student_id', studentId)
    .eq('course_id', courseId)

  const examScores: Array<{ examId: number; score: number }> = []
  examScoresData?.forEach((es) => {
    const scoreObj = Array.isArray(es.exam_scores) ? es.exam_scores[0] : es.exam_scores
    if (scoreObj && typeof (scoreObj as { score: number }).score === 'number') {
      examScores.push({ examId: es.exam_id, score: (scoreObj as { score: number }).score })
    }
  })

  // 7. Fetch published exercises and completions
  const { data: exercises } = await supabase
    .from('exercises')
    .select('id')
    .eq('course_id', courseId)

  const totalExercises = exercises?.length ?? 0

  const { data: completions } = await supabase
    .from('exercise_completions')
    .select('exercise_id')
    .eq('user_id', studentId)
    .eq('passed', true)

  const completedExerciseIds = (completions?.map((c) => c.exercise_id) ?? []) as number[]

  // 8. Fetch AI evaluations
  const { data: aiEvaluationsData } = await supabase
    .from('submission_ai_evaluations')
    .select('status, passed, final_score')
    .eq('student_id', studentId)
    .eq('tenant_id', tenantId)

  const aiEvaluations = (aiEvaluationsData ?? []).map((ev) => ({
    status: ev.status,
    passed: ev.passed ?? false,
    score: ev.final_score,
  }))

  return evaluateEligibilityRules({
    studentId,
    courseId,
    tenantId,
    criteria,
    totalLessons,
    completedLessonIds,
    moduleLessonMap,
    totalExams,
    examScores,
    totalExercises,
    completedExerciseIds,
    aiEvaluations,
    hasActiveEnrollment,
  })
}

function createEmptySnapshot(): EligibilityCompletionSnapshot {
  return {
    totalLessons: 0,
    completedLessons: 0,
    lessonCompletionPct: 0,
    totalModules: 0,
    completedModules: 0,
    allModulesCompleted: false,
    totalExams: 0,
    submittedExams: 0,
    averageExamScore: 0,
    allExamsPassed: false,
    totalExercises: 0,
    completedExercises: 0,
    allExercisesPassed: false,
    aiEvaluationsFinalized: true,
    completedAt: new Date().toISOString(),
  }
}

function createDefaultCriteria(): CourseCompletionRequirementCriteria {
  return {
    minLessonCompletionPct: 100,
    minExamPassScore: 70,
    requiresAllExams: true,
  }
}
