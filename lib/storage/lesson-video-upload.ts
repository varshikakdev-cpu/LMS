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

export interface VideoUploadOptions {
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void
  signal?: AbortSignal
}

/**
 * Uploads a lesson or course trailer video to the VPS local disk storage via
 * `/api/storage/upload` under `<tenantId>/` and returns its streaming URL.
 * Uses XHR so large uploads report live byte/percentage progress.
 */
export async function uploadCourseVideo(
  file: File,
  tenantId: string,
  options?: VideoUploadOptions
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

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    const onAbort = () => xhr.abort()

    if (options?.signal) {
      if (options.signal.aborted) {
        resolve({ success: false, error: 'Upload cancelled' })
        return
      }
      options.signal.addEventListener('abort', onAbort, { once: true })
    }

    const cleanup = () => {
      options?.signal?.removeEventListener('abort', onAbort)
    }

    xhr.upload.onprogress = (event) => {
      if (!options?.onProgress) return
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size
      const pct = total > 0 ? Math.min(100, Math.round((event.loaded / total) * 100)) : 0
      options.onProgress(pct, event.loaded, total)
    }

    xhr.onload = () => {
      cleanup()
      let payload: { url?: string; error?: string } = {}
      try {
        payload = JSON.parse(xhr.responseText || '{}') as { url?: string; error?: string }
      } catch {
        payload = {}
      }
      if (xhr.status === 413) {
        resolve({
          success: false,
          error: 'Video exceeds the reverse-proxy upload size limit (HTTP 413). Ask your admin to apply the 512 MB Nginx config.',
        })
        return
      }
      if (xhr.status < 200 || xhr.status >= 300 || !payload.url) {
        resolve({ success: false, error: payload.error || 'Video upload failed' })
        return
      }
      resolve({ success: true, url: payload.url })
    }

    xhr.onerror = () => {
      cleanup()
      resolve({ success: false, error: 'Network error while uploading video. Please try again.' })
    }

    xhr.onabort = () => {
      cleanup()
      resolve({ success: false, error: 'Upload cancelled' })
    }

    xhr.open('POST', '/api/storage/upload')
    xhr.send(formData)
  })
}
