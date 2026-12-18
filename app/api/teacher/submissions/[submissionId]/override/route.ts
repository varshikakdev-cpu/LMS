import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { paymentAuthLimiter } from '@/lib/rate-limit'
import { NextRequest } from 'next/server'
import { track } from '@/lib/analytics/server'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'
import { z } from 'zod'

const overrideSchema = z.object({
  score: z.number().min(0).max(100),
  feedback: z.string().max(5000).nullable().optional(),
  teacher_notes: z.string().max(5000).nullable().optional(),
  question_overrides: z
    .array(
      z.object({
        question_id: z.coerce.number().int().positive(),
        is_correct: z.boolean(),
        feedback: z.string().max(2000).nullable().optional(),
      })
    )
    .max(200)
    .optional(),
})

// POST /api/teacher/submissions/[submissionId]/override
export async function POST(req: NextRequest, { params }: { params: Promise<{ submissionId: string }> }) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })

  const { data: membership } = await supabase
    .from('tenant_users')
    .select('role')
    .eq('user_id', user.id)
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .in('role', ['teacher', 'admin'])
    .maybeSingle()
  if (!membership) return new Response('Forbidden', { status: 403 })

  try {
    await paymentAuthLimiter.check(30, user.id)
  } catch {
    return Response.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { submissionId } = await params
  const numericSubmissionId = Number(submissionId)
  if (!Number.isInteger(numericSubmissionId) || numericSubmissionId <= 0) {
    return Response.json({ error: 'Invalid submission id' }, { status: 400 })
  }

  const parsed = overrideSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: 'Invalid override payload' }, { status: 400 })
  }
  const { score, feedback, teacher_notes, question_overrides } = parsed.data

  // Validate submission belongs to tenant. `score` and `ai_model_used` ride
  // along on the query that already has to happen — they are what makes
  // `ai_grade_overridden` meaningful (was the grade being replaced an AI grade,
  // and by how much did the human move it) at no extra round trip.
  const { data: submission } = await supabase
    .from('exam_submissions')
    .select('submission_id, exam_id, score, ai_model_used, exam:exams!inner(course:courses!inner(tenant_id))')
    .eq('submission_id', numericSubmissionId)
    .single()

  const examCourse = (submission as { exam?: { course?: { tenant_id?: string } } } | null)?.exam?.course
  if (!submission || !examCourse || examCourse.tenant_id !== tenantId) {
    return Response.json({ error: 'Submission not found' }, { status: 404 })
  }

  // Update overall score
  const { error: scoreError } = await supabase
    .from('exam_scores')
    .upsert({
      submission_id: numericSubmissionId,
      score,
      feedback: feedback ?? null,
      teacher_id: user.id,
      teacher_notes: teacher_notes ?? null,
      is_overridden: true,
      reviewed_at: new Date().toISOString()
    }, { onConflict: 'submission_id' })

  if (scoreError) return Response.json({ error: 'Failed to save override score' }, { status: 500 })

  // Update individual question overrides if provided
  if (question_overrides && question_overrides.length > 0) {
    const results = await Promise.all(
      question_overrides.map((q) =>
        supabase
          .from('exam_answers')
          .update({
            is_correct: q.is_correct,
            feedback: q.feedback ?? null,
          })
          .eq('submission_id', numericSubmissionId)
          .eq('question_id', q.question_id)
      )
    )
    const failed = results.find((r) => r.error)
    if (failed?.error) {
      return Response.json({ error: 'Failed to update question overrides' }, { status: 500 })
    }
  }

  // Update submission review status
  const { error: reviewError } = await supabase
    .from('exam_submissions')
    .update({ review_status: 'teacher_reviewed' })
    .eq('submission_id', numericSubmissionId)

  if (reviewError) {
    return Response.json({ error: 'Failed to update submission review status' }, { status: 500 })
  }

  // The AI-grading quality metric. A high override rate means teachers do not
  // trust the grader, and nothing else in the product says so — the teacher
  // silently fixes the score and moves on. `was_ai_graded` separates a genuine
  // correction of the AI from a teacher grading an ungraded submission.
  const aiScore = (submission as { score: number | null }).score
  const wasAiGraded = Boolean((submission as { ai_model_used: string | null }).ai_model_used)
  const newScore = typeof score === 'number' ? score : null

  await track(
    ANALYTICS_EVENTS.AI_GRADE_OVERRIDDEN,
    {
      submission_id: numericSubmissionId,
      exam_id: (submission as { exam_id: number }).exam_id,
      was_ai_graded: wasAiGraded,
      ai_model: (submission as { ai_model_used: string | null }).ai_model_used,
      previous_score: aiScore,
      new_score: newScore,
      score_delta:
        aiScore !== null && newScore !== null ? newScore - aiScore : null,
      question_overrides_count: question_overrides?.length ?? 0,
    },
    { userId: user.id, tenantId, role: membership.role }
  )

  return Response.json({ success: true })
}
