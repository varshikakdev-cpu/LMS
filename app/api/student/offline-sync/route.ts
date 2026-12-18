import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getApiAuthContext } from '@/lib/supabase/api-auth'
import { paymentAuthLimiter } from '@/lib/rate-limit'

const syncPayloadSchema = z.object({
  completions: z
    .array(
      z.object({
        lessonId: z.number().int().positive(),
        courseId: z.number().int().positive(),
        completedAt: z.string().datetime().optional(),
      }),
    )
    .min(1)
    .max(50),
})

export async function POST(req: NextRequest) {
  const auth = await getApiAuthContext(req)
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { supabase, user, tenantId } = auth

  try {
    await paymentAuthLimiter.check(30, user.id)
  } catch {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const parsed = syncPayloadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid offline sync payload' }, { status: 400 })
  }

  const courseIds = Array.from(new Set(parsed.data.completions.map((c) => c.courseId)))
  const { data: enrollments } = await supabase
    .from('enrollments')
    .select('course_id')
    .eq('user_id', user.id)
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .in('course_id', courseIds)
    .limit(50)

  const enrolledCourseSet = new Set((enrollments ?? []).map((e) => e.course_id))
  const lessonIds = Array.from(new Set(parsed.data.completions.map((c) => c.lessonId)))
  const { data: lessons } = await supabase
    .from('lessons')
    .select('id, course_id, status, publish_at')
    .in('id', lessonIds)
    .eq('tenant_id', tenantId)
    .eq('status', 'published')
    .limit(50)

  const nowMs = Date.now()
  const validLessonMap = new Map<number, number>()
  for (const l of lessons ?? []) {
    if (!enrolledCourseSet.has(l.course_id)) continue
    if (l.publish_at && new Date(l.publish_at).getTime() > nowMs) continue
    validLessonMap.set(l.id, l.course_id)
  }

  const syncedLessonIds: number[] = []
  const rejectedLessonIds: number[] = []

  for (const item of parsed.data.completions) {
    if (validLessonMap.get(item.lessonId) !== item.courseId) {
      rejectedLessonIds.push(item.lessonId)
      continue
    }

    const { error } = await supabase.from('lesson_completions').upsert(
      {
        lesson_id: item.lessonId,
        user_id: user.id,
        completed_at: item.completedAt ?? new Date().toISOString(),
      },
      { onConflict: 'lesson_id,user_id', ignoreDuplicates: true },
    )
    if (!error) syncedLessonIds.push(item.lessonId)
    else rejectedLessonIds.push(item.lessonId)
  }

  return NextResponse.json(
    { ok: true, syncedLessonIds, rejectedLessonIds },
    { status: 200 },
  )
}
