import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { moderateReview } from '@/lib/marketplace/review-moderation-service'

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
    const { review_id, action, reason } = body

    if (!review_id || !action || !reason) {
      return NextResponse.json(
        { error: 'Missing required fields: review_id, action, reason' },
        { status: 400 }
      )
    }

    const result = await moderateReview({
      reviewId: review_id,
      moderatorId: user.id,
      action,
      reason,
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({
      success: true,
      previous_status: result.previousStatus,
      new_status: result.newStatus,
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    console.error('Error moderating review:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
