import { nanoid } from 'nanoid'

import { createClient } from '@/lib/supabase/client'

const BUCKET = 'course-images'
const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB on VPS local disk
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

/**
 * Uploads a course/lesson image to the VPS local disk storage via `/api/storage/upload`
 * and returns its public `/api/storage/files/...` URL.
 */
export async function uploadCourseImage(
  file: File,
  tenantId: string
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  if (file.size > MAX_FILE_SIZE) {
    return { success: false, error: 'File size must be under 10MB' }
  }
  const ext = EXTENSIONS[file.type]
  if (!ext) {
    return { success: false, error: 'File type not allowed. Use JPEG, PNG, GIF, or WebP.' }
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
    return { success: false, error: payload.error || 'Image upload failed' }
  }

  return { success: true, url: payload.url }
}
