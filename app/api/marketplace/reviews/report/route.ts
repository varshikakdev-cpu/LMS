import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { reportCourseReview } from '@/lib/marketplace/review-service'

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const body = await req.json()
    const { review_id, reason, details } = body

    if (!review_id || !reason) {
      return NextResponse.json({ error: 'Missing required fields: review_id, reason' }, { status: 400 })
    }

    const result = await reportCourseReview({
      reviewId: review_id,
      reporterId: user.id,
      reason,
      details,
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({ success: true, message: 'Review reported for moderation.' }, { status: 200 })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    console.error('Error reporting review:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
