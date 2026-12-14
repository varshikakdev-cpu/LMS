'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Sparkles,
  BookOpen,
  Clock,
  Check,
  X,
  RotateCcw,
  ArrowRight,
  Bot,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { updateStudyPreferencesAction } from '@/app/actions/student/adaptive-learning'
import type {
  AdaptiveLearningProfile,
  StudyPreferences,
} from '@/lib/learning/adaptive-engine'

const DAILY_OPTIONS: Array<15 | 30 | 45 | 60> = [15, 30, 45, 60]

export function AdaptiveStudyPlan({
  initialPreferences,
  profile,
}: {
  initialPreferences: StudyPreferences
  profile: AdaptiveLearningProfile
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [dailyMinutes, setDailyMinutes] = useState<15 | 30 | 45 | 60>(
    initialPreferences.dailyMinutes,
  )

  const handleMinutesChange = (mins: 15 | 30 | 45 | 60) => {
    setDailyMinutes(mins)
    startTransition(async () => {
      const res = await updateStudyPreferencesAction({ dailyMinutes: mins })
      if (!res.ok) {
        toast.error(res.error || 'Could not update study goal')
        return
      }
      toast.success(`Daily study target updated to ${mins} minutes`)
      router.refresh()
    })
  }

  const handleDismiss = (id: string) => {
    startTransition(async () => {
      await updateStudyPreferencesAction({ dismissId: id })
      toast.success('Recommendation dismissed')
      router.refresh()
    })
  }

  const handleSnooze = (id: string) => {
    startTransition(async () => {
      await updateStudyPreferencesAction({ snoozeId: id })
      toast.success('Rescheduled for tomorrow')
      router.refresh()
    })
  }

  const handleCompleteRevision = (id: string) => {
    startTransition(async () => {
      await updateStudyPreferencesAction({ completeRevisionId: id })
      toast.success('Revision marked complete')
      router.refresh()
    })
  }

  const handleResetDismissed = () => {
    startTransition(async () => {
      await updateStudyPreferencesAction({ resetDismissed: true })
      toast.success('Restored dismissed recommendations')
      router.refresh()
    })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              Adaptive Study Plan &amp; Knowledge Gaps
            </CardTitle>
            <CardDescription>
              Personalized next steps based on your completed lessons and graded assessments.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground mr-1">Daily goal:</span>
            {DAILY_OPTIONS.map((mins) => (
              <Button
                key={mins}
                type="button"
                size="sm"
                variant={dailyMinutes === mins ? 'default' : 'outline'}
                disabled={isPending}
                onClick={() => handleMinutesChange(mins)}
                className="h-7 px-2.5 text-xs"
              >
                {mins}m
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Transparent Mastery Summary */}
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="default">
            Demonstrated: {profile.counts.demonstrated_understanding}
          </Badge>
          <Badge variant="destructive">
            Needs revision: {profile.counts.needs_revision}
          </Badge>
          <Badge variant="secondary">
            In progress: {profile.counts.in_progress}
          </Badge>
          <Badge variant="outline">
            Not started: {profile.counts.not_started}
          </Badge>
          {profile.counts.insufficient_evidence > 0 && (
            <Badge variant="outline">
              Awaiting check: {profile.counts.insufficient_evidence}
            </Badge>
          )}
        </div>

        {profile.dailyPlan.length === 0 ? (
          <div className="flex flex-col items-start justify-between gap-3 rounded-lg border bg-muted/20 p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {profile.isEmpty
                  ? 'No published lessons available yet'
                  : 'You are all caught up for today!'}
              </p>
              <p className="text-xs text-muted-foreground">
                {profile.isEmpty
                  ? 'Enroll in a course or wait for your instructor to publish lessons to build your study plan.'
                  : 'All active study and revision items for your current goal are complete or snoozed.'}
              </p>
            </div>
            {initialPreferences.dismissedIds.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleResetDismissed}
                disabled={isPending}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Restore Dismissed
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Recommended today ({profile.dailyPlan.length} item
                {profile.dailyPlan.length === 1 ? '' : 's'})
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                Est. {profile.totalPlannedMinutes} min
              </span>
            </div>

            <div className="divide-y rounded-lg border">
              {profile.dailyPlan.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 text-primary" />
                      <span className="text-sm font-medium text-foreground">{rec.title}</span>
                      <Badge variant="outline" className="text-[10px]">
                        ~{rec.estimatedMinutes} min
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{rec.reason}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={rec.href}
                      className={buttonVariants({ size: 'sm', variant: 'outline' })}
                    >
                      Open <ArrowRight className="ml-1 h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={`/dashboard/student/ai-assistant?courseId=${rec.courseId}&prompt=${encodeURIComponent(rec.aristotlePrompt)}`}
                      className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                      title="Ask Aristotle AI Tutor"
                    >
                      <Bot className="mr-1 h-3.5 w-3.5" />
                      Aristotle
                    </Link>
                    {rec.type === 'spaced_revision' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => handleCompleteRevision(rec.id)}
                        title="Mark revision complete"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isPending}
                      onClick={() => handleSnooze(rec.id)}
                      title="Reschedule for tomorrow"
                    >
                      <Clock className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isPending}
                      onClick={() => handleDismiss(rec.id)}
                      title="Dismiss recommendation"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
