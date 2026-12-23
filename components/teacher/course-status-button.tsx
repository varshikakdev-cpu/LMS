'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { IconLoader2, IconRocket } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { setCourseStatus } from '@/app/actions/teacher/courses'

interface CourseStatusButtonProps {
  courseId: number
  status: 'draft' | 'published' | 'archived'
}

/** One-click publish toggle in the course management header. */
export function CourseStatusButton({ courseId, status }: CourseStatusButtonProps) {
  const t = useTranslations('dashboard.teacher.manageCourse')
  const router = useRouter()
  const [pending, setPending] = useState(false)

  if (status === 'archived') return null
  const isPublished = status === 'published'
  const nextStatus = isPublished ? 'draft' : 'published'

  const handleClick = async () => {
    setPending(true)
    try {
      await setCourseStatus(courseId, nextStatus)
      toast.success(nextStatus === 'published' ? t('publishSuccess') : t('unpublishSuccess'))
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update course status')
    } finally {
      setPending(false)
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={isPublished ? 'outline' : 'default'}
      className="gap-1.5"
      onClick={handleClick}
      disabled={pending}
      data-testid="course-publish-toggle"
    >
      {pending ? (
        <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        !isPublished && <IconRocket className="h-3.5 w-3.5" />
      )}
      {isPublished ? t('unpublishCourse') : t('publishCourse')}
    </Button>
  )
}
