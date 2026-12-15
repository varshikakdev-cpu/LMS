'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  IconAlertTriangle,
  IconChartDots3,
  IconCoin,
  IconFilter,
  IconSparkles,
  IconTrendingUp,
} from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { generateExecutiveBiBriefingAction } from '@/app/actions/admin/business-intelligence'
import type { EducationBiMetrics } from '@/lib/bi/education-bi'

export function BiExecutivePanel({ metrics }: { metrics: EducationBiMetrics }) {
  const [isPending, startTransition] = useTransition()
  const [briefing, setBriefing] = useState<string | null>(null)
  const [aiGenerated, setAiGenerated] = useState(false)
  const [fallbackReason, setFallbackReason] = useState<string | null>(null)

  const handleGenerateBriefing = () => {
    startTransition(async () => {
      const res = await generateExecutiveBiBriefingAction(metrics)
      if (!res.ok || !res.briefing) {
        toast.error(res.error || 'Could not generate executive BI briefing')
        return
      }
      setBriefing(res.briefing)
      setAiGenerated(Boolean(res.aiGenerated))
      setFallbackReason(res.fallbackReason ?? null)
    })
  }

  const netRevenueDisplay = `${metrics.funnel.currency.toUpperCase()} ${(metrics.funnel.netRevenueCents / 100).toFixed(2)}`

  return (
    <Card data-testid="admin-bi-executive-panel">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <IconChartDots3 className="size-4 text-primary" />
            Education Business Intelligence
          </CardTitle>
          <CardDescription>
            Admissions funnel, learner retention, course efficiency, and grounded executive insights.
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleGenerateBriefing}
          disabled={isPending}
          className="gap-1.5 self-start sm:self-auto"
        >
          <IconSparkles className="size-3.5" />
          {isPending ? 'Analyzing...' : 'Generate Executive Briefing'}
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border p-3.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Lead Conversion</span>
              <IconFilter className="size-3.5" />
            </div>
            <p className="mt-1 text-xl font-bold tabular-nums">
              {metrics.funnel.leadConversionRatePct}%
            </p>
            <p className="text-xs text-muted-foreground">
              {metrics.funnel.convertedLeads} / {metrics.funnel.totalLeads} enquiries
            </p>
          </div>

          <div className="rounded-lg border p-3.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Net Revenue</span>
              <IconCoin className="size-3.5" />
            </div>
            <p className="mt-1 text-xl font-bold tabular-nums">{netRevenueDisplay}</p>
            <p className="text-xs text-muted-foreground">
              {metrics.funnel.paidTransactionCount} paid transactions
            </p>
          </div>

          <div className="rounded-lg border p-3.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Completion Rate</span>
              <IconTrendingUp className="size-3.5" />
            </div>
            <p className="mt-1 text-xl font-bold tabular-nums">
              {metrics.retention.overallCompletionRatePct}%
            </p>
            <p className="text-xs text-muted-foreground">
              {metrics.retention.avgExamScorePct !== null
                ? `Avg exam ${metrics.retention.avgExamScorePct}%`
                : 'No graded exams yet'}
            </p>
          </div>

          <div className="rounded-lg border p-3.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Zero-Progress Learners</span>
              <IconAlertTriangle className="size-3.5" />
            </div>
            <p className="mt-1 text-xl font-bold tabular-nums">
              {metrics.retention.zeroProgressLearners}
            </p>
            <p className="text-xs text-muted-foreground">
              {metrics.retention.learnersWithProgress} of {metrics.retention.distinctActiveLearners} active started
            </p>
          </div>
        </div>

        {(metrics.topCourses.length > 0 || metrics.attentionCourses.length > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3.5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Top Performing Courses
              </p>
              {metrics.topCourses.length === 0 ? (
                <p className="text-xs text-muted-foreground">No active course enrollments yet.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {metrics.topCourses.map((c) => (
                    <li key={c.courseId} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {c.enrollments} enrolled · {c.completionRatePct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border p-3.5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Courses Needing Attention (&lt;50% Completion)
              </p>
              {metrics.attentionCourses.length === 0 ? (
                <p className="text-xs text-muted-foreground">All active courses are ≥50% completion or unstarted.</p>
              ) : (
                <ul className="space-y-1.5 text-sm">
                  {metrics.attentionCourses.map((c) => (
                    <li key={c.courseId} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {c.enrollments} enrolled · {c.completionRatePct}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {briefing && (
          <div className="rounded-lg border bg-muted/30 p-4 space-y-2" data-testid="admin-bi-briefing">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide">
                Executive Briefing
              </span>
              <Badge variant={aiGenerated ? 'default' : 'secondary'}>
                {aiGenerated ? 'AI Grounded Briefing' : 'Deterministic Summary'}
              </Badge>
            </div>
            {fallbackReason && (
              <p className="text-xs text-muted-foreground">{fallbackReason}</p>
            )}
            <div className="whitespace-pre-line text-sm leading-relaxed text-foreground">
              {briefing}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
