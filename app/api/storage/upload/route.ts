import { NextRequest, NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  ALLOWED_LOCAL_BUCKETS,
  getTenantStorageQuotaBytes,
  saveLocalFileStream,
} from '@/lib/storage/local-storage'

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

const VIDEO_MIME_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MB
const MAX_VIDEO_BYTES = 500 * 1024 * 1024 // 500 MB (backed by 500 GB VPS disk)

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const formData = await request.formData()
    const file = formData.get('file')
    const bucket = String(formData.get('bucket') || '')
    const tenantId = String(formData.get('tenantId') || '')

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }
    if (!ALLOWED_LOCAL_BUCKETS.has(bucket)) {
      return NextResponse.json({ error: 'Invalid storage bucket' }, { status: 400 })
    }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(tenantId)) {
      return NextResponse.json({ error: 'Invalid tenantId' }, { status: 400 })
    }

    const admin = createAdminClient()

    // Verify caller has active teacher/admin membership in this tenant (or is super admin)
    const [{ data: membership }, { data: superAdminRow }, { data: tenantRow }] = await Promise.all([
      admin
        .from('tenant_users')
        .select('role')
        .eq('user_id', user.id)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .maybeSingle(),
      admin
        .from('super_admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle(),
      admin
        .from('tenants')
        .select('id, plan, billing_mode, status')
        .eq('id', tenantId)
        .maybeSingle(),
    ])

    if (!tenantRow || tenantRow.status === 'suspended') {
      return NextResponse.json({ error: 'Tenant not found or suspended' }, { status: 403 })
    }

    const isAllowedRole =
      Boolean(superAdminRow) ||
      membership?.role === 'teacher' ||
      membership?.role === 'admin'
    if (!isAllowedRole) {
      return NextResponse.json({ error: 'Forbidden: teacher or admin access required' }, { status: 403 })
    }

    const isVideo = bucket === 'lesson-videos'
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES
    if (file.size > maxBytes) {
      return NextResponse.json(
        { error: `File size exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit` },
        { status: 413 },
      )
    }

    // Enforce per-plan tenant storage quota
    const quotaBytes = getTenantStorageQuotaBytes(tenantRow.plan, tenantRow.billing_mode)
    if (quotaBytes !== null) {
      const { data: assetRows } = await admin
        .from('tenant_assets')
        .select('size_bytes')
        .eq('tenant_id', tenantId)
        .limit(10000)
      const usedBytes = (assetRows ?? []).reduce(
        (sum, row) => sum + (typeof row.size_bytes === 'number' ? row.size_bytes : 0),
        0,
      )
      if (usedBytes + file.size > quotaBytes) {
        return NextResponse.json(
          { error: 'Storage quota exceeded for your current plan. Upgrade to upload more media.' },
          { status: 413 },
        )
      }
    }

    let ext: string | undefined
    if (isVideo) {
      ext = VIDEO_MIME_EXT[file.type]
      if (!ext) {
        const nameExt = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
        if (nameExt === 'mp4' || nameExt === 'm4v') ext = 'mp4'
        else if (nameExt === 'webm') ext = 'webm'
        else if (nameExt === 'mov') ext = 'mov'
        else if (nameExt === 'ogg' || nameExt === 'ogv') ext = 'ogv'
      }
    } else {
      ext = IMAGE_MIME_EXT[file.type]
    }

    if (!ext) {
      return NextResponse.json({ error: 'Unsupported file type' }, { status: 415 })
    }

    const relativePath = `${tenantId}/${nanoid()}.${ext}`
    const url = await saveLocalFileStream(bucket, relativePath, file.stream())

    // Record in tenant_assets when applicable so the Asset Library shows it
    if (bucket === 'course-images' || bucket === 'lesson-videos' || bucket === 'tenant-assets') {
      const source =
        bucket === 'course-images'
          ? 'course'
          : bucket === 'tenant-assets'
            ? 'library'
            : 'other'
      try {
        await admin.from('tenant_assets').insert({
          tenant_id: tenantId,
          bucket,
          path: relativePath,
          name: file.name || `${nanoid()}.${ext}`,
          mime_type: file.type || (isVideo ? 'video/mp4' : 'image/png'),
          size_bytes: file.size,
          kind: isVideo ? 'video' : 'image',
          source,
          uploaded_by: user.id,
        })
      } catch (err) {
        console.warn('[local-storage] tenant_assets insert warning:', err)
      }
    }

    return NextResponse.json({ url, path: relativePath })
  } catch (err) {
    console.error('[api/storage/upload] error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload failed' },
      { status: 500 },
    )
  }
}
