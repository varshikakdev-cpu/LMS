'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import {
  IconArrowLeft,
  IconEye,
  IconEyeOff,
  IconCheck,
  IconChevronRight,
  IconCalendarEvent,
} from '@tabler/icons-react'
import { VersionHistorySheet } from '../version-history-sheet'
import { cn } from '@/lib/utils'
import { ContentStatusBadge } from '../content-status-badge'
import { useLessonEditor } from './lesson-editor-context'
import { ShareButton } from '../share-button'
import { LessonEditorActions } from './lesson-editor-actions'

export function LessonEditorHeader() {
  const {
    courseId, courseTitle, initialData, formData,
    activeStep, setActiveStep, showPreview, setShowPreview,
    steps,
  } = useLessonEditor()
  const t = useTranslations('dashboard.teacher.lessonEditor')
  const status = initialData?.status ?? 'draft'
  const router = useRouter()

  return (
    <header data-tour="lesson-header" className="flex-none border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="flex min-h-14 items-center justify-between gap-2 px-3 sm:px-4 lg:px-6">
        {/* Left: back + breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 flex-1 xl:flex-initial">
          <Link href={`/dashboard/teacher/courses/${courseId}`}>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0" aria-label={t('backToCourse', { course: courseTitle })}>
              <IconArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0">
            <span className="hidden sm:inline truncate max-w-[120px] 2xl:max-w-[180px]">{courseTitle}</span>
            <IconChevronRight className="hidden sm:inline h-3 w-3 shrink-0" />
            <span className="font-medium text-foreground truncate">
              {initialData ? t('editTitle') : t('createTitle')}
            </span>
            <span className="ml-1.5 shrink-0">
              <ContentStatusBadge
                status={status}
                label={status === 'published' ? t('statusPublished') : status === 'archived' ? t('statusArchived') : t('statusDraft')}
              />
            </span>
            {formData.publish_at && (
              <Badge variant="secondary" className="ml-1.5 text-[10px] shrink-0 whitespace-nowrap">
                <IconCalendarEvent className="mr-1 h-3 w-3" />
                {t('scheduledFor', { date: new Date(formData.publish_at).toLocaleDateString() })}
              </Badge>
            )}
          </div>
        </div>

        {/* Center: step nav (wide desktop) */}
        <nav
          data-tour="lesson-steps"
          data-testid="lesson-steps"
          aria-label={t('stepsNav')}
          className="hidden xl:flex shrink-0 items-center gap-1 rounded-lg bg-muted/50 p-1"
        >
          {steps.map((step, i) => (
            <button
              key={step.key}
              type="button"
              onClick={() => setActiveStep(step.key)}
              className={cn(
                'relative flex items-center gap-1.5 rounded-md px-2.5 2xl:px-3 py-1.5 text-xs 2xl:text-sm font-medium whitespace-nowrap transition-all',
                activeStep === step.key
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-colors',
                  step.complete
                    ? 'bg-success/15 text-success'
                    : activeStep === step.key
                      ? 'bg-brand-tint text-brand-text'
                      : 'bg-muted text-foreground'
                )}
              >
                {step.complete ? (
                  <IconCheck className="h-3 w-3" />
                ) : (
                  i + 1
                )}
              </span>
              {step.label}
            </button>
          ))}
        </nav>

        {/* Right: actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {initialData && (
            <VersionHistorySheet
              contentType="lesson"
              contentId={initialData.id}
              currentSnapshot={formData as unknown as Record<string, unknown>}
              onRestore={() => router.refresh()}
            />
          )}

          {initialData && (
            <ShareButton
              path={
                formData.is_preview
                  ? `/courses/${courseId}/lessons/${initialData.id}`
                  : `/dashboard/student/courses/${courseId}/lessons/${initialData.id}`
              }
              title={formData.title || courseTitle}
              iconOnly
            />
          )}

          <Button
            data-tour="lesson-preview"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-muted-foreground whitespace-nowrap shrink-0"
            onClick={() => setShowPreview(!showPreview)}
            aria-label={t('previewTitle')}
          >
            {showPreview ? (
              <IconEyeOff className="h-4 w-4" />
            ) : (
              <IconEye className="h-4 w-4" />
            )}
            <span className="hidden 2xl:inline">{t('previewTitle')}</span>
          </Button>

          <Separator orientation="vertical" className="h-6" />

          <LessonEditorActions layout="desktop" />
        </div>
      </div>

      {/* Compact / medium-width step nav */}
      <nav
        data-testid="lesson-steps"
        aria-label={t('stepsNav')}
        className="flex xl:hidden items-center gap-1.5 border-t border-border/60 bg-muted/20 px-3 sm:px-4 py-2 overflow-x-auto"
      >
        {steps.map((step, i) => (
          <button
            key={step.key}
            type="button"
            onClick={() => setActiveStep(step.key)}
            className={cn(
              'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-all',
              activeStep === step.key
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-muted text-foreground hover:bg-muted/80'
            )}
          >
            {step.complete ? (
              <IconCheck className="h-3 w-3" />
            ) : (
              <span className="text-[10px] font-bold opacity-80">{i + 1}</span>
            )}
            {step.label}
          </button>
        ))}
      </nav>
    </header>
  )
}
