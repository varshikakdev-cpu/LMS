import { NextRequest } from 'next/server'
import fs from 'fs'
import fsp from 'fs/promises'
import { Readable } from 'stream'
import { getMimeTypeForPath, resolveLocalStoragePath } from '@/lib/storage/local-storage'

export const runtime = 'nodejs'

export async function HEAD(
  _request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await context.params
  if (!segments || segments.length < 2) {
    return new Response(null, { status: 404 })
  }
  const [bucket, ...rest] = segments
  const filePath = resolveLocalStoragePath(bucket, rest.join('/'))
  if (!filePath) return new Response(null, { status: 404 })

  try {
    const stat = await fsp.stat(filePath)
    if (!stat.isFile()) return new Response(null, { status: 404 })
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': getMimeTypeForPath(filePath),
        'Content-Length': String(stat.size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await context.params
  if (!segments || segments.length < 2) {
    return new Response('Not found', { status: 404 })
  }

  const [bucket, ...rest] = segments
  const relativePath = rest.join('/')
  const filePath = resolveLocalStoragePath(bucket, relativePath)
  if (!filePath) {
    return new Response('Not found', { status: 404 })
  }

  let stat: fs.Stats
  try {
    stat = await fsp.stat(filePath)
    if (!stat.isFile()) {
      return new Response('Not found', { status: 404 })
    }
  } catch {
    return new Response('Not found', { status: 404 })
  }

  const fileSize = stat.size
  const contentType = getMimeTypeForPath(filePath)
  const rangeHeader = request.headers.get('range')

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    if (!match) {
      return new Response('Requested Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${fileSize}` },
      })
    }

    const start = match[1] ? parseInt(match[1], 10) : 0
    const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1

    if (isNaN(start) || isNaN(end) || start > end || start >= fileSize) {
      return new Response('Requested Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${fileSize}` },
      })
    }

    const chunkSize = end - start + 1
    const nodeStream = fs.createReadStream(filePath, { start, end })
    const webStream = Readable.toWeb(nodeStream) as ReadableStream

    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': contentType,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  }

  const nodeStream = fs.createReadStream(filePath)
  const webStream = Readable.toWeb(nodeStream) as ReadableStream

  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(fileSize),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
