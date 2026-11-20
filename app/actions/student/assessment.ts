'use server'

import { actionHandler, authenticateUser } from '@/lib/actions/utils'
import { hasCourseAccess } from '@/lib/services/course-access'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  calculateRemainingSeconds,
  evaluateExamSubmission,
  isAttemptTimedOut,
  sanitizeQuestionsForStudent,
  type ExamKeyedQuestion,
  type SanitizedQuestion,
  type QuestionType,
} from '@/lib/exams/assessment-engine'
import { loadExamQuestions } from '@/lib/exams/grade'
import { revalidatePath } from 'next/cache'

export interface StartExamAttemptResult {
  attemptId: string
  attemptNumber: number
  startedAt: string
  expiresAt: string
  durationMinutes: number
  remainingSeconds: number
  savedAnswers: Record<string, unknown>
  questions: SanitizedQuestion[]
  maxAttempts: number | null
  passingScorePercentage: number
  title: string
  description: string | null
  isResumed: boolean
}

/**
 * Initiates or resumes a server-authoritative exam attempt.
 * Enforces course entitlement, attempt limits, and deadline calculation.
 */
export async function startExamAttempt(courseId: number, examId: number) {
  return actionHandler<StartExamAttemptResult>(async () => {
    const ctx = await authenticateUser()

    // 1. Verify Course Entitlement
    const isEntitled = await hasCourseAccess(ctx.supabase, ctx.userId, courseId)
    if (!isEntitled) {
      throw new Error('Course enrollment or access grant required to take this assessment')
    }

    // 2. Fetch Exam Details
    const { data: exam, error: examError } = await ctx.supabase
      .from('exams')
      .select('exam_id, course_id, title, description, duration, status, max_attempts, passing_score_percentage, shuffle_questions, shuffle_options')
      .eq('exam_id', examId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (examError || !exam) {
      throw new Error('Assessment not found')
    }

    if (exam.status !== 'published') {
      throw new Error('This assessment is not currently published')
    }

    // 3. Check for existing active (in_progress) attempt
    const { data: activeAttempt, error: activeError } = await ctx.supabase
      .from('exam_attempts')
      .select('*')
      .eq('exam_id', examId)
      .eq('student_id', ctx.userId)
      .eq('tenant_id', ctx.tenantId)
      .eq('status', 'in_progress')
      .maybeSingle()

    if (activeError) throw activeError

    let currentAttempt = activeAttempt

    // If active attempt is timed out past grace period, close it
    if (currentAttempt && isAttemptTimedOut(currentAttempt.expires_at, 60)) {
      await ctx.supabase
        .from('exam_attempts')
        .update({ status: 'timed_out', submitted_at: new Date().toISOString() })
        .eq('id', currentAttempt.id)
      currentAttempt = null
    }

    // 4. If no active attempt, check attempt limits and create a new one
    if (!currentAttempt) {
      const { count: completedCount, error: countError } = await ctx.supabase
        .from('exam_attempts')
        .select('*', { count: 'exact', head: true })
        .eq('exam_id', examId)
        .eq('student_id', ctx.userId)
        .eq('tenant_id', ctx.tenantId)
        .in('status', ['submitted', 'timed_out'])

      if (countError) throw countError

      const priorAttempts = completedCount || 0
      const maxAllowed = exam.max_attempts ?? 1

      if (maxAllowed !== null && priorAttempts >= maxAllowed) {
        throw new Error(`Maximum attempt limit (${maxAllowed}) reached for this assessment`)
      }

      const durationMinutes = exam.duration || 60
      const now = new Date()
      const expiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000)

      const { data: newAttempt, error: createError } = await ctx.supabase
        .from('exam_attempts')
        .insert({
          exam_id: examId,
          tenant_id: ctx.tenantId,
          student_id: ctx.userId,
          attempt_number: priorAttempts + 1,
          started_at: now.toISOString(),
          expires_at: expiresAt.toISOString(),
          status: 'in_progress',
          saved_answers: {},
        })
        .select('*')
        .single()

      if (createError) throw createError
      currentAttempt = newAttempt
    }

    // 5. Load and sanitize exam questions (STRICT: no answer keys to client)
    const admin = createAdminClient()
    const loaded = await loadExamQuestions(admin, examId)
    if (!loaded.ok) {
      throw new Error('Failed to load assessment questions')
    }

    const keyedQuestions = loaded.questions.map((q) => ({
      question_id: q.question_id,
      question_text: q.question_text,
      question_type: q.question_type as QuestionType,
      points_possible: q.points || 10,
      sequence: 0,
      options: q.options?.map((opt) => ({
        option_id: opt.option_id,
        option_text: opt.option_text,
      })),
    })) as ExamKeyedQuestion[]

    const sanitized = sanitizeQuestionsForStudent(keyedQuestions, {
      shuffleQuestions: exam.shuffle_questions,
      shuffleOptions: exam.shuffle_options,
    })

    const remainingSec = calculateRemainingSeconds(currentAttempt.expires_at)

    return {
      attemptId: currentAttempt.id,
      attemptNumber: currentAttempt.attempt_number,
      startedAt: currentAttempt.started_at,
      expiresAt: currentAttempt.expires_at,
      durationMinutes: exam.duration || 60,
      remainingSeconds: remainingSec,
      savedAnswers: currentAttempt.saved_answers || {},
      questions: sanitized,
      maxAttempts: exam.max_attempts,
      passingScorePercentage: Number(exam.passing_score_percentage) || 70.0,
      title: exam.title,
      description: exam.description,
      isResumed: Boolean(activeAttempt && activeAttempt.id === currentAttempt.id),
    }
  })
}

