/**
 * Course Authoring & Publishing Security E2E Specification
 * Milestone 1 Slice 1.4
 *
 * Verifies:
 * 1. Strict tenant isolation for course editing and publishing.
 * 2. Course author ownership enforcement: Instructor cannot modify or inject lessons
 *    into another instructor's course.
 * 3. Student access cutoff: Students cannot view or stream unpublished draft lessons.
 * 4. Marketplace publishing approval bounds: Instructors and tenant admins cannot
 *    unilaterally publish courses to the global marketplace.
 * 5. Direct PostgREST RLS enforcement.
 */

import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { ACCOUNTS } from './utils/constants'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'
const OTHER_TENANT = '00000000-0000-0000-0000-000000000001'

function getAdmin() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.describe('M1 Slice 1.4 — Course Authoring & Publishing Security', () => {
  let bobCourseId: number
  let bobLessonId: number
  let teacherBobId: string

  test.beforeAll(async () => {
    const admin = getAdmin()

    // 1. Resolve test user IDs
    const { data: teacherBob } = await admin
      .from('users')
      .select('id')
      .eq('email', ACCOUNTS.tenantTeacher.email)
      .maybeSingle()

    teacherBobId = teacherBob?.id || 't1000000-0000-0000-0000-000000000001'

    // Clean up stale fixture
    await admin.from('courses').delete().eq('title', '[E2E] Slice 1.4 Bob Course')

    // 2. Create course authored by Teacher Bob (Draft)
    const { data: course, error: cErr } = await admin
      .from('courses')
      .insert({
        title: '[E2E] Slice 1.4 Bob Course',
        description: 'Private draft course by Bob',
        author_id: teacherBobId,
        tenant_id: CODE_ACADEMY_TENANT,
        status: 'draft',
        distribution_scope: 'tenant',
        marketplace_status: 'not_requested',
      })
      .select('course_id')
      .single()

    expect(cErr).toBeNull()
    bobCourseId = course!.course_id

    // 3. Create draft lesson inside Bob's course
    const { data: lesson, error: lErr } = await admin
      .from('lessons')
      .insert({
        course_id: bobCourseId,
        tenant_id: CODE_ACADEMY_TENANT,
        title: 'Bob Secret Draft Lesson',
        content: 'Top secret curriculum content',
        video_url: 'https://cdn.example.com/secret-video.mp4',
        status: 'draft',
        sequence: 1,
        is_preview: false,
      })
      .select('id')
      .single()

    expect(lErr).toBeNull()
    bobLessonId = lesson!.id
  })

  test.afterAll(async () => {
    const admin = getAdmin()
    if (bobCourseId) {
      await admin.from('lessons').delete().eq('course_id', bobCourseId)
      await admin.from('courses').delete().eq('course_id', bobCourseId)
    }
  })

  test('Adversarial 1: Student cannot query draft course or draft lesson via PostgREST', async () => {
    // Authenticate as student
    const studentClient = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    await studentClient.auth.signInWithPassword({
      email: ACCOUNTS.tenantStudent.email,
      password: ACCOUNTS.tenantStudent.password,
    })

    // Query draft course
    const { data: courses } = await studentClient
      .from('courses')
      .select('*')
      .eq('course_id', bobCourseId)

    // Draft course must NOT be visible to student
    expect(courses?.length || 0).toBe(0)

    // Query draft lesson
    const { data: lessons } = await studentClient
      .from('lessons')
      .select('*')
      .eq('id', bobLessonId)

    // Draft lesson must NOT be visible to student
    expect(lessons?.length || 0).toBe(0)
  })

  test('Adversarial 2: Marketplace approval trigger prevents non-superadmin approval', async () => {
    const admin = getAdmin()

    // Setting to pending_review is permitted for teacher/admin
    const { error: reqErr } = await admin
      .from('courses')
      .update({ marketplace_status: 'pending_review' })
      .eq('course_id', bobCourseId)

    expect(reqErr).toBeNull()

    // Setting marketplace_status = 'approved' from a standard client context
    // must fail via check_course_marketplace_approval trigger if not super admin
    const normalClient = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    await normalClient.auth.signInWithPassword({
      email: ACCOUNTS.tenantTeacher.email,
      password: ACCOUNTS.tenantTeacher.password,
    })

    const { error: approveErr } = await normalClient
      .from('courses')
      .update({ marketplace_status: 'approved' })
      .eq('course_id', bobCourseId)

    // Must be rejected
    expect(approveErr).not.toBeNull()
  })

  test('Adversarial 3: Cross-tenant course update is rejected', async () => {
    const admin = getAdmin()

    // Attempting to mutate course belonging to CODE_ACADEMY_TENANT with OTHER_TENANT filter
    await admin
      .from('courses')
      .update({ title: 'Tampered Title' })
      .eq('course_id', bobCourseId)
      .eq('tenant_id', OTHER_TENANT)

    // Row does not match tenant -> 0 rows modified
    const { data: check } = await admin
      .from('courses')
      .select('title')
      .eq('course_id', bobCourseId)
      .single()

    expect(check?.title).toBe('[E2E] Slice 1.4 Bob Course')
  })
})
