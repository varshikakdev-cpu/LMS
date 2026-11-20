import { ContentListExplorer } from '@/components/teacher/content-list-explorer'
import { ContentStatusBadge } from '@/components/teacher/content-status-badge'
import { BulkContentCheckbox } from '@/components/teacher/bulk-content-manager'
import { CurriculumBuilder } from '@/components/teacher/curriculum-builder/curriculum-builder'
import { createClient } from '@/lib/supabase/server'
import { fetchLiveEntitlementKeys, liveEntitlementKey } from '@/lib/services/course-access'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { PageShell, PageHeader } from '@/components/dashboard/page-shell'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  IconArrowLeft,
  IconPlus,
  IconEye,
  IconSettings,
  IconUsers,
  IconBook,
  IconFileText,
  IconTarget,
  IconCertificate,
  IconAward,
  IconExternalLink,
  IconClock,
  IconChevronRight,
  IconChartBar,
  IconMessages,
  IconBuildingStore,
} from '@tabler/icons-react'
import { ShareButton } from '@/components/teacher/share-button'
import { AiSetupGate } from '@/components/ai/ai-setup-gate'
import { AiEditSheet } from '@/components/teacher/course-architect/ai-edit-sheet'
import { CourseStudentsTable } from '@/components/teacher/course-students-table'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { createAdminClient } from '@/lib/supabase/admin'
import { CourseEditorTour } from '@/components/tours/course-editor-tour'
import { getUiState } from '@/lib/supabase/ui-state'
import { isTourCompleted, areToursEnabled, isChecklistDismissed } from '@/lib/ui-state-keys'
import { fetchAllRows } from '@/lib/supabase/fetch-all-rows'
import { fetchAllRowsIn } from '@/lib/supabase/fetch-all-rows-in'
import { getCourseProgressReport, type CourseItem } from '@/lib/analytics/student-progress'
import { getCheckpointLinkedExerciseIds } from '@/lib/checkpoints/load'
import { hasVisibleCoursePosts, isCommunityEnabled } from '@/lib/community/access'
import { CourseWelcomePrompt } from '@/components/community/course-welcome-prompt'

interface PageProps {
  params: Promise<{ courseId: string }>
  searchParams: Promise<{ tab?: string | string[] }>
}

const COURSE_TABS = ['lessons', 'exercises', 'exams', 'students', 'certificates'] as const
type CourseTab = (typeof COURSE_TABS)[number]

/** `?tab=exams` opens that tab; anything else falls back to Lessons (#729). */
function resolveTab(tab: string | string[] | undefined): CourseTab {
  const value = Array.isArray(tab) ? tab[0] : tab
  return (COURSE_TABS as readonly string[]).includes(value ?? '') ? (value as CourseTab) : 'lessons'
}

interface IssuedCertificate {
  certificate_id: string
  issued_at: string
  verification_code: string
  pdf_url: string
  profiles?: { full_name?: string | null; avatar_url?: string | null } | null
}

