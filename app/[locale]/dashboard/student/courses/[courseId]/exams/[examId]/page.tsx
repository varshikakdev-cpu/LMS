import { withSlug } from '@/lib/slug'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect, notFound } from 'next/navigation'
import { ExamTaker } from './exam-taker'
import {getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { requireCourseAccess } from '@/lib/services/course-access-guard'

interface PageProps {
  params: Promise<{ courseId: string; examId: string }>
}

export default async function TakeExamPage({ params }: PageProps) {
  const { courseId, examId } = await params
  const supabase = createAdminClient()
  const tenantId = await getCurrentTenantId()

  const userId = await getCurrentUserId()
  if (!userId) {
    redirect('/auth/login')
  }

  // Verify access (entitlements model)
  await requireCourseAccess(supabase, userId, parseInt(courseId))

  // Check for active or completed attempt
  const { data: activeAttempt } = await supabase
    .from('exam_attempts')
    .select('id, expires_at, saved_answers, attempt_number')
    .eq('exam_id', parseInt(examId))
    .eq('student_id', userId)
    .eq('tenant_id', tenantId)
    .eq('status', 'in_progress')
    .maybeSingle()

  // Get exam details with questions and options in one query as requested
  const { data: exam, error: examError } = await supabase
    .from('exams')
    .select(`
      exam_id,
      course_id,
      title,
      description,
      duration,
      status,
      exam_date,
      max_attempts,
      passing_score_percentage,
      courses (
        course_id,
        title
      ),
      exam_questions!exam_questions_exam_id_fkey (
        question_id,
        exam_id,
        question_text,
        question_type,
        question_options (
          option_id,
          question_id,
          option_text
        )
      )
    `)
    .eq('exam_id', parseInt(examId))
    .eq('status', 'published')
    .eq('tenant_id', tenantId)
    .order('sequence', { foreignTable: 'exam_questions', ascending: true, nullsFirst: false })
    .order('question_id', { foreignTable: 'exam_questions', ascending: true })
    .single()

  if (examError) {
    console.error('Error fetching exam:', examError)
  }
  if (examError || !exam) {
    notFound()
  }

  // Check if attempts exhausted and not currently taking
  if (!activeAttempt) {
    const { count: completedCount } = await supabase
      .from('exam_attempts')
      .select('*', { count: 'exact', head: true })
      .eq('exam_id', parseInt(examId))
      .eq('student_id', userId)
      .in('status', ['submitted', 'timed_out'])

    const maxAllowed = exam.max_attempts ?? 1
    if (completedCount !== null && completedCount >= maxAllowed) {
      redirect(`/dashboard/student/courses/${courseId}/exams/${examId}/result`)
    }

    // Fallback check on legacy exam_submissions table
    if (maxAllowed === 1) {
      const { data: existingSubmission } = await supabase
        .from('exam_submissions')
        .select('submission_id')
        .eq('exam_id', parseInt(examId))
        .eq('student_id', userId)
        .eq('tenant_id', tenantId)
        .maybeSingle()

      if (existingSubmission) {
        redirect(`/dashboard/student/courses/${courseId}/exams/${examId}/result`)
      }
    }
  }

  const examCourse = exam.courses as unknown as { title: string } | null
  const courseSlug = withSlug(parseInt(courseId), examCourse?.title)
  const examSlug = withSlug(exam.exam_id, exam.title)
  if (courseId !== courseSlug || examId !== examSlug) {
    redirect(`/dashboard/student/courses/${courseSlug}/exams/${examSlug}`)
  }

  // Format questions for the client component
  const formattedQuestions = (exam.exam_questions || []).map((q) => ({
    id: q.question_id,
    text: q.question_text,
    type: q.question_type as 'multiple_choice' | 'true_false' | 'free_text' | 'multi_select' | 'short_answer',
    options: (q.question_options || []).map((o) => ({
      id: o.option_id,
      text: o.option_text,
    })),
  }))

  return (
    <ExamTaker
      examId={exam.exam_id}
      courseId={parseInt(courseId)}
      title={exam.title}
      description={exam.description}
      duration={exam.duration}
      questions={formattedQuestions}
      attemptId={activeAttempt?.id}
      expiresAt={activeAttempt?.expires_at}
      savedAnswers={activeAttempt?.saved_answers}
      maxAttempts={exam.max_attempts}
      passingScorePercentage={Number(exam.passing_score_percentage) || 70}
    />
  )
}