/**
 * Autosaves student progress periodically or between question changes.
 */
export async function saveExamAttemptProgress(attemptId: string, answers: Record<string, unknown>) {
  return actionHandler(async () => {
    const ctx = await authenticateUser()

    const { data: attempt, error: fetchError } = await ctx.supabase
      .from('exam_attempts')
      .select('id, expires_at, status')
      .eq('id', attemptId)
      .eq('student_id', ctx.userId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (fetchError || !attempt) throw new Error('Attempt not found')

    if (attempt.status !== 'in_progress') {
      throw new Error('Cannot save answers for an attempt that is no longer in progress')
    }

    // Verify deadline (allowing 30s grace)
    if (isAttemptTimedOut(attempt.expires_at, 30)) {
      throw new Error('Assessment time limit has expired')
    }

    const { error: updateError } = await ctx.supabase
      .from('exam_attempts')
      .update({
        saved_answers: answers,
        updated_at: new Date().toISOString(),
      })
      .eq('id', attemptId)

    if (updateError) throw updateError

    return { success: true, savedAt: new Date().toISOString() }
  })
}

/**
 * Submits and deterministically evaluates an exam attempt.
 */
export async function submitExamAttempt(attemptId: string, answers: Record<string, unknown>) {
  return actionHandler(async () => {
    const ctx = await authenticateUser()
    const admin = createAdminClient()

    // 1. Fetch attempt and exam
    const { data: attempt, error: attemptError } = await ctx.supabase
      .from('exam_attempts')
      .select('id, exam_id, expires_at, status, attempt_number')
      .eq('id', attemptId)
      .eq('student_id', ctx.userId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (attemptError || !attempt) throw new Error('Attempt not found')

    // If already submitted, return existing result (idempotency)
    if (attempt.status === 'submitted') {
      return getExamAttemptResult(attemptId)
    }

    // 2. Check timing
    const timedOut = isAttemptTimedOut(attempt.expires_at, 60)
    const finalStatus = timedOut ? 'timed_out' : 'submitted'

    // 3. Load exam and questions with answer keys
    const { data: exam, error: examError } = await ctx.supabase
      .from('exams')
      .select('exam_id, course_id, passing_score_percentage')
      .eq('exam_id', attempt.exam_id)
      .single()

    if (examError || !exam) throw new Error('Exam not found')

    const loaded = await loadExamQuestions(admin, attempt.exam_id)
    if (!loaded.ok) throw new Error('Failed to evaluate assessment')

    // 4. Perform deterministic objective scoring
    const keyedQuestions = loaded.questions.map((q) => ({
      question_id: q.question_id,
      question_text: q.question_text,
      question_type: q.question_type as QuestionType,
      points_possible: q.points || 10,
      sequence: 0,
      options: q.options,
      correct_answer: q.correct_answer,
      grading_rubric: q.grading_rubric,
      ai_grading_criteria: q.ai_grading_criteria,
      expected_keywords: q.expected_keywords ?? [],
      correct_option_ids: q.options?.filter((o) => o.is_correct).map((o) => o.option_id) ?? [],
    })) as ExamKeyedQuestion[]

    const passingThreshold = Number(exam.passing_score_percentage) || 70.0

    const summary = evaluateExamSubmission({
      questions: keyedQuestions,
      answers,
      passingScorePercentage: passingThreshold,
    })

    // 5. Update exam_attempts record
    const { error: updateError } = await ctx.supabase
      .from('exam_attempts')
      .update({
        status: finalStatus,
        submitted_at: new Date().toISOString(),
        saved_answers: answers,
        score: summary.scorePercentage,
        points_earned: summary.totalPointsEarned,
        points_possible: summary.totalPointsPossible,
        passed: summary.passed,
        feedback: summary.questionResults,
      })
      .eq('id', attemptId)

    if (updateError) throw updateError

    // 6. Dual-write to legacy exam_submissions & exam_scores for backward compatibility
    try {
      await admin.from('exam_submissions').upsert(
        {
          exam_id: attempt.exam_id,
          student_id: ctx.userId,
          tenant_id: ctx.tenantId,
          submission_date: new Date().toISOString(),
          review_status: 'reviewed',
        },
        { onConflict: 'exam_id,student_id' }
      )

      const { data: legacySub } = await admin
        .from('exam_submissions')
        .select('submission_id')
        .eq('exam_id', attempt.exam_id)
        .eq('student_id', ctx.userId)
        .maybeSingle()

      if (legacySub) {
        await admin.from('exam_scores').upsert(
          {
            submission_id: legacySub.submission_id,
            student_id: ctx.userId,
            exam_id: attempt.exam_id,
            score: summary.scorePercentage,
            feedback: summary.passed
              ? 'Passed assessment with satisfactory score'
              : 'Assessment completed below passing threshold',
            evaluated_at: new Date().toISOString(),
          },
          { onConflict: 'submission_id' }
        )
      }
    } catch (legacyErr) {
      console.warn('Legacy sync non-critical warning:', legacyErr)
    }

    revalidatePath(`/dashboard/student/courses/${exam.course_id}/exams/${attempt.exam_id}`)

    return {
      attemptId,
      status: finalStatus,
      score: summary.scorePercentage,
      passed: summary.passed,
      pointsEarned: summary.totalPointsEarned,
      pointsPossible: summary.totalPointsPossible,
      passingThreshold,
      feedback: summary.questionResults,
    }
  })
}

/**
 * Retrieves the result of a completed exam attempt.
 */
export async function getExamAttemptResult(attemptId: string) {
  return actionHandler(async () => {
    const ctx = await authenticateUser()

    const { data: attempt, error } = await ctx.supabase
      .from('exam_attempts')
      .select('*')
      .eq('id', attemptId)
      .eq('student_id', ctx.userId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (error || !attempt) throw new Error('Attempt result not found')

    // Check retake eligibility
    const { data: exam } = await ctx.supabase
      .from('exams')
      .select('max_attempts, passing_score_percentage')
      .eq('exam_id', attempt.exam_id)
      .single()

    const { count: completedCount } = await ctx.supabase
      .from('exam_attempts')
      .select('*', { count: 'exact', head: true })
      .eq('exam_id', attempt.exam_id)
      .eq('student_id', ctx.userId)
      .in('status', ['submitted', 'timed_out'])

    const maxAttempts = exam?.max_attempts ?? 1
    const attemptsUsed = completedCount || 1
    const canRetake = maxAttempts === null || attemptsUsed < maxAttempts

    return {
      attemptId: attempt.id,
      attemptNumber: attempt.attempt_number,
      examId: attempt.exam_id,
      status: attempt.status,
      score: Number(attempt.score) || 0,
      passed: Boolean(attempt.passed),
      pointsEarned: Number(attempt.points_earned) || 0,
      pointsPossible: Number(attempt.points_possible) || 0,
      passingThreshold: Number(exam?.passing_score_percentage) || 70,
      feedback: attempt.feedback || {},
      submittedAt: attempt.submitted_at,
      canRetake,
      attemptsRemaining: maxAttempts !== null ? Math.max(0, maxAttempts - attemptsUsed) : 999,
    }
  })
}