function getInitials(name: string | null | undefined) {
  if (!name) return ''
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

export default async function CourseManagementPage({ params, searchParams }: PageProps) {
  const { courseId } = await params
  const activeTab = resolveTab((await searchParams).tab)
  const supabase = await createClient()
  const t = await getTranslations('dashboard.teacher.manageCourse')
  const tenantId = await getCurrentTenantId()

  const userId = await getCurrentUserId()
  if (!userId) {
    redirect('/auth/login')
  }

  const { data: course, error: courseError } = await supabase
    .from('courses')
    .select('*')
    .eq('course_id', parseInt(courseId))
    .eq('tenant_id', tenantId)
    .single()

  if (courseError || !course) {
    return (
      <PageShell variant="form">
        <Card>
          <CardHeader>
            <CardTitle className="text-destructive flex items-center gap-2">
              <IconArrowLeft /> {t('notFound')}
            </CardTitle>
            <CardDescription>
              {t('notFoundDesc', { courseId })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/teacher/courses">
              <Button variant="outline">{t('backToCourses')}</Button>
            </Link>
          </CardContent>
        </Card>
      </PageShell>
    )
  }

  // Authors manage their own courses; tenant admins manage every course of
  // the tenant (#690) — the same rule the settings page and the lesson
  // server actions (`verifyCourseOwnership`) already apply.
  const role = await getUserRole()
  const isOwner = course.author_id === userId
  const isAdmin = role === 'admin'

  if (!isOwner && !isAdmin) {
    return (
      <PageShell variant="form">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {t('accessDenied')}
            </CardTitle>
            <CardDescription>
              {t('notAuthor')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/teacher/courses">
              <Button variant="outline">{t('backToCourses')}</Button>
            </Link>
          </CardContent>
        </Card>
      </PageShell>
    )
  }

  // Course community (#868): started here, awaited after the batch below.
  // The welcome offer is for the author of a published course, not for an
  // admin browsing someone else's; the feed count is only read when it could show.
  const communityEnabledP = isCommunityEnabled(tenantId)
  const welcomeEligible = course.status === 'published' && isOwner
  const feedHasPostsP = welcomeEligible
    ? hasVisibleCoursePosts({ tenantId, courseId: course.course_id })
    : Promise.resolve(null)

  // Fetch all related data in parallel
  const [lessonsRes, exercisesRes, examsRes, enrollmentsRes, certificateTemplateRes, issuedCertificatesRes, uiState, modulesRes] = await Promise.all([
    supabase
      .from('lessons')
      .select('*')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .order('sequence', { ascending: true }),
    supabase
      .from('exercises')
      .select('*')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
    supabase
      .from('exams')
      .select('*')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .order('sequence', { ascending: true }),
    // Every active enrollment (a plain read is capped at 1000 rows).
    fetchAllRows('enrollments', (from, to) =>
      supabase
        .from('enrollments')
        .select('enrollment_id, user_id, course_id, enrollment_date, status, tenant_id', { count: 'exact' })
        .eq('course_id', parseInt(courseId))
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .order('enrollment_id')
        .range(from, to)
    ),
    supabase
      .from('certificate_templates')
      .select('*')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .single(),
    supabase
      .from('certificates')
      .select('*, profiles!certificates_user_id_fkey(full_name, avatar_url)')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .order('issued_at', { ascending: false }),
    getUiState(userId),
    supabase
      .from('course_modules')
      .select('*')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .order('sequence', { ascending: true }),
  ])

  const communityOn = await communityEnabledP
  const welcomeKey = `community-welcome-${course.course_id}`
  const showWelcome =
    communityOn &&
    welcomeEligible &&
    !isChecklistDismissed(uiState, welcomeKey) &&
    (await feedHasPostsP) === false
  const tc = await getTranslations('community')

  const lessons = lessonsRes.data || []
  const exercises = exercisesRes.data || []
  const exams = examsRes.data || []
  const courseModules = modulesRes.data || []

  // Build curriculum hierarchy for the builder component
  const unassignedLessons = lessons
    .filter((l) => !l.module_id)
    .map((l) => ({
      id: l.id, course_id: l.course_id, module_id: l.module_id,
      title: l.title ?? '', sequence: l.sequence, status: l.status, is_preview: Boolean(l.is_preview),
    }))
  const modulesWithLessons = courseModules.map((m) => ({
    ...m,
    lessons: lessons
      .filter((l) => l.module_id === m.id)
      .map((l) => ({
        id: l.id, course_id: l.course_id, module_id: l.module_id,
        title: l.title ?? '', sequence: l.sequence, status: l.status, is_preview: Boolean(l.is_preview),
      })),
  }))
  // The roster lists people who can open the course: entitlements decide, not the enrollment row.
  const liveKeys = await fetchLiveEntitlementKeys(supabase, tenantId, { courseIds: [parseInt(courseId)] })
  const rawEnrollments = enrollmentsRes.filter((e) => liveKeys.has(liveEntitlementKey(e.user_id, e.course_id)))
  const certificateTemplate = certificateTemplateRes.data
  const issuedCertificates = issuedCertificatesRes.data || []

  // Fetch profiles for enrolled users (no FK between enrollments and profiles).
  // Filter nulls + dedupe: a null id makes PostgREST reject the whole .in() query.
  const enrolledUserIds = [...new Set(rawEnrollments.map((e) => e.user_id).filter(Boolean))]
  const enrollmentProfiles = await fetchAllRowsIn('profiles', enrolledUserIds, (chunk, from, to) =>
    supabase
      .from('profiles')
      .select('id, full_name, avatar_url', { count: 'exact' })
      .in('id', chunk)
      .order('id')
      .range(from, to)
  )
  const profilesMap = new Map(enrollmentProfiles.map((p) => [p.id, p]))

  // The email/password sign-up form never collects a name (only Google gives one),
  // so handle_new_user() leaves profiles.full_name NULL and every row rendered
  // "Unknown Student". Fall back to the auth email — profiles has no email column,
  // so it only comes from the admin API, one call per user (chunked to spare GoTrue).
  const namelessIds = enrolledUserIds.filter((id) => !profilesMap.get(id)?.full_name)
  const emailMap = new Map<string, string>()
  if (namelessIds.length > 0) {
    const adminClient = createAdminClient()
    for (let i = 0; i < namelessIds.length; i += 20) {
      const chunk = namelessIds.slice(i, i + 20)
      const results = await Promise.all(chunk.map((id) => adminClient.auth.admin.getUserById(id)))
      results.forEach((r, j) => {
        if (r.data?.user?.email) emailMap.set(chunk[j], r.data.user.email)
      })
    }
  }

  const enrollments = rawEnrollments.map((e) => ({
    ...e,
    profiles: profilesMap.get(e.user_id) || null,
    email: emailMap.get(e.user_id) || null,
  }))

  // Per-student progress (#647). Only what the student can actually complete
  // counts: published lessons/exams, and exercises that are not embedded as a
  // lesson checkpoint (those are done inside the lesson flow). This keeps the
  // teacher's percentage identical to the one on the student's course page.
  const publishedLessons: CourseItem[] = lessons
    .filter((l) => l.status === 'published')
    .map((l) => ({ id: l.id, title: l.title ?? '', sequence: l.sequence }))
  const publishedExams: CourseItem[] = exams
    .filter((e) => e.status === 'published')
    .map((e) => ({ id: e.exam_id, title: e.title, sequence: e.sequence }))
  const publishedExercises = exercises.filter((e) => e.status === 'published')
  const checkpointExerciseIds = await getCheckpointLinkedExerciseIds(supabase, {
    tenantId,
    exerciseIds: publishedExercises.map((e) => e.id),
  })
  const standaloneExercises: CourseItem[] = publishedExercises
    .filter((e) => !checkpointExerciseIds.has(e.id))
    .map((e) => ({ id: e.id, title: e.title, sequence: null }))
  const progressReport = await getCourseProgressReport(supabase, {
    courseId: parseInt(courseId),
    tenantId,
    userIds: enrolledUserIds,
    lessons: publishedLessons,
    exercises: standaloneExercises,
    exams: publishedExams,
  })

  return (
    <div className="flex-1">
      {/* Guided Tour */}
      <CourseEditorTour
        userId={userId}
        completed={isTourCompleted(uiState, 'course-editor')}
        toursEnabled={areToursEnabled(uiState)}
      />

      {/* Header: sticky band, inner container matches the shell padding */}
      <div data-tour="course-header" className="sticky top-0 z-10 border-b bg-card">
        <div className="mx-auto w-full container px-6 py-4 lg:px-8">
          <PageHeader
            back={{ href: '/dashboard/teacher/courses', label: t('backToCourses') }}
            title={<span className="line-clamp-3" title={course.title}>{course.title}</span>}
            badges={
              <Badge variant={course.status === 'published' ? 'default' : 'secondary'} className={course.status === 'published' ? 'bg-success/10 text-success border-success/30' : ''}>
                {t(`status.${course.status}`)}
              </Badge>
            }
            description={t('enrolledCount', { count: enrollments.length })}
            actions={
              <>
                <AiSetupGate><AiEditSheet scope={{ type: 'course', courseId: course.course_id }} /></AiSetupGate>
                {course.status === 'published' && (
                  <ShareButton path={`/courses/${course.course_id}`} title={course.title} />
                )}
                <Link href={`/dashboard/teacher/courses/${courseId}/preview`} data-tour="course-preview">
                  <Button variant="outline" size="sm" className="gap-2">
                    <IconEye className="h-3.5 w-3.5" />
                    {t('tabs.preview')}
                  </Button>
                </Link>
                <Link href={`/dashboard/teacher/courses/${courseId}/analytics`}>
                  <Button variant="outline" size="sm" className="gap-2">
                    <IconChartBar className="h-3.5 w-3.5" />
                    {t('analytics')}
                  </Button>
                </Link>
                {communityOn && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2"
                    nativeButton={false}
                    render={
                      <Link
                        href={`/dashboard/teacher/courses/${courseId}/community`}
                        data-testid="teacher-course-community-link"
                      />
                    }
                  >
                    <IconMessages className="h-3.5 w-3.5" />
                    {tc('title')}
                  </Button>
                )}
                <Link href={`/dashboard/teacher/courses/${courseId}/marketplace`}>
                  <Button variant="outline" size="sm" className="gap-2">
                    <IconBuildingStore className="h-3.5 w-3.5" />
                    Marketplace
                  </Button>
                </Link>
                <Link href={`/dashboard/teacher/courses/${courseId}/settings`} data-tour="course-settings">
                  <Button variant="outline" size="sm" className="gap-2">
                    <IconSettings className="h-3.5 w-3.5" />
                    {t('settings')}
                  </Button>
                </Link>
              </>
            }
          />
        </div>
      </div>

      <PageShell variant="wide">
        {showWelcome && (
          <CourseWelcomePrompt
            courseId={course.course_id}
            dismissKey={welcomeKey}
            defaultTitle={tc('courseEntry.welcome.defaultTitle')}
            defaultContent={tc('courseEntry.welcome.defaultContent', { course: course.title })}
          />
        )}
        <Tabs defaultValue={activeTab} className="space-y-6">
          <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
            <TabsList data-tour="course-tabs" className="bg-muted/50 p-1 inline-flex w-auto min-w-full sm:w-full">
              <TabsTrigger value="lessons" className="flex items-center gap-2 whitespace-nowrap">
                <IconBook size={16} /> {t('tabs.lessons')}
                {lessons.length > 0 && <span className="ml-0.5 text-xs text-muted-foreground">{lessons.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="exercises" className="flex items-center gap-2 whitespace-nowrap">
                <IconTarget size={16} /> {t('tabs.exercises')}
                {exercises.length > 0 && <span className="ml-0.5 text-xs text-muted-foreground">{exercises.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="exams" className="flex items-center gap-2 whitespace-nowrap">
                <IconFileText size={16} /> {t('tabs.exams')}
                {exams.length > 0 && <span className="ml-0.5 text-xs text-muted-foreground">{exams.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="students" className="flex items-center gap-2 whitespace-nowrap">
                <IconUsers size={16} /> {t('tabs.students')}
                {enrollments.length > 0 && <span className="ml-0.5 text-xs text-muted-foreground">{enrollments.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="certificates" className="flex items-center gap-2 whitespace-nowrap">
                <IconCertificate size={16} /> {t('tabs.certificates')}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Lessons Tab — Curriculum Builder */}
          <TabsContent value="lessons" className="space-y-4" data-tour="course-lessons">
            <CurriculumBuilder
              courseId={parseInt(courseId)}
              initialModules={modulesWithLessons}
              initialUnassignedLessons={unassignedLessons}
            />
          </TabsContent>

          {/* Exercises Tab */}
          <TabsContent value="exercises" className="space-y-4" data-tour="course-exercises">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{t('practice.title')}</h2>
              <Link href={`/dashboard/teacher/courses/${courseId}/exercises/new`}>
                <Button size="sm" className="gap-2">
                  <IconPlus className="h-3.5 w-3.5" />
                  {t('practice.addExercise')}
                </Button>
              </Link>
            </div>

            <ContentListExplorer kind="exercises" courseId={parseInt(courseId)} tenantId={tenantId}
                items={exercises.map((exercise) => ({ id: exercise.id, title: exercise.title ?? '', status: exercise.status, createdAt: exercise.created_at, content: (
                  <div className="flex items-center gap-3">
                    <BulkContentCheckbox id={exercise.id} title={exercise.title ?? ''} />
                    <Link href={`/dashboard/teacher/courses/${courseId}/exercises/${exercise.id}`} className="min-w-0 flex-1">
                    <Card className="group transition-all duration-200 hover:shadow-md cursor-pointer">
                      <CardContent className="flex items-center justify-between p-4">
                        <div className="flex items-center gap-4">
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-tint text-brand-text shrink-0">
                            <IconTarget size={18} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-medium group-hover:text-brand-text transition-colors truncate">{exercise.title}</h3>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="text-xs text-muted-foreground capitalize">
                                {(exercise.exercise_type || '').replace('_', ' ')}
                              </span>
                              <span className="text-muted-foreground/30" aria-hidden="true">·</span>
                              <span className="text-xs text-muted-foreground capitalize">
                                {t(`difficulty.${exercise.difficulty_level}`)}
                              </span>
                              {exercise.status && (
                                <>
                                  <span className="text-muted-foreground/30" aria-hidden="true">·</span>
                                  <ContentStatusBadge status={exercise.status} label={t(`status.${exercise.status}`)} />
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <IconChevronRight className="h-4 w-4 text-muted-foreground/50 group-hover:text-brand-text transition-colors shrink-0" />
                      </CardContent>
                    </Card>
                  </Link>
                  </div>
                ) }))}
                emptyState={(
                  <Card className="border-dashed border-2">
                  <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-4">
                      <IconTarget size={28} className="text-muted-foreground/40" />
                    </div>
                    <h3 className="text-xl font-bold mb-1.5">{t('practice.noExercises')}</h3>
                    <p className="text-sm text-muted-foreground max-w-sm mb-6">
                      {t('practice.description')}
                    </p>
                    <Link href={`/dashboard/teacher/courses/${courseId}/exercises/new`}>
                      <Button className="gap-2">
                        <IconPlus className="h-4 w-4" />
                        {t('practice.createFirst')}
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
                )}
              />
          </TabsContent>

          {/* Exams Tab */}
          <TabsContent value="exams" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{t('assessments.title')}</h2>
              <Link href={`/dashboard/teacher/courses/${courseId}/exams/new`}>
                <Button size="sm" className="gap-2">
                  <IconPlus className="h-3.5 w-3.5" />
                  {t('assessments.addExam')}
                </Button>
              </Link>
            </div>

            <ContentListExplorer kind="exams" courseId={parseInt(courseId)} tenantId={tenantId}
                items={exams.map((exam) => ({ id: exam.exam_id, title: exam.title ?? '', status: exam.status, createdAt: exam.created_at, sequence: exam.sequence, content: (
                  <div className="flex items-center gap-3">
                    <BulkContentCheckbox id={exam.exam_id} title={exam.title ?? ''} />
                    <Link href={`/dashboard/teacher/courses/${courseId}/exams/${exam.exam_id}`} className="min-w-0 flex-1">
                    <Card className="group transition-all duration-200 hover:shadow-md cursor-pointer">
                      <CardContent className="flex items-center justify-between p-4">
                        <div className="flex items-center gap-4">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand-text">
                            <IconFileText size={18} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-medium group-hover:text-brand-text transition-colors truncate">{exam.title}</h3>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs text-muted-foreground flex items-center gap-1">
                                <IconClock className="h-3 w-3" />
                                {exam.duration} {t('min')}
                              </span>
                              {exam.status && (
                                <>
                                  <span className="text-muted-foreground/30" aria-hidden="true">·</span>
                                  <ContentStatusBadge status={exam.status} label={t(`status.${exam.status}`)} />
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <IconChevronRight className="h-4 w-4 text-muted-foreground/50 group-hover:text-brand-text transition-colors shrink-0" />
                      </CardContent>
                    </Card>
                  </Link>
                  </div>
                ) }))}
                emptyState={(
                  <Card className="border-dashed border-2">
                  <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-4">
                      <IconFileText size={28} className="text-muted-foreground/40" />
                    </div>
                    <h3 className="text-xl font-bold mb-1.5">{t('assessments.noExams')}</h3>
                    <p className="text-sm text-muted-foreground max-w-sm mb-6">
                      {t('assessments.description')}
                    </p>
                    <Link href={`/dashboard/teacher/courses/${courseId}/exams/new`}>
                      <Button className="gap-2">
                        <IconPlus className="h-4 w-4" />
                        {t('assessments.createFirst')}
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
                )}
              />
          </TabsContent>

          {/* Students Tab */}
          <TabsContent value="students" className="space-y-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold">{t('studentList.title')}</h2>
              <p className="text-sm text-muted-foreground">{t('studentList.description')}</p>
            </div>

            <CourseStudentsTable
              enrollments={enrollments}
              issuedCertificates={issuedCertificates}
              courseId={parseInt(courseId)}
              report={progressReport}
              lessons={publishedLessons}
              exercises={standaloneExercises}
              exams={publishedExams}
            />
          </TabsContent>

          {/* Certificates Tab
             NOTE: IssueCertificateButton is intentionally available in BOTH the Students tab
             and this Certificates tab. Students tab is for quick per-student actions;
             this tab provides the full certificate management view with template preview
             and issued certificates history. If this redundancy becomes confusing,
             consider removing it from the Students tab and keeping it only here. */}
          <TabsContent value="certificates" className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{t('certificates.title')}</h2>
              <Link href={`/dashboard/teacher/courses/${courseId}/certificates/settings`}>
                <Button variant="outline" size="sm" className="gap-2">
                  <IconSettings className="h-3.5 w-3.5" />
                  {certificateTemplate ? t('certificates.templates.edit') : t('certificates.templates.create')}
                </Button>
              </Link>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <div className="lg:col-span-1 space-y-6">
                {certificateTemplate ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">{t('certificates.templates.title')}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div>
                        <Label className="text-xs text-muted-foreground uppercase">{t('certificates.templates.nameLabel')}</Label>
                        <p className="font-medium">{certificateTemplate.template_name}</p>
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground uppercase">{t('certificates.templates.issuerNameLabel')}</Label>
                        <p className="text-sm">{certificateTemplate.issuer_name}</p>
                      </div>
                      <div className="pt-2">
                        <div className="flex items-center gap-2">
                          {/* The colour the school chose for its certificate, shown as
                              itself — a swatch of a theme token would preview the
                              wrong design. */}
                          <div
                            className="h-4 w-4 rounded-full border"
                            style={{ backgroundColor: certificateTemplate.design_settings?.primary_color }}
                          />
                          <span className="text-xs text-muted-foreground">{t('certificates.templates.primaryColor')}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="border-dashed border-2">
                    <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-4">
                        <IconAward size={28} className="text-muted-foreground/40" />
                      </div>
                      <h3 className="font-semibold mb-1">{t('certificates.templates.noTemplate')}</h3>
                      <Link href={`/dashboard/teacher/courses/${courseId}/certificates/settings`} className="mt-4">
                        <Button variant="outline" size="sm">
                          {t('certificates.templates.create')}
                        </Button>
                      </Link>
                    </CardContent>
                  </Card>
                )}
              </div>

              <div className="lg:col-span-2">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-lg">{t('certificates.issued.title')}</CardTitle>
                    {issuedCertificates.length > 0 && (
                      <Badge variant="secondary">
                        {t('certificates.issued.count', { count: issuedCertificates.length })}
                      </Badge>
                    )}
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="px-4">{t('certificates.issued.table.student')}</TableHead>
                          <TableHead className="px-4">{t('certificates.issued.table.date')}</TableHead>
                          <TableHead className="px-4">{t('certificates.issued.table.code')}</TableHead>
                          <TableHead className="px-4 text-right">{t('certificates.issued.table.actions')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {issuedCertificates.length > 0 ? (
                          (issuedCertificates as IssuedCertificate[]).map((cert) => (
                            <TableRow key={cert.certificate_id}>
                              <TableCell className="px-4">
                                <div className="flex items-center gap-2">
                                  <Avatar size="sm">
                                    {cert.profiles?.avatar_url && (
                                      <AvatarImage src={cert.profiles.avatar_url} alt={cert.profiles?.full_name || ''} />
                                    )}
                                    <AvatarFallback>{getInitials(cert.profiles?.full_name)}</AvatarFallback>
                                  </Avatar>
                                  <span className="font-medium truncate">{cert.profiles?.full_name || '—'}</span>
                                </div>
                              </TableCell>
                              <TableCell className="px-4 whitespace-nowrap text-muted-foreground">
                                {new Date(cert.issued_at).toLocaleDateString()}
                              </TableCell>
                              <TableCell className="px-4 font-mono text-xs uppercase">
                                {cert.verification_code}
                              </TableCell>
                              <TableCell className="px-4 text-right">
                                <a href={cert.pdf_url} target="_blank" rel="noopener noreferrer">
                                  <Button variant="ghost" size="sm" aria-label={t('certificates.issued.view')}>
                                    <IconExternalLink className="h-4 w-4" />
                                  </Button>
                                </a>
                              </TableCell>
                            </TableRow>
                          ))
                        ) : (
                          <TableRow>
                            <TableCell colSpan={4} className="px-4 py-12 text-center text-muted-foreground">
                              {t('certificates.issued.noIssued')}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </PageShell>
    </div>
  )
}
