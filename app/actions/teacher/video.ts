'use server'

import { actionHandler, requireTeacherOrAdmin, verifyCourseOwnership } from '@/lib/actions/utils'
import {
  createDirectUploadSession,
  getStreamVideoDetails,
} from '@/lib/video/cloudflare-stream'
import { revalidatePath } from 'next/cache'

export interface VideoUploadRequestInput {
  maxDurationSeconds?: number
}

/**
 * Requests an authorized direct upload session for a lesson's video.
 * Validates teacher identity, course ownership, and tenant boundary.
 * Never exposes Cloudflare master API tokens to client.
 */
export async function requestVideoUploadSession(
  courseId: number,
  lessonId: number,
  input?: VideoUploadRequestInput
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    // Verify lesson belongs to this course and tenant
    const { data: lesson, error: lessonError } = await ctx.supabase
      .from('lessons')
      .select('id, course_id, module_id, tenant_id')
      .eq('id', lessonId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (lessonError || !lesson) {
      throw new Error('Lesson not found in this course')
    }

    // Create Cloudflare Stream direct upload session
    const session = await createDirectUploadSession({
      courseId,
      lessonId,
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      maxDurationSeconds: input?.maxDurationSeconds || 14400,
    })

    // Upsert / insert video asset row in media registry
    const { data: asset, error: insertError } = await ctx.supabase
      .from('lesson_video_assets')
      .insert({
        tenant_id: ctx.tenantId,
        course_id: courseId,
        lesson_id: lessonId,
        module_id: lesson.module_id || null,
        provider: 'cloudflare_stream',
        provider_video_id: session.providerVideoId,
        status: 'uploading',
        require_signed_urls: true,
        upload_url: session.uploadUrl,
        created_by: ctx.userId,
      })
      .select('id, provider_video_id, status, created_at')
      .single()

    if (insertError) {
      console.error('Failed to create lesson_video_assets row:', insertError)
      throw insertError
    }

    return {
      assetId: asset.id,
      uploadUrl: session.uploadUrl,
      providerVideoId: session.providerVideoId,
    }
  })
}

/**
 * Confirms that a direct upload has been delivered to Cloudflare Stream.
 * Synchronizes processing status and links asset to the lesson.
 */
export async function confirmVideoUpload(
  courseId: number,
  lessonId: number,
  providerVideoId: string
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    // Find the asset row
    const { data: asset, error: assetError } = await ctx.supabase
      .from('lesson_video_assets')
      .select('id, status')
      .eq('lesson_id', lessonId)
      .eq('provider_video_id', providerVideoId)
      .eq('tenant_id', ctx.tenantId)
      .single()

    if (assetError || !asset) {
      throw new Error('Video asset record not found')
    }

    // Query status from Cloudflare Stream
    const details = await getStreamVideoDetails(providerVideoId)

    // Update asset row
    const { error: updateError } = await ctx.supabase
      .from('lesson_video_assets')
      .update({
        status: details.status,
        duration_seconds: details.durationSeconds,
        thumbnail_url: details.thumbnailUrl,
        size_bytes: details.sizeBytes,
        error_message: details.errorMessage,
        updated_at: new Date().toISOString(),
      })
      .eq('id', asset.id)
      .eq('tenant_id', ctx.tenantId)

    if (updateError) throw updateError

    // Link asset to lesson
    const { error: lessonUpdateError } = await ctx.supabase
      .from('lessons')
      .update({
        video_asset_id: asset.id,
        video_url: `stream://${providerVideoId}`,
      })
      .eq('id', lessonId)
      .eq('tenant_id', ctx.tenantId)

    if (lessonUpdateError) throw lessonUpdateError

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/dashboard/teacher/courses/${courseId}/lessons/${lessonId}`)
    revalidatePath(`/courses/${courseId}`)

    return {
      assetId: asset.id,
      status: details.status,
      durationSeconds: details.durationSeconds,
      thumbnailUrl: details.thumbnailUrl,
    }
  })
}

/**
 * Retrieves the current video asset status for a lesson.
 */
export async function getVideoAssetStatus(courseId: number, lessonId: number) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { data: asset, error } = await ctx.supabase
      .from('lesson_video_assets')
      .select('*')
      .eq('course_id', courseId)
      .eq('lesson_id', lessonId)
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) throw error
    if (!asset) return { asset: null }

    // If uploading or processing, sync with provider
    if (asset.status === 'uploading' || asset.status === 'processing') {
      const details = await getStreamVideoDetails(asset.provider_video_id)
      if (details.status !== asset.status || details.durationSeconds !== asset.duration_seconds) {
        await ctx.supabase
          .from('lesson_video_assets')
          .update({
            status: details.status,
            duration_seconds: details.durationSeconds,
            thumbnail_url: details.thumbnailUrl,
            error_message: details.errorMessage,
          })
          .eq('id', asset.id)
          .eq('tenant_id', ctx.tenantId)

        asset.status = details.status
        asset.duration_seconds = details.durationSeconds
        asset.thumbnail_url = details.thumbnailUrl
      }
    }

    return { asset }
  })
}

/**
 * Deletes a video asset and clears its reference from the lesson.
 */
export async function deleteVideoAsset(
  courseId: number,
  lessonId: number,
  assetId: string
) {
  return actionHandler(async () => {
    const ctx = await requireTeacherOrAdmin()
    await verifyCourseOwnership(ctx, courseId)

    const { error: deleteError } = await ctx.supabase
      .from('lesson_video_assets')
      .delete()
      .eq('id', assetId)
      .eq('course_id', courseId)
      .eq('tenant_id', ctx.tenantId)

    if (deleteError) throw deleteError

    // Clear reference on lesson
    await ctx.supabase
      .from('lessons')
      .update({ video_asset_id: null, video_url: null })
      .eq('id', lessonId)
      .eq('tenant_id', ctx.tenantId)

    revalidatePath(`/dashboard/teacher/courses/${courseId}`)
    revalidatePath(`/dashboard/teacher/courses/${courseId}/lessons/${lessonId}`)

    return { success: true }
  })
}
