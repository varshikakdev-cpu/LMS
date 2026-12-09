import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconArrowRight, IconClipboardCheck } from '@tabler/icons-react'

export async function PendingSubmissionsCard({
  tenantId,
  courseIds,
}: {
  tenantId: string
  courseIds: number[]
}) {
  if (courseIds.length === 0) return null

  const supabase = createAdminClient()
  const { data: pending } = await supabase
    .from('exam_submissions')
    .select(`
      submission_id,
      submission_date,
      exam_id,
      student:profiles!exam_submissions_student_id_fkey(full_name),
      exam:exams!inner(exam_id, title, course_id, course:courses(title))
    `)
    .in('exam.course_id', courseIds)
    .eq('tenant_id', tenantId)
    .eq('review_status', 'pending')
    .order('submission_date', { ascending: false })
    .limit(5)

  if (!pending || pending.length === 0) return null

  return (
    <Card data-testid="teacher-pending-submissions">
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <IconClipboardCheck className="h-4 w-4 text-warning" />
            Pending Exam Reviews
            <Badge variant="secondary">{pending.length}</Badge>
          </CardTitle>
          <CardDescription>Student exam submissions waiting for your review.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="divide-y pt-0">
        {pending.map((row) => {
          const exam = row.exam as unknown as {
            exam_id: number
            title: string
            course_id: number
            course?: { title?: string } | null
          }
          const student = row.student as unknown as { full_name?: string | null } | null
          return (
            <div key={row.submission_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {student?.full_name || 'Student'} · {exam.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {exam.course?.title || 'Course'}
                </p>
              </div>
              <Link href={`/dashboard/teacher/courses/${exam.course_id}/exams/${exam.exam_id}/submissions`}>
                <Button size="sm" variant="outline">
                  Grade
                  <IconArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
