import { NextRequest } from 'next/server'
import { generateStarterCourse } from '@/app/actions/admin/ai-course'

export const maxDuration = 120

/**
 * Streaming wrapper around `generateStarterCourse` that emits a newline keepalive
 * every 5 seconds so Cloudflare/proxy 100s idle timeouts (`524`) never interrupt
 * slower AI models.
 */
export async function POST(req: NextRequest) {
  let description = ''
  try {
    const body = (await req.json()) as { description?: unknown }
    description = typeof body.description === 'string' ? body.description : ''
  } catch {
    return Response.json({ success: false, error: 'Invalid request body' }, { status: 400 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      const keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode('\n'))
        } catch {
          clearInterval(keepalive)
        }
      }, 5000)

      try {
        const result = await generateStarterCourse(description)
        clearInterval(keepalive)
        controller.enqueue(encoder.encode(`${JSON.stringify(result)}\n`))
      } catch (err) {
        clearInterval(keepalive)
        const message = err instanceof Error ? err.message : 'Course generation failed'
        controller.enqueue(encoder.encode(`${JSON.stringify({ success: false, error: message })}\n`))
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  })
}
