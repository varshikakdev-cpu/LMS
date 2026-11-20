'use server'

import { actionHandler, requireTeacherOrAdmin, verifyCourseOwnership } from '@/lib/actions/utils'
import { revalidatePath } from 'next/cache'
import {
  type EvaluationReviewStatus,
  isValidStatusTransition,
} from '@/lib/rubrics/rubric-engine'
import { recordExerciseCompletion } from '@/lib/exercises/record-completion'
import { createAdminClient } from '@/lib/supabase/admin'

export interface InstructorReviewInput {
  evaluationId: string
  decision: 'approve' | 'adjust' | 'reject' | 'request_reassessment'
  justification: string
  adjustedScore?: number | null
  adjustedCriteriaScores?: Record<string, number>
  teacherFeedback?: string | null
}

/**
 * Retrieves submissions awaiting instructor review within the teacher's tenant.
 */
export async function getPendingReviewSubmissions(courseId?: number) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    if (courseId) {
      await verifyCourseOwnership(ctx, courseId)
    }

    let query = ctx.supabase
      .from('submission_ai_evaluations')
      .select(`
        id,
        tenant_id,
        exercise_id,
        exam_id,
        student_id,
        rubric_id,
        rubric_version,
        status,
        proposed_score,
        final_score,
        passed,
        confidence_score,
        criterion_scores,
        overall_feedback,
        strengths,
        improvements,
        model_id,
        created_at,
        reviewed_at,
        exercises(id, title, course_id, passing_score),
        rubrics(id, title, grading_policy)
      `)
      .eq('tenant_id', ctx.tenantId)
      .in('status', ['instructor_review_required', 'pending_evaluation', 'ai_feedback_ready'])
      .order('created_at', { ascending: false })

    if (courseId) {
      query = query.eq('exercises.course_id', courseId)
    }

    const { data, error } = await query
    if (error) throw error

    return { submissions: data || [] }
  })
}

/**
 * Submits an authoritative instructor review, applying grade approvals,
 * manual overrides, or reassessment requests with full audit tracking.
 */
export async function submitInstructorReview(input: InstructorReviewInput) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()

    if (!input.justification?.trim()) {
      throw new Error('Instructor justification is required for all review actions')
    }

    // Read target evaluation
    const { data: evaluation, error: fetchError } = await ctx.supabase
      .from('submission_ai_evaluations')
      .select('*, exercises(id, course_id, passing_score)')
      .eq('id', input.evaluationId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (fetchError || !evaluation) {
      throw new Error('Submission evaluation not found')
    }

    const currentStatus = evaluation.status as EvaluationReviewStatus
    let targetStatus: EvaluationReviewStatus
    let finalScore: number | null = evaluation.final_score

    switch (input.decision) {
      case 'approve':
        targetStatus = 'approved_grade'
        finalScore = evaluation.proposed_score
        break

      case 'adjust':
        if (typeof input.adjustedScore !== 'number') {
          throw new Error('Adjusted score is required when modifying a grade')
        }
        targetStatus = 'instructor_adjusted_grade'
        finalScore = Math.min(100, Math.max(0, Math.round(input.adjustedScore)))
        break

      case 'reject':
        targetStatus = 'rejected_evaluation'
        finalScore = 0
        break

      case 'request_reassessment':
        targetStatus = 'reassessment_requested'
        break

      default:
        throw new Error('Invalid review decision')
    }

    if (!isValidStatusTransition(currentStatus, targetStatus)) {
      throw new Error(`Invalid status transition from "${currentStatus}" to "${targetStatus}"`)
    }

    const now = new Date().toISOString()
    const exercise = evaluation.exercises as unknown as { course_id?: number; passing_score?: number | null } | null
    const passingThreshold = exercise?.passing_score ?? 70
    const isPassing = finalScore !== null && finalScore >= passingThreshold

    const updatePayload: Record<string, unknown> = {
      status: targetStatus,
      final_score: finalScore,
      passed: isPassing,
      teacher_reviewer_id: ctx.userId,
      reviewed_at: now,
      teacher_notes: input.justification.trim(),
      updated_at: now,
    }

    if (input.teacherFeedback?.trim()) {
      updatePayload.overall_feedback = input.teacherFeedback.trim()
    }

    const admin = createAdminClient()

    // 1. Update evaluation row
    const { error: updateError } = await admin
      .from('submission_ai_evaluations')
      .update(updatePayload)
      .eq('id', evaluation.id)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    // 2. Append immutable audit log
    await admin.from('grading_audit_logs').insert({
      tenant_id: ctx.tenantId,
      evaluation_id: evaluation.id,
      actor_id: ctx.userId,
      action: `instructor_decision_${input.decision}`,
      previous_status: currentStatus,
      new_status: targetStatus,
      previous_score: evaluation.final_score ?? evaluation.proposed_score,
      new_score: finalScore,
      justification: input.justification.trim(),
      metadata: {
        adjusted_criteria_scores: input.adjustedCriteriaScores || null,
        decision: input.decision,
      },
    })

    // 3. If approved/adjusted and passing, record idempotent course exercise completion
    let completionRecorded = false
    if (evaluation.exercise_id && isPassing && (targetStatus === 'approved_grade' || targetStatus === 'instructor_adjusted_grade')) {
      const completionRes = await recordExerciseCompletion(admin, {
        exerciseId: evaluation.exercise_id,
        userId: evaluation.student_id,
        score: finalScore ?? 70,
        completedBy: ctx.userId,
      })
      completionRecorded = completionRes.created
    }

    if (exercise?.course_id) {
      revalidatePath(`/dashboard/teacher/courses/${exercise.course_id}/exercises`)
      revalidatePath(`/dashboard/student/courses/${exercise.course_id}/exercises/${evaluation.exercise_id}`)
    }

    return {
      evaluationId: evaluation.id,
      status: targetStatus,
      finalScore,
      passed: isPassing,
      completionRecorded,
    }
  })
}
