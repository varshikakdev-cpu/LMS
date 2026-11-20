'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  Star,
  CheckCircle2,
  ShieldCheck,
  Flag,
  AlertTriangle,
  MessageSquare,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import type {
  MarketplaceReview,
  CourseRatingSummary,
  ReviewEligibility,
  ReviewAbuseReason,
} from '@/lib/marketplace/types'

interface CourseReviewsSectionProps {
  courseId: number
  courseTitle: string
}

export function CourseReviewsSection({ courseId, courseTitle }: CourseReviewsSectionProps) {
  const [reviews, setReviews] = useState<MarketplaceReview[]>([])
  const [summary, setSummary] = useState<CourseRatingSummary | null>(null)
  const [eligibility, setEligibility] = useState<ReviewEligibility | null>(null)
  const [loading, setLoading] = useState(true)

  // Filters & Sorting
  const [selectedRatingFilter, setSelectedRatingFilter] = useState<number | null>(null)
  const [selectedSort, setSelectedSort] = useState<'recent' | 'highest' | 'lowest' | 'helpful'>('recent')

  // Review submission state
  const [isEditing, setIsEditing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [ratingInput, setRatingInput] = useState<number>(0)
  const [hoverRating, setHoverRating] = useState<number>(0)
  const [reviewTextInput, setReviewTextInput] = useState<string>('')

  // Report dialog state
  const [reportModalOpen, setReportModalOpen] = useState(false)
  const [reportingReviewId, setReportingReviewId] = useState<number | null>(null)
  const [reportReason, setReportReason] = useState<ReviewAbuseReason>('spam')
  const [reportDetails, setReportDetails] = useState('')
  const [submittingReport, setSubmittingReport] = useState(false)

  const refetch = useCallback(async () => {
    try {
      setLoading(true)
      let url = `/api/marketplace/reviews?course_id=${courseId}&sort=${selectedSort}`
      if (selectedRatingFilter) {
        url += `&rating=${selectedRatingFilter}`
      }

      const res = await fetch(url)
      if (!res.ok) throw new Error('Failed to load reviews')
      const data = await res.json()

      setReviews(data.reviews || [])
      setSummary(data.rating_summary)
      setEligibility(data.eligibility)
    } finally {
      setLoading(false)
    }
  }, [courseId, selectedRatingFilter, selectedSort])

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        let url = `/api/marketplace/reviews?course_id=${courseId}&sort=${selectedSort}`
        if (selectedRatingFilter) {
          url += `&rating=${selectedRatingFilter}`
        }

        const res = await fetch(url)
        if (!res.ok) throw new Error('Failed to load reviews')
        const data = await res.json()

        if (!ignore) {
          setReviews(data.reviews || [])
          setSummary(data.rating_summary)
          setEligibility(data.eligibility)

          if (data.eligibility?.existing_review && !isEditing) {
            setRatingInput(data.eligibility.existing_review.rating)
            setReviewTextInput(data.eligibility.existing_review.review_text || '')
          }
          setLoading(false)
        }
      } catch (err) {
        console.error(err)
        if (!ignore) setLoading(false)
      }
    }

    load()
    return () => {
      ignore = true
    }
  }, [courseId, selectedRatingFilter, selectedSort, isEditing])

  async function handleReviewSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (ratingInput < 1 || ratingInput > 5) {
      toast.error('Please select a star rating from 1 to 5.')
      return
    }

    try {
      setSubmitting(true)
      if (eligibility?.existing_review) {
        // Update existing review
        const res = await fetch('/api/marketplace/reviews', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            review_id: eligibility.existing_review.review_id,
            rating: ratingInput,
            review_text: reviewTextInput,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to update review')
        toast.success('Your review has been updated.')
        setIsEditing(false)
      } else {
        // Submit new review
        const res = await fetch('/api/marketplace/reviews', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            course_id: courseId,
            rating: ratingInput,
            review_text: reviewTextInput,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to submit review')
        toast.success('Thank you! Your verified review has been published.')
      }

      await refetch()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error saving review'
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleReportSubmit() {
    if (!reportingReviewId) return

    try {
      setSubmittingReport(true)
      const res = await fetch('/api/marketplace/reviews/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          review_id: reportingReviewId,
          reason: reportReason,
          details: reportDetails,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to report review')

      toast.success('Report submitted. Platform moderators will inspect this review.')
      setReportModalOpen(false)
      setReportingReviewId(null)
      setReportDetails('')
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error submitting report'
      toast.error(message)
    } finally {
      setSubmittingReport(false)
    }
  }

  // Google Search Central JSON-LD Schema: Only inject AggregateRating if total_reviews > 0
  const structuredData =
    summary && summary.total_reviews > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'Course',
          name: courseTitle,
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: summary.average_rating.toFixed(1),
            reviewCount: summary.total_reviews,
            bestRating: '5',
            worstRating: '1',
          },
          review: reviews.slice(0, 5).map((r) => ({
            '@type': 'Review',
            reviewRating: {
              '@type': 'Rating',
              ratingValue: r.rating,
              bestRating: '5',
              worstRating: '1',
            },
            author: {
              '@type': 'Person',
              name: r.reviewer_name,
            },
            datePublished: r.created_at,
            reviewBody: r.review_text || '',
          })),
        }
      : null

  return (
    <section className="space-y-8 pt-8 border-t border-border" id="reviews">
      {/* JSON-LD Structured Data */}
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-primary" />
            Verified Student Reviews & Ratings
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Authentic feedback from verified learners. We never fabricate reviews or suppress honest critique.
          </p>
        </div>

        {summary && summary.total_reviews > 0 && (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs bg-muted/50 border-border">
              <ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-500" />
              BIS IS 19000:2022 Trust Standard
            </Badge>
          </div>
        )}
      </div>

      {/* Ratings Overview Card */}
      {summary && summary.total_reviews > 0 ? (
        <Card className="border border-border bg-card/60 backdrop-blur-sm rounded-2xl p-6 sm:p-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            {/* Big Rating Hero */}
            <div className="md:col-span-4 text-center md:text-left flex flex-col items-center md:items-start justify-center">
              <div className="text-5xl sm:text-6xl font-extrabold text-foreground tracking-tight">
                {summary.average_rating.toFixed(1)}
              </div>
              <div className="flex items-center gap-1 my-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-5 h-5 ${
                      star <= Math.round(summary.average_rating)
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-muted-foreground/30'
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs font-medium text-muted-foreground">
                Course rating based on {summary.total_reviews} verified review
                {summary.total_reviews > 1 ? 's' : ''}
              </p>
            </div>

            {/* Star Distribution Bars */}
            <div className="md:col-span-8 space-y-2.5">
              {[5, 4, 3, 2, 1].map((stars) => {
                const count = summary.distribution[stars as keyof typeof summary.distribution] || 0
                const percent = summary.distribution_percentages[stars as keyof typeof summary.distribution_percentages] || 0
                return (
                  <button
                    key={stars}
                    onClick={() =>
                      setSelectedRatingFilter(selectedRatingFilter === stars ? null : stars)
                    }
                    className={`w-full group flex items-center gap-3 text-xs transition-colors rounded-lg px-2 py-1 ${
                      selectedRatingFilter === stars ? 'bg-primary/10 font-bold' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span className="w-12 text-left font-medium text-muted-foreground group-hover:text-foreground">
                      {stars} stars
                    </span>
                    <div className="flex-1">
                      <Progress value={percent} className="h-2" />
                    </div>
                    <span className="w-10 text-right text-muted-foreground">
                      {percent}%
                    </span>
                    <span className="w-8 text-right text-muted-foreground/80">
                      ({count})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </Card>
      ) : (
        <Card className="border border-dashed border-border bg-card/40 rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-primary/10 text-primary mx-auto flex items-center justify-center">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-foreground">No Reviews Yet</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            This course is new on the MAKT Marketplace. Be among the first enrolled learners to complete the curriculum and share your authentic feedback.
          </p>
        </Card>
      )}

      {/* Review Submission Section for Eligible Enrolled Students */}
      {eligibility?.eligible && (!eligibility.existing_review || isEditing) && (
        <Card className="border border-primary/20 bg-primary/5 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              {eligibility.existing_review ? 'Edit Your Course Review' : 'Write a Verified Review'}
            </h3>
            {isEditing && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsEditing(false)}
                className="text-xs"
              >
                Cancel
              </Button>
            )}
          </div>

          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Your Overall Rating <span className="text-destructive">*</span>
              </label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRatingInput(star)}
                    className="p-1 text-muted-foreground hover:scale-110 transition-transform focus:outline-none"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      className={`w-7 h-7 ${
                        star <= (hoverRating || ratingInput)
                          ? 'text-amber-400 fill-amber-400'
                          : 'text-muted-foreground/30'
                      }`}
                    />
                  </button>
                ))}
                {ratingInput > 0 && (
                  <span className="text-xs font-semibold text-foreground ml-2">
                    {ratingInput} out of 5 stars
                  </span>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1.5">
                Your Review Feedback (Optional, minimum 10 characters)
              </label>
              <Textarea
                value={reviewTextInput}
                onChange={(e) => setReviewTextInput(e.target.value)}
                placeholder="What did you think of the curriculum, exercises, and instructor explanations? Be as honest and specific as possible."
                rows={4}
                maxLength={2000}
                className="rounded-xl resize-none text-sm bg-background border-border"
              />
              <div className="flex justify-between items-center text-[11px] text-muted-foreground mt-1">
                <span>Markdown & HTML tags will be automatically stripped for security.</span>
                <span>{reviewTextInput.length} / 2000</span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                Submitted under verified enrollment badge
              </p>
              <Button
                type="submit"
                disabled={submitting || ratingInput === 0}
                className="rounded-xl px-6"
              >
                {submitting ? 'Saving...' : eligibility.existing_review ? 'Update Review' : 'Publish Review'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* If already reviewed and not currently editing */}
      {eligibility?.existing_review && !isEditing && (
        <Card className="border border-border bg-muted/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-foreground">You reviewed this course:</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${
                      star <= eligibility.existing_review!.rating
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-muted-foreground/30'
                    }`}
                  />
                ))}
              </div>
            </div>
            {eligibility.existing_review.review_text && (
              <p className="text-xs text-muted-foreground italic line-clamp-2">
                &ldquo;{eligibility.existing_review.review_text}&rdquo;
              </p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsEditing(true)}
            className="rounded-lg text-xs shrink-0"
          >
            Edit Review
          </Button>
        </Card>
      )}

      {/* Review List Filter & Sort Controls */}
      {summary && summary.total_reviews > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground font-medium mr-1">Filter:</span>
            <Button
              variant={selectedRatingFilter === null ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSelectedRatingFilter(null)}
              className="rounded-lg text-xs h-7 px-2.5"
            >
              All Stars
            </Button>
            {[5, 4, 3, 2, 1].map((s) => (
              <Button
                key={s}
                variant={selectedRatingFilter === s ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSelectedRatingFilter(selectedRatingFilter === s ? null : s)}
                className="rounded-lg text-xs h-7 px-2.5"
              >
                {s} ★
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground font-medium">Sort by:</span>
            <select
              value={selectedSort}
              onChange={(e) => setSelectedSort(e.target.value as 'recent' | 'highest' | 'lowest' | 'helpful')}
              className="bg-card border border-border rounded-lg text-xs px-2.5 py-1 text-foreground focus:outline-none"
            >
              <option value="recent">Most Recent</option>
              <option value="highest">Highest Rating</option>
              <option value="lowest">Lowest Rating</option>
              <option value="helpful">Most Helpful</option>
            </select>
          </div>
        </div>
      )}

      {/* Reviews List */}
      <div className="space-y-4">
        {loading ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            Loading verified reviews...
          </div>
        ) : reviews.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            {selectedRatingFilter
              ? `No reviews found for ${selectedRatingFilter} stars.`
              : 'No reviews found.'}
          </div>
        ) : (
          reviews.map((review) => (
            <Card
              key={review.review_id}
              className="border border-border bg-card rounded-2xl p-6 space-y-3.5 transition-all hover:border-border/80"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs uppercase">
                    {review.reviewer_name[0] || 'L'}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {review.reviewer_name}
                      </span>
                      {review.is_verified_enrollment && (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 px-1.5 py-0"
                        >
                          <CheckCircle2 className="w-2.5 h-2.5 mr-1" />
                          Verified Learner
                        </Badge>
                      )}
                      {review.is_verified_purchase && (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-primary/10 text-primary border-primary/20 px-1.5 py-0"
                        >
                          Verified Purchase
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {new Intl.DateTimeFormat(undefined, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      }).format(new Date(review.created_at))}
                      {review.updated_at && ' (edited)'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-3.5 h-3.5 ${
                          star <= review.rating
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-muted-foreground/30'
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    onClick={() => {
                      setReportingReviewId(review.review_id)
                      setReportModalOpen(true)
                    }}
                    className="text-muted-foreground/60 hover:text-destructive transition-colors p-1"
                    title="Report inappropriate review"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {review.review_text && (
                <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-line">
                  {review.review_text}
                </p>
              )}

              {/* Instructor Response Section if present */}
              {review.instructor_response && (
                <div className="mt-3 p-3.5 rounded-xl bg-muted/40 border border-border/60 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-foreground">
                    <MessageSquare className="w-3 h-3 text-primary" />
                    Response from Instructor
                  </div>
                  <p className="text-muted-foreground leading-relaxed">
                    {review.instructor_response}
                  </p>
                </div>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Abuse Report Modal Dialog */}
      <Dialog open={reportModalOpen} onOpenChange={setReportModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Report Inappropriate Review
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Please help keep MAKT Learning trustworthy. Reports are reviewed by human platform moderators.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Reason for reporting <span className="text-destructive">*</span>
              </label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as ReviewAbuseReason)}
                className="w-full bg-background border border-border rounded-xl text-xs px-3 py-2 text-foreground focus:outline-none"
              >
                <option value="spam">Spam, advertising, or automated bot review</option>
                <option value="offensive">Offensive, profane, or abusive language</option>
                <option value="harassment">Harassment, threats, or personal attack</option>
                <option value="fake">Fake or fraudulent review</option>
                <option value="off_topic">Off-topic, irrelevant to course materials</option>
                <option value="other">Other policy violation</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Additional Details (Optional)
              </label>
              <Textarea
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Explain why this review violates platform trust & safety guidelines..."
                rows={3}
                className="rounded-xl resize-none text-xs bg-background border-border"
              />
            </div>
          </div>

          <DialogFooter className="flex sm:justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setReportModalOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={submittingReport}
              onClick={handleReportSubmit}
              className="text-xs rounded-xl"
            >
              {submittingReport ? 'Submitting...' : 'Submit Report'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
