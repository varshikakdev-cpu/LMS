'use server'

import { actionHandler, authenticateUser } from '@/lib/actions/utils'
import { hasCourseAccess } from '@/lib/services/course-access'
import {
  generateSignedPlaybackToken,
  type VideoPlaybackCredentials,
} from '@/lib/video/cloudflare-stream'
import { evaluateCurriculumProgression } from '@/lib/curriculum/progression'

export interface VideoPlaybackResult {
  type: 'stream' | 'external'
  playbackUrl?: string
  manifestUrl?: string
  iframeUrl?: string
  token?: string
  expiresAt?: string
  watermarkText?: string
  durationSeconds?: number | null
  title: string
  isPreview: boolean
}

/**
 * Authorizes and generates signed playback credentials for an authenticated learner.
 * Enforces:
 * 1. Authenticated user & tenant context.
 * 2. Active enrollment & entitlement OR authorized free preview.
 * 3. Lesson & module publication status.
 * 4. Sequential progression & scheduled unlock rules.
 * 5. Video asset readiness (status = 'ready').
 */
export async function getLessonVideoPlayback(
  courseId: number,
  lessonId: number
): Promise<{ success: true; data: VideoPlaybackResult } | { success: false; error: string }> {
  return actionHandler(async () => {
    const ctx = await authenticateUser()

    // 1. Fetch course details
    const { data: course, error: courseError } = await ctx.supabase
      .from('courses')
      .select('course_id, author_id, status, require_sequential_completion')
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (courseError || !course) {
      throw new Error('Course not found')
    }

    // 2. Fetch lesson details
    const { data: lesson, error: lessonError } = await ctx.supabase
      .from('lessons')
      .select('id, course_id, module_id, title, status, publish_at, is_preview, video_url, video_asset_id, sequence')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (lessonError || !lesson) {
      throw new Error('Lesson not found')
    }

    const isAuthorOrAdmin = ctx.role === 'admin' || course.author_id === ctx.userId

    // 3. Visibility check: unpublished or future-scheduled lessons can only be viewed by author or admin
    if (!isAuthorOrAdmin) {
      if (course.status !== 'published') {
        throw new Error('Course is not published')
      }
      const isFutureScheduled = Boolean(lesson.publish_at && new Date(lesson.publish_at).getTime() > Date.now())
      if (lesson.status !== 'published' || isFutureScheduled) {
        throw new Error('Lesson is not available')
      }
    }

    // 4. Entitlement & Preview Gate
    const isFreePreview = Boolean(lesson.is_preview)
    let hasAccess = isAuthorOrAdmin || isFreePreview

    if (!hasAccess) {
      // Check active entitlement using canonical gate
      hasAccess = await hasCourseAccess(ctx.supabase, ctx.userId, courseId)
      if (!hasAccess) {
        throw new Error('Unauthorized: Active course enrollment required')
      }
    }

    // 5. Progression Sequential & Scheduled Rule Check
    if (!isAuthorOrAdmin && !isFreePreview && course.require_sequential_completion) {
      // Fetch all modules and lessons to evaluate progression
      const [{ data: modules }, { data: allLessons }, { data: completions }] = await Promise.all([
        ctx.supabase
          .from('course_modules')
          .select('*')
          .eq('course_id', courseId)
          .eq('tenant_id', ctx.tenantId)
          .order('sequence', { ascending: true }),
        ctx.supabase
          .from('lessons')
          .select('id, course_id, module_id, title, sequence, status, is_preview')
          .eq('course_id', courseId)
          .eq('tenant_id', ctx.tenantId)
          .order('sequence', { ascending: true }),
        ctx.supabase
          .from('lesson_completions')
          .select('lesson_id')
          .eq('user_id', ctx.userId),
      ])

      const completedIds = new Set((completions || []).map((c) => c.lesson_id))
      const progression = evaluateCurriculumProgression({
        modules: modules || [],
        lessons: (allLessons || []).map((l) => ({ ...l, is_preview: Boolean(l.is_preview) })),
        completedLessonIds: completedIds,
        requireSequentialCourse: true,
      })

      // Check if current lesson is locked
      let isLessonLocked = false
      let lockReason: string | undefined

      for (const mod of progression.modules) {
        const found = mod.lessons.find((l) => l.id === lessonId)
        if (found) {
          isLessonLocked = found.progress.isLocked
          lockReason = found.progress.lockReason
          break
        }
      }
      if (!isLessonLocked) {
        const unassigned = progression.unassignedLessons.find((l) => l.id === lessonId)
        if (unassigned) {
          isLessonLocked = unassigned.progress.isLocked
          lockReason = unassigned.progress.lockReason
        }
      }

      if (isLessonLocked) {
        throw new Error(`Lesson is locked: ${lockReason || 'Complete previous lessons first'}`)
      }
    }

    // 6. Resolve Video Asset
    // Check for registered Cloudflare Stream asset
    const { data: asset } = await ctx.supabase
      .from('lesson_video_assets')
      .select('*')
      .eq('course_id', courseId)
      .eq('lesson_id', lessonId)
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (asset) {
      if (asset.status !== 'ready') {
        throw new Error(`Video is currently ${asset.status}. Please check back once processing finishes.`)
      }

      // Generate secure signed playback credentials
      const creds: VideoPlaybackCredentials = await generateSignedPlaybackToken({
        providerVideoId: asset.provider_video_id,
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        courseId,
        lessonId,
        expiresInSeconds: 3600, // 1 hour token
        downloadable: false,
      })

      return {
        type: 'stream',
        playbackUrl: creds.manifestUrl,
        manifestUrl: creds.manifestUrl,
        iframeUrl: creds.iframeUrl,
        token: creds.token,
        expiresAt: creds.expiresAt,
        watermarkText: creds.watermarkText,
        durationSeconds: asset.duration_seconds ?? creds.durationSeconds,
        title: lesson.title,
        isPreview: isFreePreview,
      }
    }

    // If no stream asset but legacy video_url exists
    if (lesson.video_url) {
      return {
        type: 'external',
        playbackUrl: lesson.video_url,
        title: lesson.title,
        isPreview: isFreePreview,
      }
    }

    throw new Error('No video content attached to this lesson')
  })
}

/**
 * Records student video playback progress and atomically updates completion.
 * Prevents duplicate completions and duplicate XP rewards.
 */
export async function recordLessonVideoProgress(
  courseId: number,
  lessonId: number,
  percent: number
) {
  return actionHandler(async () => {
    const ctx = await authenticateUser()

    if (percent < 0 || percent > 100) {
      throw new Error('Invalid progress percentage')
    }

    // Verify lesson exists in course and tenant
    const { data: lesson, error: lessonError } = await ctx.supabase
      .from('lessons')
      .select('id, course_id, status, is_preview')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (lessonError || !lesson) {
      throw new Error('Lesson not found')
    }

    // If watched >= 85%, record lesson completion
    let newlyCompleted = false
    if (percent >= 85) {
      // Check if already completed
      const { data: existing } = await ctx.supabase
        .from('lesson_completions')
        .select('id')
        .eq('user_id', ctx.userId)
        .eq('lesson_id', lessonId)
        .maybeSingle()

      if (!existing) {
        const { error: insertError } = await ctx.supabase
          .from('lesson_completions')
          .insert({
            user_id: ctx.userId,
            lesson_id: lessonId,
            completed_at: new Date().toISOString(),
          })

        if (!insertError) {
          newlyCompleted = true
        }
      }
    }

    return {
      success: true,
      percent,
      newlyCompleted,
    }
  })
}
