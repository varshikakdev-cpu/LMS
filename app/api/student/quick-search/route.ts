import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { fetchAccessibleCourseIds } from '@/lib/services/course-access'
import { paymentAuthLimiter } from '@/lib/rate-limit'
import { withSlug } from '@/lib/slug'

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const [{ data: { user } }, headerUserId, tenantId] = await Promise.all([
      supabase.auth.getUser(),
      getCurrentUserId(),
      getCurrentTenantId(),
    ])
    const userId = user?.id ?? headerUserId
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
      await paymentAuthLimiter.check(60, userId)
    } catch {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }

    const q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 100).toLowerCase()
    const accessibleIds = await fetchAccessibleCourseIds(supabase, userId, tenantId)
    const courseIds = Array.from(accessibleIds)

    if (courseIds.length === 0) {
      return NextResponse.json({ items: [] })
    }

    const [{ data: courses }, { data: lessons }] = await Promise.all([
      supabase
        .from('courses')
        .select('course_id, title')
        .in('course_id', courseIds)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null),
      supabase
        .from('lessons')
        .select('id, title, sequence, course_id, publish_at')
        .in('course_id', courseIds)
        .eq('tenant_id', tenantId)
        .eq('status', 'published')
        .order('sequence', { ascending: true }),
    ])

    const courseMap = new Map((courses ?? []).map((c) => [c.course_id, c.title]))
    const items: Array<{ type: 'course' | 'lesson'; title: string; subtitle: string; href: string }> = []

    for (const c of courses ?? []) {
      if (!q || c.title.toLowerCase().includes(q)) {
        items.push({
          type: 'course',
          title: c.title,
          subtitle: 'Course',
          href: `/dashboard/student/courses/${withSlug(c.course_id, c.title)}`,
        })
      }
    }

    const nowMs = Date.now()
    for (const l of lessons ?? []) {
      if (l.publish_at && new Date(l.publish_at).getTime() > nowMs) continue
      const courseTitle = courseMap.get(l.course_id) || 'Course'
      if (!q || l.title.toLowerCase().includes(q) || courseTitle.toLowerCase().includes(q)) {
        items.push({
          type: 'lesson',
          title: l.title,
          subtitle: `${courseTitle} · Lesson ${l.sequence}`,
          href: `/dashboard/student/courses/${withSlug(l.course_id, courseTitle)}/lessons/${withSlug(l.id, l.title)}`,
        })
      }
    }

    return NextResponse.json({ items: items.slice(0, 15) })
  } catch {
    return NextResponse.json({ error: 'Search failed' }, { status: 500 })
  }
}
