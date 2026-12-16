import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenant, getCurrentTenantId } from '@/lib/supabase/tenant'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { fetchAllRows } from '@/lib/supabase/fetch-all-rows'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ReportsExportButton, type CourseReportRow } from '@/components/admin/reports-export-button'
import { BiExecutivePanel } from '@/components/admin/bi-executive-panel'
import { computeEducationBiMetrics } from '@/lib/bi/education-bi'
import { netOfRefunds } from '@/lib/payments/payouts-owed'
import { IconBook, IconCertificate, IconChartBar, IconUsers } from '@tabler/icons-react'

export default async function AdminReportsPage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard/student')
  }

  const [tenantId, tenant] = await Promise.all([getCurrentTenantId(), getCurrentTenant()])
  const supabase = createAdminClient()

  const [
    { data: courses },
    enrollments,
    { data: completions },
    { data: submissions },
    { data: leads },
    { data: transactions },
  ] = await Promise.all([
    supabase
      .from('courses')
      .select('course_id, title, status, lessons(id)')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(200),
    fetchAllRows('enrollments', (from, to) =>
      supabase
        .from('enrollments')
        .select('course_id, user_id', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .order('enrollment_id')
        .range(from, to),
    ),
    supabase
      .from('lesson_completions')
      .select('user_id, lesson:lessons!inner(course_id, tenant_id)')
      .eq('lesson.tenant_id', tenantId)
      .limit(5000),
    supabase
      .from('exam_submissions')
      .select('score, exam:exams!inner(course_id)')
      .eq('tenant_id', tenantId)
      .limit(5000),
    supabase
      .from('education_leads')
      .select('status')
      .eq('tenant_id', tenantId)
      .limit(2000),
    supabase
      .from('transactions')
      .select('amount, refunded_amount, status, currency')
      .eq('tenant_id', tenantId)
      .eq('status', 'successful')
      .limit(2000),
  ])

  const enrollCounts = new Map<number, number>()
  const activeLearnerIds = new Set<string>()
  for (const e of enrollments ?? []) {
    enrollCounts.set(e.course_id, (enrollCounts.get(e.course_id) ?? 0) + 1)
    if (e.user_id) activeLearnerIds.add(e.user_id)
  }

  const completionCounts = new Map<number, number>()
  const learnersWithProgressSet = new Set<string>()
  for (const c of completions ?? []) {
    if (c.user_id && activeLearnerIds.has(c.user_id)) {
      learnersWithProgressSet.add(c.user_id)
    }
    const lesson = c.lesson as unknown as { course_id?: number } | null
    if (lesson?.course_id != null) {
      completionCounts.set(lesson.course_id, (completionCounts.get(lesson.course_id) ?? 0) + 1)
    }
  }

  const examStats = new Map<number, { count: number; sum: number; scored: number }>()
  for (const s of submissions ?? []) {
    const exam = s.exam as unknown as { course_id?: number } | null
    const cid = exam?.course_id
    if (cid == null) continue
    const cur = examStats.get(cid) ?? { count: 0, sum: 0, scored: 0 }
    cur.count += 1
    if (typeof s.score === 'number') {
      cur.sum += s.score
      cur.scored += 1
    }
    examStats.set(cid, cur)
  }

  const rows: CourseReportRow[] = (courses ?? []).map((c) => {
    const es = examStats.get(c.course_id)
    return {
      courseId: c.course_id,
      title: c.title,
      status: c.status,
      enrollments: enrollCounts.get(c.course_id) ?? 0,
      lessons: Array.isArray(c.lessons) ? c.lessons.length : 0,
      completions: completionCounts.get(c.course_id) ?? 0,
      examSubmissions: es?.count ?? 0,
      avgScore: es && es.scored > 0 ? es.sum / es.scored : null,
    }
  })

  const totalEnrollments = rows.reduce((sum, r) => sum + r.enrollments, 0)
  const totalCompletions = rows.reduce((sum, r) => sum + r.completions, 0)
  const totalSubmissions = rows.reduce((sum, r) => sum + r.examSubmissions, 0)

  const totalLeads = (leads ?? []).length
  const convertedLeads = (leads ?? []).filter((l) => l.status === 'converted' || l.status === 'enrolled').length
  const netRevenueMajor = (transactions ?? []).reduce(
    (sum, t) => sum + netOfRefunds(Number(t.amount ?? 0), t.refunded_amount),
    0,
  )
  const netRevenueCents = Math.round(netRevenueMajor * 100)
  const biMetrics = computeEducationBiMetrics({
    totalLeads,
    convertedLeads,
    activeEnrollments: totalEnrollments,
    distinctActiveLearners: activeLearnerIds.size,
    learnersWithProgress: learnersWithProgressSet.size,
    paidTransactionCount: (transactions ?? []).length,
    netRevenueCents,
    currency: (transactions ?? [])[0]?.currency || 'USD',
    courses: rows,
  })

  return (
    <PageShell variant="default" data-testid="admin-reports-page">
      <PageHeader
        title="Reports"
        description="Course enrollment, lesson completion, and exam performance across your school."
        actions={<ReportsExportButton rows={rows} schoolName={tenant?.name ?? 'school'} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Courses</p>
              <p className="mt-1 text-2xl font-bold">{rows.length}</p>
            </div>
            <IconBook className="h-5 w-5 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Active Enrollments</p>
              <p className="mt-1 text-2xl font-bold">{totalEnrollments}</p>
            </div>
            <IconUsers className="h-5 w-5 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Lesson Completions</p>
              <p className="mt-1 text-2xl font-bold">{totalCompletions}</p>
            </div>
            <IconCertificate className="h-5 w-5 text-muted-foreground" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Exam Submissions</p>
              <p className="mt-1 text-2xl font-bold">{totalSubmissions}</p>
            </div>
            <IconChartBar className="h-5 w-5 text-muted-foreground" />
          </CardContent>
        </Card>
      </div>

      <BiExecutivePanel metrics={biMetrics} />

      <Card>
        <CardHeader>
          <CardTitle>Course Breakdown</CardTitle>
          <CardDescription>Click a course to inspect its enrollments and lessons.</CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No courses found yet. Create a course to start tracking progress.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-4">Course</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4 text-right">Enrollments</th>
                    <th className="py-3 pr-4 text-right">Lessons</th>
                    <th className="py-3 pr-4 text-right">Completions</th>
                    <th className="py-3 pr-4 text-right">Exams Taken</th>
                    <th className="py-3 text-right">Avg Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.courseId} className="hover:bg-muted/40">
                      <td className="py-3 pr-4 font-medium">
                        <Link href={`/dashboard/teacher/courses/${r.courseId}`} className="hover:underline">
                          {r.title}
                        </Link>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={r.status === 'published' ? 'default' : 'outline'} className="capitalize">
                          {r.status}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">{r.enrollments}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{r.lessons}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{r.completions}</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{r.examSubmissions}</td>
                      <td className="py-3 text-right tabular-nums">
                        {r.avgScore !== null ? `${r.avgScore.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </PageShell>
  )
}
