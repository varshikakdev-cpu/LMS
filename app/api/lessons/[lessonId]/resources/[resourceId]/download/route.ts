import { NextRequest } from 'next/server'
import fs from 'fs'
import fsp from 'fs/promises'
import { Readable } from 'stream'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyLocalResourceToken } from '@/lib/lessons/resource-token'
import { LOCAL_RESOURCE_PREFIX } from '@/lib/lessons/resource-download'
import { resolvePrivateResourcePath } from '@/lib/storage/local-storage'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function positiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

function contentDispositionHeader(fileName: string, inline = false): string {
  const safeAscii = fileName.replace(/["\\\r\n]/g, '_').replace(/[^\x20-\x7E]/g, '_') || 'download'
  const mode = inline ? 'inline' : 'attachment'
  return `${mode}; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ lessonId: string; resourceId: string }> },
) {
  const raw = await context.params
  const lessonId = positiveInt(raw.lessonId)
  const resourceId = positiveInt(raw.resourceId)
  if (!lessonId || !resourceId) {
    return new Response('Invalid resource', { status: 400, headers: NO_STORE })
  }

  const reqUrl = new URL(request.url)
  const token = reqUrl.searchParams.get('token')?.trim()
  const wantsInline = reqUrl.searchParams.get('disposition') === 'inline'
  if (!token) {
    return new Response('Unauthorized', { status: 401, headers: NO_STORE })
  }

  const verified = verifyLocalResourceToken(token)
  if (!verified || verified.lessonId !== lessonId || verified.resourceId !== resourceId) {
    return new Response('Forbidden', { status: 403, headers: NO_STORE })
  }

  const admin = createAdminClient()
  const { data: resource, error } = await admin
    .from('lesson_resources')
    .select('id, tenant_id, lesson_id, file_path, file_name, mime_type')
    .eq('id', resourceId)
    .eq('lesson_id', lessonId)
    .eq('tenant_id', verified.tenantId)
    .maybeSingle()

  if (error || !resource || !resource.file_path.startsWith(LOCAL_RESOURCE_PREFIX)) {
    return new Response('Not found', { status: 404, headers: NO_STORE })
  }

  const relativePath = resource.file_path.slice(LOCAL_RESOURCE_PREFIX.length)
  const targetPath = resolvePrivateResourcePath(relativePath)
  if (!targetPath) {
    return new Response('Not found', { status: 404, headers: NO_STORE })
  }

  let stat: fs.Stats
  try {
    stat = await fsp.stat(targetPath)
    if (!stat.isFile()) return new Response('Not found', { status: 404, headers: NO_STORE })
  } catch {
    return new Response('Not found', { status: 404, headers: NO_STORE })
  }

  const nodeStream = fs.createReadStream(targetPath)
  const webStream = Readable.toWeb(nodeStream) as ReadableStream

  const mime = resource.mime_type || 'application/octet-stream'
  const allowInline = wantsInline && (mime === 'application/pdf' || mime.startsWith('image/'))

  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Content-Length': String(stat.size),
      'Content-Disposition': contentDispositionHeader(resource.file_name || 'resource', allowInline),
      'X-Content-Type-Options': 'nosniff',
      ...NO_STORE,
    },
  })
}
