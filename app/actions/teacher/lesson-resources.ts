'use server'

import { createAdminClient, type ActionResult } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import {getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { signLessonResourceDownload, LOCAL_RESOURCE_PREFIX } from '@/lib/lessons/resource-download'
import {
  deletePrivateResourceFile,
  getTenantStorageQuotaBytes,
  savePrivateResourceFileStream,
} from '@/lib/storage/local-storage'
import { nanoid } from 'nanoid'

const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50MB
const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/csv': 'csv',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

async function verifyLessonOwnership(lessonId: number) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const role = await getUserRole()

  const userId = await getCurrentUserId()
  if (!userId) throw new Error('Not authenticated')

  const { data: lesson } = await supabase
    .from('lessons')
    .select('id, course_id, courses(author_id)')
    .eq('id', lessonId)
    .eq('tenant_id', tenantId)
    .single()

  if (!lesson) throw new Error('Lesson not found')

  const course = lesson.courses as unknown as { author_id: string | null } | null
  const isOwner = course?.author_id === userId
  const isAdmin = role === 'admin'

  if (!isOwner && !isAdmin) {
    throw new Error('Access denied')
  }

  return { userId, tenantId }
}

export async function uploadLessonResource(
  lessonId: number,
  formData: FormData
): Promise<ActionResult<{ id: number; file_name: string; file_size: number; mime_type: string }>> {
  try {
    const { userId, tenantId } = await verifyLessonOwnership(lessonId)
    const file = formData.get('file') as File | null

    if (!file) {
      return { success: false, error: 'No file provided' }
    }

    if (file.size > MAX_FILE_SIZE) {
      return { success: false, error: 'File size must be under 50MB' }
    }

    const ext = MIME_TO_EXT[file.type]
    if (!ext) {
      return { success: false, error: 'File type not allowed' }
    }

    const storagePath = `${tenantId}/${lessonId}/${nanoid()}.${ext}`
    const adminClient = createAdminClient()

    const { data: tenantRow } = await adminClient
      .from('tenants')
      .select('plan, billing_mode')
      .eq('id', tenantId)
      .maybeSingle()

    const quotaBytes = tenantRow
      ? getTenantStorageQuotaBytes(tenantRow.plan, tenantRow.billing_mode)
      : null
    if (quotaBytes !== null) {
      const [{ data: assetRows }, { data: resourceRows }] = await Promise.all([
        adminClient.from('tenant_assets').select('size_bytes').eq('tenant_id', tenantId).limit(10000),
        adminClient
          .from('lesson_resources')
          .select('file_size')
          .eq('tenant_id', tenantId)
          .like('file_path', `${LOCAL_RESOURCE_PREFIX}%`)
          .limit(10000),
      ])
      const usedBytes =
        (assetRows ?? []).reduce((s, r) => s + (typeof r.size_bytes === 'number' ? r.size_bytes : 0), 0) +
        (resourceRows ?? []).reduce((s, r) => s + (typeof r.file_size === 'number' ? r.file_size : 0), 0)
      if (usedBytes + file.size > quotaBytes) {
        return {
          success: false,
          error: 'Storage quota exceeded for your current plan. Upgrade to upload more files.',
        }
      }
    }

    await savePrivateResourceFileStream(storagePath, file.stream())

    // Get current max display_order
    const { data: existing } = await adminClient
      .from('lesson_resources')
      .select('display_order')
      .eq('lesson_id', lessonId)
      .eq('tenant_id', tenantId)
      .order('display_order', { ascending: false })
      .limit(1)

    const nextOrder = (existing?.[0]?.display_order ?? -1) + 1

    const { data: resource, error: insertError } = await adminClient
      .from('lesson_resources')
      .insert({
        lesson_id: lessonId,
        tenant_id: tenantId,
        file_name: file.name,
        file_path: `${LOCAL_RESOURCE_PREFIX}${storagePath}`,
        file_size: file.size,
        mime_type: file.type,
        uploaded_by: userId,
        display_order: nextOrder,
      })
      .select('id, file_name, file_size, mime_type')
      .single()

    if (insertError) {
      await deletePrivateResourceFile(storagePath).catch(() => {})
      throw insertError
    }

    return { success: true, data: resource }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to upload resource',
    }
  }
}

