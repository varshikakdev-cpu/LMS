import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  getCourseReviews,
  getCourseRatingSummary,
  checkReviewEligibility,
  submitCourseReview,
  updateCourseReview,
} from '@/lib/marketplace/review-service'

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const courseIdParam = searchParams.get('course_id')

    if (!courseIdParam) {
      return NextResponse.json({ error: 'course_id parameter is required' }, { status: 400 })
    }

    const courseId = parseInt(courseIdParam, 10)
    if (isNaN(courseId)) {
      return NextResponse.json({ error: 'Invalid course_id' }, { status: 400 })
    }

    const page = parseInt(searchParams.get('page') || '1', 10)
    const pageSize = parseInt(searchParams.get('pageSize') || '10', 10)
    const ratingParam = searchParams.get('rating')
    const rating = ratingParam ? parseInt(ratingParam, 10) : undefined
    const sort = (searchParams.get('sort') || 'recent') as 'recent' | 'highest' | 'lowest' | 'helpful'

    const [reviewsResult, ratingSummary] = await Promise.all([
      getCourseReviews(courseId, { page, pageSize, rating, sort }),
      getCourseRatingSummary(courseId),
    ])

    // If caller is authenticated, also return eligibility info
    let eligibility = null
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (user) {
      eligibility = await checkReviewEligibility(courseId, user.id)
    }

    return NextResponse.json({
      reviews: reviewsResult.reviews,
      total: reviewsResult.total,
      page: reviewsResult.page,
      pageSize: reviewsResult.pageSize,
      rating_summary: ratingSummary,
      eligibility,
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    console.error('Error fetching course reviews:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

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
    const { course_id, rating, review_text } = body

    if (!course_id || typeof rating !== 'number') {
      return NextResponse.json({ error: 'Missing required fields: course_id, rating' }, { status: 400 })
    }

    const result = await submitCourseReview({
      courseId: course_id,
      userId: user.id,
      rating,
      reviewText: review_text,
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({ success: true, review: result.review }, { status: 201 })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    console.error('Error creating review:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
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
    const { review_id, rating, review_text } = body

    if (!review_id || typeof rating !== 'number') {
      return NextResponse.json({ error: 'Missing required fields: review_id, rating' }, { status: 400 })
    }

    const result = await updateCourseReview({
      reviewId: review_id,
      userId: user.id,
      rating,
      reviewText: review_text,
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({ success: true, review: result.review }, { status: 200 })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error'
    console.error('Error updating review:', error)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
