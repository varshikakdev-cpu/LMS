import { nanoid } from 'nanoid'

import { createClient } from '@/lib/supabase/client'

const BUCKET = 'lesson-videos'
const MAX_FILE_SIZE = 500 * 1024 * 1024 // 500MB on VPS local disk storage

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
  if (raw.startsWith('/api/storage/files/')) {
    return DIRECT_VIDEO_EXT_RE.test(raw) || raw.includes(`/${BUCKET}/`)
  }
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
 * Uploads a lesson or course trailer video to the VPS local disk storage via
 * `/api/storage/upload` under `<tenantId>/` and returns its streaming URL.
 */
export async function uploadCourseVideo(
  file: File,
  tenantId: string
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  if (file.size > MAX_FILE_SIZE) {
    return { success: false, error: 'Video size must be under 500MB' }
  }

  let ext = MIME_EXTENSIONS[file.type]
  if (!ext) {
    const nameMatch = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
    if (nameMatch === 'mp4' || nameMatch === 'm4v') ext = 'mp4'
    else if (nameMatch === 'webm') ext = 'webm'
    else if (nameMatch === 'mov') ext = 'mov'
    else if (nameMatch === 'ogg' || nameMatch === 'ogv') ext = 'ogv'
  }

  if (!ext) {
    return {
      success: false,
      error: 'Unsupported video format. Please upload an MP4, WebM, MOV, or OGG video.',
    }
  }

  const formData = new FormData()
  formData.append('file', file)
  formData.append('bucket', BUCKET)
  formData.append('tenantId', tenantId)

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    body: formData,
  })
  const payload = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
  if (!res.ok || !payload.url) {
    return { success: false, error: payload.error || 'Video upload failed' }
  }

  return { success: true, url: payload.url }
}
