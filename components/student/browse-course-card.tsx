'use client'

import { useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { IconCheck, IconLock, IconTrophy } from '@tabler/icons-react'
import { useEnrollment } from '@/lib/hooks/use-enrollment'
import { enrollFree } from '@/app/[locale]/(public)/checkout/actions'
import { SALES_BLOCKED_MESSAGE } from '@/lib/billing/sales-block-error'
import { withSlug } from '@/lib/slug'

export type EnrollmentStatus =
  | { variant: 'enrolled' }
  | { variant: 'enrollable'; subscriptionId: number }
  | { variant: 'free' }
  | { variant: 'not-in-plan' }
  | { variant: 'no-subscription' }

interface BrowseCourseCardProps {
  course: {
    course_id: number
    title: string
    description?: string | null
    thumbnail_url?: string | null
    tags?: string | string[] | null
  }
  enrollmentStatus: EnrollmentStatus
}

export function BrowseCourseCard({
  course,
  enrollmentStatus,
}: BrowseCourseCardProps) {
  const { enrollInCourse, loading } = useEnrollment()
  const [isFreePending, startFreeTransition] = useTransition()
  const router = useRouter()
  const t = useTranslations('components.browseCourse')
  const tPricing = useTranslations('coursePublicDetails.pricing')
  const tFees = useTranslations('platformFees')

  const isEnrolled = enrollmentStatus.variant === 'enrolled'
  const isBusy = loading || isFreePending

  const handleEnroll = async () => {
    if (enrollmentStatus.variant === 'enrollable') {
      await enrollInCourse(course.course_id)
      return
    }
    if (enrollmentStatus.variant === 'free') {
      startFreeTransition(async () => {
        try {
          await enrollFree(String(course.course_id))
          toast.success(tPricing('enrollmentSuccess'))
          router.refresh()
        } catch (error) {
          const message = error instanceof Error ? error.message : null
          toast.error(message === SALES_BLOCKED_MESSAGE ? tFees('salesBlocked') : message || tPricing('enrollmentError'))
        }
      })
    }
  }

  // Parse tags
  const tags = course.tags
    ? (Array.isArray(course.tags) ? course.tags : course.tags.split(',')).slice(0, 3)
    : []

  const courseLink = isEnrolled
    ? `/dashboard/student/courses/${withSlug(course.course_id, course.title)}`
    : `/courses/${withSlug(course.course_id, course.title)}`

  return (
    <Card className="flex flex-col overflow-hidden hover:shadow-lg transition-shadow">
      {/* Thumbnail */}
      <Link href={courseLink}>
        <div className="relative aspect-video w-full overflow-hidden bg-muted">
          {course.thumbnail_url ? (
            <img
              src={course.thumbnail_url}
              alt={course.title}
              className="object-cover w-full h-full hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/20 to-primary/5">
              <IconTrophy className="w-12 h-12 text-muted-foreground" />
            </div>
          )}

          {/* Enrolled badge */}
          {isEnrolled && (
            <div className="absolute top-3 right-3">
              <Badge className="gap-1 bg-success text-success-foreground hover:bg-success/90">
                <IconCheck className="w-3 h-3" />
                {t('enrolled')}
              </Badge>
            </div>
          )}
        </div>
      </Link>

      <CardHeader className="pb-3">
        <Link href={courseLink}>
          <h3 className="font-semibold text-lg line-clamp-2 hover:text-brand-text transition-colors">
            {course.title}
          </h3>
        </Link>
      </CardHeader>

      <CardContent className="flex-1 pb-3 space-y-3">
        {/* Description */}
        {course.description && (
          <p className="text-sm text-muted-foreground line-clamp-3">
            {course.description}
          </p>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {tags.map((tag, index) => (
              <Badge key={index} variant="outline" className="text-xs">
                {tag.trim()}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>

      <CardFooter className="pt-3 border-t">
        <BrowseCardAction
          variant={enrollmentStatus.variant}
          courseId={course.course_id}
          onEnroll={handleEnroll}
          loading={isBusy}
          t={t}
        />
      </CardFooter>
    </Card>
  )
}

function BrowseCardAction({
  variant,
  courseId,
  onEnroll,
  loading,
  t,
}: {
  variant: EnrollmentStatus['variant']
  courseId: number
  onEnroll: () => void
  loading: boolean
  t: ReturnType<typeof useTranslations>
}) {
  switch (variant) {
    case 'enrolled':
      return (
        <Button
          nativeButton={false}
          render={<Link href={`/dashboard/student/courses/${courseId}`} />}
          className="w-full"
        >
          {t('goCourse')}
        </Button>
      )
    case 'enrollable':
    case 'free':
      return (
        <Button
          className="w-full"
          onClick={onEnroll}
          disabled={loading}
        >
          {loading ? t('enrolling') : t('enrollNow')}
        </Button>
      )
    case 'not-in-plan':
      return (
        <Button
          nativeButton={false}
          render={<Link href="/pricing" />}
          variant="outline"
          className="w-full gap-2"
        >
          <IconLock className="w-4 h-4" />
          {t('upgradePlan')}
        </Button>
      )
    case 'no-subscription':
      return (
        <Button
          nativeButton={false}
          render={<Link href="/pricing" />}
          variant="outline"
          className="w-full gap-2"
        >
          <IconLock className="w-4 h-4" />
          {t('subscribeAccess')}
        </Button>
      )
  }
}