export async function deleteLessonResource(
  resourceId: number
): Promise<ActionResult> {
  try {
    const tenantId = await getCurrentTenantId()
    const role = await getUserRole()
    const userId = await getCurrentUserId()
    if (!userId) throw new Error('Not authenticated')

    const adminClient = createAdminClient()

    // Fetch resource and verify ownership
    const { data: resource } = await adminClient
      .from('lesson_resources')
      .select('id, file_path, lesson_id, tenant_id, lessons(course_id, courses(author_id))')
      .eq('id', resourceId)
      .single()

    if (!resource || resource.tenant_id !== tenantId) {
      return { success: false, error: 'Resource not found' }
    }

    const course = (resource.lessons as unknown as { courses: { author_id: string | null } | null } | null)
      ?.courses
    const isOwner = course?.author_id === userId
    const isAdmin = role === 'admin'

    if (!isOwner && !isAdmin) {
      return { success: false, error: 'Access denied' }
    }

    // Remove from storage (VPS local disk for new files, Supabase fallback for legacy)
    if (resource.file_path.startsWith(LOCAL_RESOURCE_PREFIX)) {
      await deletePrivateResourceFile(resource.file_path.slice(LOCAL_RESOURCE_PREFIX.length))
    } else {
      await adminClient.storage
        .from('lesson-resources')
        .remove([resource.file_path])
    }

    // Remove from DB
    const { error } = await adminClient
      .from('lesson_resources')
      .delete()
      .eq('id', resourceId)

    if (error) throw error

    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to delete resource',
    }
  }
}

export async function reorderLessonResources(
  lessonId: number,
  orderedIds: number[]
): Promise<ActionResult> {
  try {
    await verifyLessonOwnership(lessonId)

    const adminClient = createAdminClient()

    // Update display_order for each resource
    const updates = orderedIds.map((id, index) =>
      adminClient
        .from('lesson_resources')
        .update({ display_order: index })
        .eq('id', id)
        .eq('lesson_id', lessonId)
    )

    await Promise.all(updates)

    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to reorder resources',
    }
  }
}

export async function getResourceDownloadUrl(
  resourceId: number
): Promise<ActionResult<{ url: string }>> {
  try {
    const tenantId = await getCurrentTenantId()
    // Verified identity: this signs storage URLs through the admin client.
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    const userId = user?.id
    if (!userId) throw new Error('Not authenticated')

    // Same gate as the app's GET /api/lessons/:id/resources/:id/url (#848).
    const result = await signLessonResourceDownload(createAdminClient(), {
      tenantId,
      userId,
      resourceId,
    })
    if (result.ok) return { success: true, data: { url: result.url } }
    return {
      success: false,
      error:
        result.code === 'not_found'
          ? 'Resource not found'
          : result.code === 'access_denied'
            ? 'Access denied'
            : 'Failed to get download URL',
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to get download URL',
    }
  }
}

export async function toggleSequentialCompletion(
  courseId: number,
  enabled: boolean
): Promise<ActionResult> {
  try {
    const supabase = await createClient()
    const tenantId = await getCurrentTenantId()
    const role = await getUserRole()
    const userId = await getCurrentUserId()
    if (!userId) throw new Error('Not authenticated')

    const { data: course } = await supabase
      .from('courses')
      .select('course_id, author_id')
      .eq('course_id', courseId)
      .eq('tenant_id', tenantId)
      .single()

    if (!course) return { success: false, error: 'Course not found' }

    const isOwner = course.author_id === userId
    const isAdmin = role === 'admin'

    if (!isOwner && !isAdmin) {
      return { success: false, error: 'Access denied' }
    }

    const { error } = await supabase
      .from('courses')
      .update({ require_sequential_completion: enabled })
      .eq('course_id', courseId)

    if (error) throw error

    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to update setting',
    }
  }
}
