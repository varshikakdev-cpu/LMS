'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Send,
  ArrowRight,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  BadgeCheck,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import {
  submitCourseForMarketplaceAction as submitCourseForMarketplace,
  withdrawMarketplaceListingAction as withdrawMarketplaceListing,
} from '@/app/actions/marketplace-publishing'
import type {
  MarketplaceListing,
  MarketplaceQualityChecklist,
  MarketplaceReviewSnapshot,
  MarketplaceModerationAuditLog,
} from '@/lib/marketplace/types'

interface InstructorPublishingDeskProps {
  courseId: number
  tenantId: string
  userId: string
  courseTitle: string
  initialListing: MarketplaceListing | null
  checklist: MarketplaceQualityChecklist
  initialSnapshots: MarketplaceReviewSnapshot[]
  initialAuditLogs: MarketplaceModerationAuditLog[]
}

const STATUS_CONFIG: Record<
  string,
  { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive'; description: string }
> = {
  draft: {
    label: 'Draft',
    variant: 'secondary',
    description: 'This listing is not yet visible to the public or submitted for review.',
  },
  submitted: {
    label: 'Submitted for Review',
    variant: 'default',
    description: 'Your course has been submitted and is waiting in the platform moderation queue.',
  },
  pending_review: {
    label: 'Submitted for Review',
    variant: 'default',
    description: 'Your course has been submitted and is waiting in the platform moderation queue.',
  },
  under_review: {
    label: 'Under Active Review',
    variant: 'default',
    description: 'A platform moderator has claimed your course and is currently verifying content.',
  },
  changes_requested: {
    label: 'Changes Requested',
    variant: 'outline',
    description: 'The editorial board requested specific revisions before approval.',
  },
  approved: {
    label: 'Approved & Live',
    variant: 'default',
    description: 'Your course is approved and actively listed in the global marketplace.',
  },
  rejected: {
    label: 'Submission Rejected',
    variant: 'destructive',
    description: 'The course did not meet publication criteria. Review feedback below.',
  },
  suspended: {
    label: 'Suspended',
    variant: 'destructive',
    description: 'This listing was suspended from public discovery by platform administration.',
  },
  withdrawn: {
    label: 'Withdrawn',
    variant: 'secondary',
    description: 'You voluntarily withdrew this course from marketplace distribution.',
  },
  revision_pending: {
    label: 'Revision Under Review',
    variant: 'outline',
    description: 'A revised version has been submitted; your previously approved listing remains live.',
  },
}

export function InstructorPublishingDesk({
  courseId,
  tenantId,
  userId,
  courseTitle,
  initialListing,
  checklist,
  initialSnapshots,
  initialAuditLogs,
}: InstructorPublishingDeskProps) {
  const [listing, setListing] = useState<MarketplaceListing | null>(initialListing)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isWithdrawing, setIsWithdrawing] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const currentStatus = listing?.status || 'draft'
  const statusInfo = STATUS_CONFIG[currentStatus] || STATUS_CONFIG.draft

  const handlePublishSubmit = async () => {
    setIsSubmitting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await submitCourseForMarketplace({
        courseId,
        tenantId,
        authorId: userId,
      })

      if (!res.success) {
        setErrorMsg(res.error || 'Failed to submit course.')
      } else if (res.listing) {
        setListing(res.listing)
        setSuccessMsg('Your course has been successfully submitted for platform editorial review.')
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected submission error.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleWithdraw = async () => {
    if (!confirm('Are you sure you want to withdraw this course from the public marketplace?')) {
      return
    }

    setIsWithdrawing(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await withdrawMarketplaceListing(courseId, tenantId, userId)
      if (!res.success) {
        setErrorMsg(res.error || 'Failed to withdraw listing.')
      } else {
        setListing(prev => (prev ? { ...prev, status: 'withdrawn', is_published: false } : null))
        setSuccessMsg('The listing has been withdrawn from the public marketplace.')
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to withdraw.')
    } finally {
      setIsWithdrawing(false)
    }
  }

  return (
    <div className="space-y-8 max-w-5xl mx-auto py-4">
      {/* Top Banner / Status Overview */}
      <Card className="border-border shadow-sm">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Badge variant={statusInfo.variant} className="text-xs px-2.5 py-0.5 font-semibold">
                {statusInfo.label}
              </Badge>
              {listing?.version && (
                <span className="text-xs text-muted-foreground font-mono">v{listing.version}</span>
              )}
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight">{courseTitle}</CardTitle>
            <CardDescription className="mt-1 text-sm">{statusInfo.description}</CardDescription>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {listing?.status === 'approved' && (
              <Link
                href={`/courses/${listing.slug}`}
                target="_blank"
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1.5')}
              >
                View in Marketplace
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}

            {(currentStatus === 'submitted' || currentStatus === 'under_review' || currentStatus === 'approved') && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleWithdraw}
                disabled={isWithdrawing}
                className="text-destructive hover:bg-destructive/10"
              >
                Withdraw Listing
              </Button>
            )}
          </div>
        </CardHeader>

        {/* Feedback or Notes Alert */}
        {listing?.moderator_notes && (currentStatus === 'changes_requested' || currentStatus === 'suspended') && (
          <div className="mx-6 mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-semibold text-sm">Moderator Feedback</h4>
                <p className="text-sm leading-relaxed">{listing.moderator_notes}</p>
                {listing.last_moderated_at && (
                  <p className="text-xs text-muted-foreground pt-1">
                    Recorded {new Date(listing.last_moderated_at).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {listing?.rejection_reason && currentStatus === 'rejected' && (
          <div className="mx-6 mb-6 p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive">
            <div className="flex items-start gap-3">
              <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-semibold text-sm">Rejection Reason</h4>
                <p className="text-sm leading-relaxed">{listing.rejection_reason}</p>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mx-6 mb-6 p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-sm flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="mx-6 mb-6 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {successMsg}
          </div>
        )}
      </Card>

      {/* Quality Checklist & Readiness */}
      <Card className="border-border shadow-sm">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <BadgeCheck className="w-5 h-5 text-primary" />
                Marketplace Quality & Publication Checklist
              </CardTitle>
              <CardDescription className="mt-1">
                Courses distributed on the public marketplace must meet strict institutional standards.
              </CardDescription>
            </div>
            <div className="text-right">
              <span className="text-2xl font-bold font-mono">{checklist.score}%</span>
              <p className="text-xs text-muted-foreground">Readiness Score</p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {checklist.items.map(item => (
            <div
              key={item.id}
              className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 ${
                item.passed
                  ? 'border-emerald-500/20 bg-emerald-500/5'
                  : item.required
                  ? 'border-destructive/30 bg-destructive/5'
                  : 'border-border bg-muted/20'
              }`}
            >
              <div className="flex items-start gap-3">
                {item.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : item.required ? (
                  <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{item.label}</span>
                    {item.required ? (
                      <span className="text-[10px] font-semibold text-destructive uppercase tracking-wider">Required</span>
                    ) : (
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Recommended</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                  {item.details && (
                    <p className="text-xs font-mono text-foreground/80 mt-1">{item.details}</p>
                  )}
                </div>
              </div>

              {!item.passed && (
                <Link
                  href={`/dashboard/teacher/courses/${courseId}/settings`}
                  className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'shrink-0 text-xs gap-1')}
                >
                  Fix <ArrowRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          ))}
        </CardContent>

        <CardFooter className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t pt-5">
          <p className="text-xs text-muted-foreground">
            {checklist.allRequiredPassed
              ? 'All required publication criteria are satisfied.'
              : 'Please resolve all required checklist items before submitting for review.'}
          </p>

          <Button
            size="default"
            onClick={handlePublishSubmit}
            disabled={!checklist.allRequiredPassed || isSubmitting || currentStatus === 'submitted' || currentStatus === 'under_review'}
            className="gap-2 font-semibold shadow-sm w-full sm:w-auto"
          >
            <Send className="w-4 h-4" />
            {currentStatus === 'draft' || currentStatus === 'withdrawn'
              ? 'Submit to Marketplace'
              : currentStatus === 'changes_requested' || currentStatus === 'rejected'
              ? 'Resubmit Revised Course'
              : currentStatus === 'approved'
              ? 'Submit New Revision'
              : 'Submitted for Review'}
          </Button>
        </CardFooter>
      </Card>

      {/* Decision History & Snapshots Accordion */}
      {(initialSnapshots.length > 0 || initialAuditLogs.length > 0) && (
        <Card className="border-border shadow-sm">
          <CardHeader
            className="cursor-pointer select-none flex flex-row items-center justify-between py-4"
            onClick={() => setShowHistory(prev => !prev)}
          >
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-muted-foreground" />
              <CardTitle className="text-base font-semibold">
                Governance Decision History ({initialSnapshots.length} snapshot{initialSnapshots.length !== 1 ? 's' : ''})
              </CardTitle>
            </div>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
              {showHistory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </Button>
          </CardHeader>

          {showHistory && (
            <CardContent className="space-y-4 pt-0">
              <div className="space-y-3">
                {initialSnapshots.map(snap => (
                  <div key={snap.snapshot_id} className="p-3.5 rounded-xl border border-border bg-muted/10 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          Rev #{snap.revision_number}
                        </Badge>
                        <span className="font-semibold capitalize text-foreground">{snap.decision.replace('_', ' ')}</span>
                      </div>
                      <span className="text-muted-foreground">
                        {new Date(snap.created_at).toLocaleString()}
                      </span>
                    </div>
                    {snap.decision_notes && (
                      <p className="text-muted-foreground italic pl-2 border-l-2 border-border mt-1">
                        &ldquo;{snap.decision_notes}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          )}
        </Card>
      )}
    </div>
  )
}
