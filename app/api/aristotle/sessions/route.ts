import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })

  const courseId = req.nextUrl.searchParams.get('courseId')
  const sessionId = req.nextUrl.searchParams.get('sessionId')
  if (!courseId) return new Response('Course ID is required', { status: 400 })

  const numericCourseId = parseInt(courseId, 10)
  if (!Number.isInteger(numericCourseId) || numericCourseId <= 0) {
    return new Response('Invalid Course ID', { status: 400 })
  }

  if (sessionId) {
    const { data: session } = await supabase
      .from('aristotle_sessions')
      .select('session_id, summary, started_at, ended_at')
      .eq('session_id', sessionId)
      .eq('course_id', numericCourseId)
      .eq('user_id', user.id)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    const { data: messages } = await supabase
      .from('aristotle_messages')
      .select('message_id, role, content, context_page, created_at')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true })
      .limit(100)

    return NextResponse.json({ session, messages: messages ?? [] })
  }

  const { data: sessions, error } = await supabase
    .from('aristotle_sessions')
    .select('session_id, summary, topics_discussed, started_at, ended_at')
    .eq('course_id', numericCourseId)
    .eq('user_id', user.id)
    .eq('tenant_id', tenantId)
    .order('started_at', { ascending: false })
    .limit(20)

  if (error) return new Response('Failed to fetch sessions', { status: 500 })

  return NextResponse.json({ sessions: sessions || [] })
}

const patchSchema = z.object({
  sessionId: z.string().uuid(),
  courseId: z.coerce.number().int().positive(),
  summary: z.string().trim().min(1).max(120),
})

export async function PATCH(req: NextRequest) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  const { error } = await supabase
    .from('aristotle_sessions')
    .update({ summary: parsed.data.summary })
    .eq('session_id', parsed.data.sessionId)
    .eq('course_id', parsed.data.courseId)
    .eq('user_id', user.id)
    .eq('tenant_id', tenantId)

  if (error) {
    return NextResponse.json({ error: 'Failed to update session' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })

  const sessionId = req.nextUrl.searchParams.get('sessionId')
  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId is required' }, { status: 400 })
  }

  const { error } = await supabase
    .from('aristotle_sessions')
    .delete()
    .eq('session_id', sessionId)
    .eq('user_id', user.id)
    .eq('tenant_id', tenantId)

  if (error) {
    return NextResponse.json({ error: 'Failed to delete session' }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
