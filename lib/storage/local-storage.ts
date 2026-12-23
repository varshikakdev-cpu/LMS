import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import type { ReadableStream as WebReadableStream } from 'stream/web'

const MB = 1024 * 1024

export const PLAN_STORAGE_QUOTA_MB: Record<string, number> = {
  free: 1024,        // 1 GB
  starter: 10 * 1024, // 10 GB
  pro: 50 * 1024,     // 50 GB
  business: 150 * 1024, // 150 GB
  enterprise: 500 * 1024, // 500 GB
}

/**
 * Returns the maximum storage bytes allowed for a tenant's plan, or `null`
 * when storage is unlimited (`internal` billing mode).
 */
export function getTenantStorageQuotaBytes(
  planSlug: string | null | undefined,
  billingMode: string | null | undefined,
): number | null {
  if (billingMode === 'internal') return null
  const slug = (planSlug || 'free').toLowerCase()
  const quotaMb = PLAN_STORAGE_QUOTA_MB[slug] ?? PLAN_STORAGE_QUOTA_MB.free
  return quotaMb * MB
}

/**
 * Resolves the root directory for local VPS disk storage.
 * Uses LOCAL_STORAGE_DIR env var if set; otherwise `/home/hottn/storage` on
 * the production VPS or `<cwd>/storage` in local dev.
 */
export function getLocalStorageRoot(): string {
  if (process.env.LOCAL_STORAGE_DIR) {
    return path.resolve(process.env.LOCAL_STORAGE_DIR)
  }
  if (fs.existsSync('/home/hottn')) {
    return '/home/hottn/storage'
  }
  return path.join(process.cwd(), 'storage')
}

export const ALLOWED_LOCAL_BUCKETS = new Set([
  'course-images',
  'lesson-videos',
  'profile-media',
  'ai-attachments',
  'ai-chat-attachments',
  'tenant-assets',
])

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
}

export function getMimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] || 'application/octet-stream'
}

function resolvePathInBucket(bucket: string, relativePath: string): string | null {
  const root = getLocalStorageRoot()
  const cleanRel = relativePath.replace(/^\/+/, '')
  const resolved = path.resolve(root, bucket, cleanRel)
  const bucketRoot = path.resolve(root, bucket)
  if (!resolved.startsWith(bucketRoot + path.sep)) {
    return null
  }
  return resolved
}

/**
 * Safely resolves `<bucket>/<relativePath>` inside an allowlisted public local bucket,
 * rejecting any path traversal attempts.
 */
export function resolveLocalStoragePath(bucket: string, relativePath: string): string | null {
  if (!ALLOWED_LOCAL_BUCKETS.has(bucket)) return null
  return resolvePathInBucket(bucket, relativePath)
}

/**
 * Resolves a private lesson resource path safely inside `<root>/lesson-resources`.
 * Intentionally outside `ALLOWED_LOCAL_BUCKETS` so public `/api/storage/files/*`
 * never exposes paid lesson documents without signed entitlement tokens.
 */
export function resolvePrivateResourcePath(relativePath: string): string | null {
  return resolvePathInBucket('lesson-resources', relativePath)
}

async function writeWebStreamToFile(
  target: string,
  webStream: ReadableStream<Uint8Array>,
): Promise<void> {
  await fsp.mkdir(path.dirname(target), { recursive: true })
  const nodeStream = Readable.fromWeb(webStream as unknown as WebReadableStream)
  const writeStream = fs.createWriteStream(target)
  try {
    await pipeline(nodeStream, writeStream)
  } catch (err) {
    await fsp.unlink(target).catch(() => {})
    throw err
  }
}

export function getLocalPublicUrl(bucket: string, relativePath: string): string {
  const cleanRel = relativePath.replace(/^\/+/, '')
  return `/api/storage/files/${bucket}/${cleanRel}`
}

export async function saveLocalFile(
  bucket: string,
  relativePath: string,
  data: Buffer | Uint8Array,
): Promise<string> {
  const target = resolveLocalStoragePath(bucket, relativePath)
  if (!target) {
    throw new Error(`Invalid storage target: ${bucket}/${relativePath}`)
  }
  await fsp.mkdir(path.dirname(target), { recursive: true })
  await fsp.writeFile(target, data)
  return getLocalPublicUrl(bucket, relativePath)
}

/**
 * Streams a Web ReadableStream directly to local VPS disk without buffering
 * large video uploads into Node.js heap memory.
 */
export async function saveLocalFileStream(
  bucket: string,
  relativePath: string,
  webStream: ReadableStream<Uint8Array>,
): Promise<string> {
  const target = resolveLocalStoragePath(bucket, relativePath)
  if (!target) {
    throw new Error(`Invalid storage target: ${bucket}/${relativePath}`)
  }
  await writeWebStreamToFile(target, webStream)
  return getLocalPublicUrl(bucket, relativePath)
}

export async function savePrivateResourceFileStream(
  relativePath: string,
  webStream: ReadableStream<Uint8Array>,
): Promise<void> {
  const target = resolvePrivateResourcePath(relativePath)
  if (!target) {
    throw new Error(`Invalid private resource target: ${relativePath}`)
  }
  await writeWebStreamToFile(target, webStream)
}

export async function deletePrivateResourceFile(relativePath: string): Promise<boolean> {
  const target = resolvePrivateResourcePath(relativePath)
  if (!target) return false
  try {
    await fsp.unlink(target)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false
    throw err
  }
}

export function hasLocalFile(bucket: string, relativePath: string): boolean {
  const target = resolveLocalStoragePath(bucket, relativePath)
  if (!target) return false
  return fs.existsSync(/*turbopackIgnore: true*/ target)
}

export async function deleteLocalFile(bucket: string, relativePath: string): Promise<boolean> {
  const target = resolveLocalStoragePath(bucket, relativePath)
  if (!target) return false
  try {
    await fsp.unlink(target)
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false
    throw err
  }
}
