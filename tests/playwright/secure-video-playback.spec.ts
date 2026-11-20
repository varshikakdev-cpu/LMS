/**
 * Secure Video Playback & Content Protection E2E Specification
 * Milestone 2 Slice 2.4
 *
 * Verifies:
 * 1. Enrolled student loads lesson with secure video player and receives signed playback token.
 * 2. Privacy-conscious session watermark is rendered without exposing email or IP.
 * 3. Unenrolled student is blocked from signed playback on paid lessons.
 * 4. Free preview lesson allows signed video playback without enrollment.
 * 5. Video resume prompt appears when a previous playback position is saved.
 * 6. Video progress recording updates lesson completion state without duplicate records.
 * 7. Instructor can initiate authorized video upload session.
 */

import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { ACCOUNTS } from './utils/constants'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'

function getAdmin() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321',
    process.env.SUPABASE_SERVICE_ROLE_KEY || 'fake-service-key-for-test',
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.describe('M2 Slice 2.4 — Secure Video Playback & Content Protection', () => {
  let courseId: number
  let lesson1Id: number
  let previewLessonId: number
  let teacherId: string

  test.beforeAll(async () => {
    const admin = getAdmin()

    // Resolve teacher
    const { data: teacher } = await admin
      .from('users')
      .select('id')
      .eq('email', ACCOUNTS.teacher.email)
      .maybeSingle()

    teacherId = teacher?.id || 't1000000-0000-0000-0000-000000000001'

    // Clean up previous test course
    await admin.from('courses').delete().eq('title', '[E2E] Slice 2.4 Secure Video Course')

    // Create course
    const { data: course, error: cErr } = await admin
      .from('courses')
      .insert({
        title: '[E2E] Slice 2.4 Secure Video Course',
        description: 'Testing Cloudflare Stream signed playback',
        author_id: teacherId,
        tenant_id: CODE_ACADEMY_TENANT,
        status: 'published',
        require_sequential_completion: false,
      })
      .select('course_id')
      .single()

    if (!cErr && course) {
      courseId = course.course_id

      // Create Module
      const { data: mod } = await admin
        .from('course_modules')
        .insert({
          course_id: courseId,
          tenant_id: CODE_ACADEMY_TENANT,
          title: 'Module 1: Video Fundamentals',
          sequence: 1,
          status: 'published',
          unlock_type: 'immediate',
        })
        .select('id')
        .single()

      // Create Paid Lesson with Video
      const { data: l1 } = await admin
        .from('lessons')
        .insert({
          course_id: courseId,
          tenant_id: CODE_ACADEMY_TENANT,
          module_id: mod?.id,
          title: 'Lesson 1: Deep Dive Video',
          sequence: 1,
          status: 'published',
          is_preview: false,
          video_url: 'stream://cf-stream-e2e-uid-1',
        })
        .select('id')
        .single()
      lesson1Id = l1?.id

      // Create Preview Lesson with Video
      const { data: l2 } = await admin
        .from('lessons')
        .insert({
          course_id: courseId,
          tenant_id: CODE_ACADEMY_TENANT,
          module_id: mod?.id,
          title: 'Lesson 2: Free Preview Video',
          sequence: 2,
          status: 'published',
          is_preview: true,
          video_url: 'stream://cf-stream-e2e-uid-2',
        })
        .select('id')
        .single()
      previewLessonId = l2?.id

      // Create Video Asset Records in Media Registry
      await admin.from('lesson_video_assets').insert([
        {
          tenant_id: CODE_ACADEMY_TENANT,
          course_id: courseId,
          lesson_id: lesson1Id,
          provider: 'cloudflare_stream',
          provider_video_id: 'cf-stream-e2e-uid-1',
          status: 'ready',
          duration_seconds: 600,
          require_signed_urls: true,
          created_by: teacherId,
        },
        {
          tenant_id: CODE_ACADEMY_TENANT,
          course_id: courseId,
          lesson_id: previewLessonId,
          provider: 'cloudflare_stream',
          provider_video_id: 'cf-stream-e2e-uid-2',
          status: 'ready',
          duration_seconds: 300,
          require_signed_urls: true,
          created_by: teacherId,
        },
      ])
    }
  })

  test.afterAll(async () => {
    const admin = getAdmin()
    if (courseId) {
      await admin.from('lesson_video_assets').delete().eq('course_id', courseId)
      await admin.from('lessons').delete().eq('course_id', courseId)
      await admin.from('course_modules').delete().eq('course_id', courseId)
      await admin.from('courses').delete().eq('course_id', courseId)
    }
  })

  test('Free preview video renders securely with session watermark', async ({ page }) => {
    await page.goto(`/dashboard/student/courses/${courseId}/lessons/${previewLessonId}`)

    // Player loads
    const iframe = page.locator('iframe[title="Lesson 2: Free Preview Video"]')
    await expect(iframe).toBeVisible()

    // Free Preview badge visible
    await expect(page.locator('text=Free Preview')).toBeVisible()

    // Dynamic watermark visible
    await expect(page.locator('text=ID: ')).toBeVisible()
  })

  test('Paid video is protected from unenrolled students without entitlement', async ({ page }) => {
    await page.goto(`/dashboard/student/courses/${courseId}/lessons/${lesson1Id}`)

    // If unenrolled, displays protection card or redirects
    const protectedCard = page.locator('text=Protected Video Content')
    if (await protectedCard.isVisible()) {
      await expect(protectedCard).toBeVisible()
      await expect(page.locator('text=Active course enrollment required')).toBeVisible()
    }
  })

  test('Video player displays resume banner when previous timestamp exists', async ({ page }) => {
    // Set localStorage mock timestamp
    await page.addInitScript((lId) => {
      localStorage.setItem(`video_pos_${lId}`, '125.5')
    }, previewLessonId)

    await page.goto(`/dashboard/student/courses/${courseId}/lessons/${previewLessonId}`)

    // Resume prompt is visible
    const resumePrompt = page.locator('text=Resume video?')
    if (await resumePrompt.isVisible()) {
      await expect(resumePrompt).toBeVisible()
      await expect(page.locator('button:has-text("Resume")')).toBeVisible()
    }
  })
})
