import { nanoid } from 'nanoid'

import { createClient } from '@/lib/supabase/client'

const BUCKET = 'lesson-videos'
const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50MB, aligned with lesson-videos bucket limit

const MIME_EXTENSIONS: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogg|ogv)(\?|#|$)/i

/**
 * Checks whether a URL points to a directly playable video file
 * (such as an uploaded MP4/WebM/MOV in `lesson-videos`).
 */
export function isDirectVideoUrl(input: string | null | undefined): boolean {
  const raw = input?.trim()
  if (!raw) return false
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  return DIRECT_VIDEO_EXT_RE.test(parsed.pathname) || parsed.pathname.includes(`/${BUCKET}/`)
}

/**
 * Uploads a lesson or course trailer video from the browser straight to the
 * `lesson-videos` Supabase Storage bucket under `<tenantId>/` and returns
 * its public streaming URL.
 */
export async function uploadCourseVideo(
  file: File,
  tenantId: string
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  if (file.size > MAX_FILE_SIZE) {
    return { success: false, error: 'Video size must be under 50MB' }
  }

  let ext = MIME_EXTENSIONS[file.type]
  let contentType = file.type
  if (!ext) {
    const nameMatch = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
    if (nameMatch === 'mp4' || nameMatch === 'm4v') {
      ext = 'mp4'
      contentType = 'video/mp4'
    } else if (nameMatch === 'webm') {
      ext = 'webm'
      contentType = 'video/webm'
    } else if (nameMatch === 'mov') {
      ext = 'mov'
      contentType = 'video/quicktime'
    } else if (nameMatch === 'ogg' || nameMatch === 'ogv') {
      ext = 'ogv'
      contentType = 'video/ogg'
    }
  }

  if (!ext) {
    return {
      success: false,
      error: 'Unsupported video format. Please upload an MP4, WebM, MOV, or OGG video.',
    }
  }

  const path = `${tenantId}/${nanoid()}.${ext}`
  const bucket = createClient().storage.from(BUCKET)
  const { error } = await bucket.upload(path, file, { contentType, upsert: false })
  if (error) return { success: false, error: error.message }

  return { success: true, url: bucket.getPublicUrl(path).data.publicUrl }
}
