import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { withSlug } from '@/lib/slug'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { NotesHubClient, type StudentNoteItem } from '@/components/student/notes-hub-client'

export default async function StudentNotesPage() {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) {
    redirect('/auth/login')
  }

  const supabase = await createClient()
  const { data } = await supabase
    .from('lesson_notes')
    .select(`
      id,
      content,
      updated_at,
      course_id,
      lesson_id,
      course:courses(course_id, title),
      lesson:lessons(id, title, sequence)
    `)
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .neq('content', '')
    .order('updated_at', { ascending: false })

  const notes: StudentNoteItem[] = (data ?? [])
    .map((row) => {
      const course = row.course as unknown as { course_id: number; title: string } | null
      const lesson = row.lesson as unknown as { id: number; title: string; sequence: number } | null
      if (!course || !lesson) return null
      return {
        id: row.id,
        courseId: course.course_id,
        courseTitle: course.title,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        lessonSequence: lesson.sequence ?? 1,
        content: row.content,
        updatedAt: row.updated_at,
        href: `/dashboard/student/courses/${withSlug(course.course_id, course.title)}/lessons/${withSlug(lesson.id, lesson.title)}`,
      }
    })
    .filter((n): n is StudentNoteItem => n !== null)

  return (
    <PageShell variant="default" data-testid="student-notes-hub">
      <PageHeader
        title="My Study Notes"
        description="Search and review all notes you have saved across your courses."
      />
      <NotesHubClient notes={notes} />
    </PageShell>
  )
}
