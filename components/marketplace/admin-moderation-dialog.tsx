'use client'

import { useState } from 'react'
import {
  CheckCircle2,
  XCircle,
  ShieldAlert,
  Building2,
  User,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { moderateMarketplaceListing, claimMarketplaceReview } from '@/lib/marketplace/listing-management'
import type { MarketplaceListing, ModerationAction } from '@/lib/marketplace/types'

interface AdminModerationDialogProps {
  listing: MarketplaceListing | null
  currentUserId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onActionComplete: () => void
}

export function AdminModerationDialog({
  listing,
  currentUserId,
  open,
  onOpenChange,
  onActionComplete,
}: AdminModerationDialogProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'checklist'>('overview')
  const [notes, setNotes] = useState('')
  const [allowSelfReview, setAllowSelfReview] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!listing) return null

  const isSelfReview = Boolean(listing.author_id && listing.author_id === currentUserId)

  const handleDecision = async (action: ModerationAction) => {
    // If action requires notes (reject, request_changes, suspend)
    if (['request_changes', 'reject', 'suspend'].includes(action) && !notes.trim()) {
      setErrorMsg('Editorial notes are required for this moderation action.')
      return
    }

    if (action === 'approve' && isSelfReview && !allowSelfReview) {
      setErrorMsg('Separation of duties: You must explicitly authorize this self-review exception.')
      return
    }

    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      const res = await moderateMarketplaceListing({
        listingId: listing.listing_id,
        action,
        superAdminId: currentUserId,
        notes: notes.trim() || null,
        expectedVersion: listing.version,
        allowSelfReview: isSelfReview && allowSelfReview,
      })

      if (!res.success) {
        setErrorMsg(res.error || 'Failed to execute moderation decision.')
      } else {
        onOpenChange(false)
        onActionComplete()
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected moderation error.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClaimReview = async () => {
    setIsSubmitting(true)
    setErrorMsg(null)

    try {
      const res = await claimMarketplaceReview(listing.listing_id, currentUserId)
      if (!res.success) {
        setErrorMsg(res.error || 'Failed to claim review.')
      } else {
        onActionComplete()
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected claim error.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <Badge variant="outline" className="text-xs uppercase font-mono">
              v{listing.version}
            </Badge>
            <Badge className="text-xs capitalize font-semibold">
              {listing.status.replace('_', ' ')}
            </Badge>
          </div>
          <DialogTitle className="text-xl font-bold tracking-tight">
            {listing.title}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-4 text-xs pt-1">
            <span className="flex items-center gap-1 font-medium text-foreground">
              <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
              {listing.publisher_name}
            </span>
            <span className="flex items-center gap-1 text-muted-foreground">
              <User className="w-3.5 h-3.5" />
              {listing.author_name}
            </span>
            <span className="text-muted-foreground">
              Level: <strong className="capitalize text-foreground">{listing.level.replace('_', ' ')}</strong>
            </span>
            <span className="text-muted-foreground">
              Price: <strong className="text-foreground">{listing.is_free ? 'Free' : `$${(listing.price_cents / 100).toFixed(2)}`}</strong>
            </span>
          </DialogDescription>
        </DialogHeader>

        {/* Claim Review CTA if pending */}
        {(listing.status === 'submitted' || listing.status === 'pending_review') && (
          <div className="p-3 bg-muted/40 rounded-xl border flex items-center justify-between gap-3">
            <div className="text-xs">
              <strong className="text-foreground">Unclaimed submission:</strong> Claiming moves this course to &quot;Under Review&quot;.
            </div>
            <Button size="sm" variant="outline" onClick={handleClaimReview} disabled={isSubmitting} className="text-xs h-7">
              Claim Review
            </Button>
          </div>
        )}

        {/* Self-Review Separation of Duties Warning */}
        {isSelfReview && (
          <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Separation of Duties Warning
            </div>
            <p className="leading-relaxed">
              You are listed as the author of this course. Standard governance requires platform moderation by an independent administrator.
            </p>
            <label className="flex items-center gap-2 pt-1 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={allowSelfReview}
                onChange={e => setAllowSelfReview(e.target.checked)}
                className="rounded border-amber-500 text-amber-600 focus:ring-amber-500"
              />
              <span>I acknowledge this exception and authorize self-review with audit trail.</span>
            </label>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={v => setActiveTab(v as 'overview' | 'checklist')} className="mt-2">
          <TabsList className="grid grid-cols-2">
            <TabsTrigger value="overview">Course Details & Preview</TabsTrigger>
            <TabsTrigger value="checklist">Quality & Governance</TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview" className="space-y-4 pt-2">
            {listing.thumbnail_url && (
              <div className="relative aspect-video w-full rounded-xl overflow-hidden border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={listing.thumbnail_url}
                  alt={listing.title}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Short Description / Hook
              </h4>
              <p className="text-sm text-foreground bg-muted/20 p-2.5 rounded-lg border">
                {listing.short_description || 'No short description provided.'}
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Comprehensive Description
              </h4>
              <div className="text-sm text-foreground bg-muted/20 p-3 rounded-lg border leading-relaxed max-h-48 overflow-y-auto">
                {listing.description || 'No description provided.'}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                Learning Objectives ({listing.learning_objectives?.length || 0})
              </h4>
              <ul className="space-y-1 text-xs">
                {(listing.learning_objectives || []).map((obj, i) => (
                  <li key={i} className="flex items-start gap-2 text-foreground">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>
          </TabsContent>

          {/* Checklist Tab */}
          <TabsContent value="checklist" className="space-y-3 pt-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border bg-muted/20 text-xs">
                <span className="text-muted-foreground">Published Lessons</span>
                <p className="text-base font-bold text-foreground mt-0.5">{listing.published_lesson_count}</p>
              </div>
              <div className="p-3 rounded-xl border bg-muted/20 text-xs">
                <span className="text-muted-foreground">Free Preview Lessons</span>
                <p className="text-base font-bold text-foreground mt-0.5">{listing.preview_lesson_count}</p>
              </div>
              <div className="p-3 rounded-xl border bg-muted/20 text-xs">
                <span className="text-muted-foreground">Category</span>
                <p className="text-sm font-semibold text-foreground mt-0.5">{listing.category_name || 'Unassigned'}</p>
              </div>
              <div className="p-3 rounded-xl border bg-muted/20 text-xs">
                <span className="text-muted-foreground">Quality Score</span>
                <p className="text-base font-bold text-foreground mt-0.5">
                  {listing.quality_score ? `${Math.round(listing.quality_score * 100)}%` : 'Evaluated'}
                </p>
              </div>
            </div>

            {listing.rejection_reason && (
              <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/5 text-destructive text-xs">
                <strong>Historical Rejection:</strong> {listing.rejection_reason}
              </div>
            )}

            {listing.moderator_notes && (
              <div className="p-3 rounded-xl border bg-muted/30 text-xs">
                <strong className="text-foreground">Moderator Notes:</strong> {listing.moderator_notes}
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Action Controls & Notes */}
        <div className="space-y-3 pt-2 border-t">
          <div>
            <Label htmlFor="moderation-notes" className="text-xs font-semibold">
              Editorial Feedback & Decision Notes
            </Label>
            <Textarea
              id="moderation-notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Provide feedback to the instructor (required for Request Changes, Reject, or Suspend)..."
              className="mt-1 text-xs resize-none"
              rows={3}
            />
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs flex items-center gap-1.5">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              {errorMsg}
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {listing.status === 'suspended' ? (
              <Button
                variant="default"
                size="sm"
                onClick={() => handleDecision('reinstate')}
                disabled={isSubmitting}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                Reinstate Listing
              </Button>
            ) : (
              <>
                {listing.status === 'approved' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDecision('suspend')}
                    disabled={isSubmitting}
                    className="text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
                  >
                    Suspend Listing
                  </Button>
                )}

                {listing.status !== 'approved' && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDecision('request_changes')}
                      disabled={isSubmitting}
                      className="text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
                    >
                      Request Changes
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleDecision('reject')}
                      disabled={isSubmitting}
                      className="text-destructive border-destructive/30 hover:bg-destructive/10"
                    >
                      Reject
                    </Button>

                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => handleDecision('approve')}
                      disabled={isSubmitting}
                      className="bg-emerald-600 hover:bg-emerald-700 font-semibold"
                    >
                      Approve & Publish
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
