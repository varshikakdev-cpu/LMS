import Link from 'next/link'
import Image from 'next/image'
import {
  Clock,
  BookOpen,
  User,
  Building2,
  CheckCircle2,
  PlayCircle,
  Award,
  Globe,
  Sparkles,
  Star,
} from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { MarketplaceListing, PreviewLessonInfo } from '@/lib/marketplace/types'
import { CourseEnrollCta } from '@/components/marketplace/course-enroll-cta'
import { CourseReviewsSection } from '@/components/marketplace/course-reviews-section'

interface MarketplaceCourseDetailProps {
  listing: MarketplaceListing
  previewLessons: PreviewLessonInfo[]
  schoolDomain?: string
}

export function MarketplaceCourseDetail({
  listing,
  previewLessons,
}: MarketplaceCourseDetailProps) {
  const durationHours = Math.round((listing.estimated_duration_minutes || 0) / 60)
  const durationLabel = durationHours > 0 ? `${durationHours} hours` : `${listing.estimated_duration_minutes || 0} minutes`

  const levelLabels: Record<string, string> = {
    all_levels: 'All Levels',
    beginner: 'Beginner',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
  }

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      {/* Hero Header */}
      <section className="border-b border-border bg-card/40 backdrop-blur-sm pt-28 pb-14 px-4 sm:px-6">
        <div className="container mx-auto max-w-6xl">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-4">
            <Link href="/courses" className="hover:text-primary transition-colors">
              Marketplace
            </Link>
            <span>/</span>
            {listing.category_name && (
              <>
                <Link
                  href={`/courses?category=${encodeURIComponent(listing.category_name)}`}
                  className="hover:text-primary transition-colors"
                >
                  {listing.category_name}
                </Link>
                <span>/</span>
              </>
            )}
            <span className="text-foreground font-medium truncate max-w-xs">{listing.title}</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Course Main Info */}
            <div className="lg:col-span-8 space-y-4">
              {/* Institution badge */}
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-xs font-semibold text-primary">
                {listing.publisher_logo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={listing.publisher_logo_url}
                    alt={listing.publisher_name}
                    className="w-4 h-4 rounded-full object-cover"
                  />
                ) : (
                  <Building2 className="w-3.5 h-3.5" />
                )}
                <span>Offered by {listing.publisher_name}</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-foreground leading-tight">
                {listing.title}
              </h1>

              {listing.short_description && (
                <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
                  {listing.short_description}
                </p>
              )}

              {/* Meta stats bar */}
              <div className="flex flex-wrap items-center gap-4 sm:gap-6 pt-2 text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-primary" />
                  {durationLabel}
                </span>
                <span className="flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-primary" />
                  {listing.published_lesson_count} Published Lessons
                </span>
                <span className="flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-primary" />
                  {levelLabels[listing.level] || 'All Levels'}
                </span>
                <span className="flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-primary" />
                  English
                </span>
                {listing.rating_avg && listing.rating_count > 0 ? (
                  <a
                    href="#reviews"
                    className="flex items-center gap-1.5 text-amber-500 font-semibold hover:underline"
                  >
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>{listing.rating_avg.toFixed(1)}</span>
                    <span className="text-muted-foreground font-normal">
                      ({listing.rating_count} review{listing.rating_count > 1 ? 's' : ''})
                    </span>
                  </a>
                ) : (
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    New Course
                  </span>
                )}
              </div>
            </div>

            {/* Right Column: Course Action Card */}
            <div className="lg:col-span-4">
              <Card className="overflow-hidden border border-border shadow-xl bg-card rounded-2xl">
                {listing.thumbnail_url && (
                  <div className="relative aspect-video w-full bg-muted">
                    <Image
                      src={listing.thumbnail_url}
                      alt={listing.title}
                      fill
                      className="object-cover"
                      unoptimized
                    />
                    {listing.trailer_url && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <PlayCircle className="w-12 h-12 text-white/90 hover:scale-110 transition-transform" />
                      </div>
                    )}
                  </div>
                )}

                <CardContent className="p-6 space-y-5">
                  <div>
                    <span className="text-2xl font-bold text-foreground">
                      {listing.is_free ? 'Free' : `$${(listing.price_cents / 100).toFixed(2)}`}
                    </span>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Full access to course materials and verifiable certificate upon completion
                    </p>
                  </div>

                  <CourseEnrollCta
                    listingId={listing.listing_id}
                    isFree={listing.is_free}
                    priceFormatted={listing.is_free ? 'Free' : `$${(listing.price_cents / 100).toFixed(2)}`}
                  />

                  {previewLessons.length > 0 && (
                    <div className="text-center">
                      <p className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        {previewLessons.length} free preview lesson{previewLessons.length > 1 ? 's' : ''} available below
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <div className="container mx-auto max-w-6xl px-4 sm:px-6 pt-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-8 space-y-10">
            {/* Learning Objectives */}
            {listing.learning_objectives && listing.learning_objectives.length > 0 && (
              <section className="p-6 sm:p-8 rounded-2xl border border-border bg-card/60">
                <h2 className="text-xl font-bold text-foreground mb-4 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-primary" />
                  What you will learn
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {listing.learning_objectives.map((objective, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-sm text-foreground/90">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{objective}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Course Description */}
            {listing.description && (
              <section className="space-y-4">
                <h2 className="text-2xl font-bold text-foreground">Course Overview</h2>
                <div className="prose dark:prose-invert max-w-none text-muted-foreground leading-relaxed whitespace-pre-line text-sm sm:text-base">
                  {listing.description}
                </div>
              </section>
            )}

            {/* Approved Course Preview Lessons */}
            {previewLessons.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-foreground">Preview Course Content</h2>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-primary/10 text-primary">
                    Free Sample Lessons
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  The following lessons are approved for public preview. You can review sample curriculum materials before enrolling.
                </p>

                <div className="divide-y divide-border rounded-2xl border border-border bg-card overflow-hidden">
                  {previewLessons.map((lesson, idx) => (
                    <div
                      key={lesson.id}
                      className="p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-muted/40 transition-colors"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                          <PlayCircle className="w-4 h-4 text-primary" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {idx + 1}. {lesson.title}
                          </p>
                          {lesson.summary && (
                            <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                              {lesson.summary}
                            </p>
                          )}
                        </div>
                      </div>

                      <Link
                        href={`/courses/${listing.course_id}/lessons/${lesson.id}`}
                        className={cn(
                          buttonVariants({ variant: 'outline', size: 'sm' }),
                          'shrink-0 rounded-lg text-xs'
                        )}
                      >
                        Watch Preview
                      </Link>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Course Reviews & Authentic Ratings */}
            <CourseReviewsSection
              courseId={listing.course_id}
              courseTitle={listing.title}
            />
          </div>

          {/* Right Sidebar: Institution & Instructor */}
          <div className="lg:col-span-4 space-y-6">
            {/* Publisher / School Profile */}
            <Card className="border border-border bg-card rounded-2xl p-6 space-y-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Offered By
              </h3>
              <div className="flex items-center gap-3">
                {listing.publisher_logo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={listing.publisher_logo_url}
                    alt={listing.publisher_name}
                    className="w-12 h-12 rounded-xl object-cover border border-border"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-primary/15 flex items-center justify-center font-bold text-lg text-primary">
                    {listing.publisher_name[0]?.toUpperCase()}
                  </div>
                )}
                <div>
                  <h4 className="font-bold text-base text-foreground">{listing.publisher_name}</h4>
                  <p className="text-xs text-muted-foreground">Authorized Academy</p>
                </div>
              </div>
            </Card>

            {/* Instructor Profile */}
            {listing.author_name && (
              <Card className="border border-border bg-card rounded-2xl p-6 space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  Course Instructor
                </h3>
                <div className="flex items-center gap-3">
                  {listing.author_avatar_url ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={listing.author_avatar_url}
                      alt={listing.author_name}
                      className="w-12 h-12 rounded-full object-cover border border-border"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                      <User className="w-6 h-6 text-muted-foreground" />
                    </div>
                  )}
                  <div>
                    <h4 className="font-bold text-base text-foreground">{listing.author_name}</h4>
                    <p className="text-xs text-muted-foreground">Subject Matter Expert</p>
                  </div>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
