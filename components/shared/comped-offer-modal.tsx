'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import confetti from 'canvas-confetti'
import {
  IconAward,
  IconCalendar,
  IconCheck,
  IconCrown,
  IconGift,
  IconMessage,
  IconPalette,
  IconPlus,
  IconSparkles,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { dismissCompedOfferPopup } from '@/app/actions/admin/billing-offer'
import type { CompedOfferNotice } from '@/lib/billing/comped-offer-notice'

interface Props {
  notice: CompedOfferNotice
  formattedExpiryDate: string | null
}

function storageKey(notice: CompedOfferNotice): string {
  return `comped_offer_seen:${notice.tenantId}:${notice.compedAt ?? 'active'}`
}

export function CompedOfferModal({ notice, formattedExpiryDate }: Props) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [, startTransition] = useTransition()

  useEffect(() => {
    try {
      if (window.localStorage.getItem(storageKey(notice)) === '1') {
        return
      }
    } catch {
      // Ignore storage failures
    }

    setOpen(true)

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    if (!prefersReducedMotion) {
      const timer = window.setTimeout(() => {
        confetti({
          particleCount: 75,
          spread: 75,
          origin: { y: 0.55 },
        })
      }, 150)
      return () => window.clearTimeout(timer)
    }
  }, [notice])

  function acknowledge(navigateTo?: string) {
    try {
      window.localStorage.setItem(storageKey(notice), '1')
    } catch {
      // Ignore storage failures
    }
    setOpen(false)
    startTransition(async () => {
      await dismissCompedOfferPopup()
      if (navigateTo) {
        router.push(navigateTo)
      }
    })
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      acknowledge()
    }
  }

  const isInternal = notice.billingMode === 'internal'

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-lg overflow-hidden border-primary/25 p-0 shadow-2xl sm:rounded-2xl"
        data-testid="comped-offer-modal"
      >
        {/* Decorative celebratory header */}
        <div className="relative overflow-hidden border-b border-border/60 bg-gradient-to-br from-primary/20 via-primary/10 to-background px-6 pt-8 pb-6 text-center">
          <div
            className="pointer-events-none absolute -top-14 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full bg-primary/20 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col items-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25 ring-4 ring-primary/15">
              {isInternal ? (
                <IconCrown className="h-7 w-7" aria-hidden="true" />
              ) : (
                <IconGift className="h-7 w-7" aria-hidden="true" />
              )}
            </div>

            <Badge
              variant="secondary"
              className="mb-2.5 gap-1.5 border border-primary/25 bg-primary/15 px-3 py-1 text-[11px] font-semibold tracking-wider text-primary uppercase"
            >
              <IconSparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {isInternal ? 'Internal Platform Access' : 'Complimentary Partner Offer'}
            </Badge>

            <DialogTitle className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Congratulations, {notice.tenantName}!
            </DialogTitle>
            <DialogDescription className="mt-1.5 max-w-md text-sm text-muted-foreground">
              Your organization has been unlocked on the{' '}
              <span className="font-semibold text-foreground">{notice.planName}</span> plan with full access.
            </DialogDescription>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 px-6 py-5">
          {/* Price / Offer Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <IconAward className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">{notice.planName} Plan</p>
                <p className="text-xs text-muted-foreground">
                  {notice.feePercent === 0
                    ? '0% platform fee on student sales'
                    : `${notice.feePercent}% platform fee on student sales`}
                </p>
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              {notice.monthlyValueUsd !== null && (
                <span className="text-xs font-medium text-muted-foreground line-through">
                  ${notice.monthlyValueUsd}/mo
                </span>
              )}
              <span className="rounded-full bg-primary px-3 py-0.5 text-xs font-bold tracking-wide text-primary-foreground uppercase">
                Free
              </span>
            </div>
          </div>

          {/* Super Admin's Reason / Offer Note */}
          {notice.reason && (
            <div
              className="rounded-xl border border-border bg-muted/40 p-3.5"
              data-testid="comped-offer-reason"
            >
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-primary">
                <IconMessage className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Note from Platform Team</span>
              </div>
              <p className="text-sm leading-relaxed text-foreground">{notice.reason}</p>
            </div>
          )}

          {/* Capacity & Validity Badges */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
              <IconCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="font-medium text-foreground">
                {notice.maxCourses === null ? 'Unlimited courses' : `Up to ${notice.maxCourses} courses`}
              </span>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
              <IconCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="font-medium text-foreground">
                {notice.maxStudents === null ? 'Unlimited students' : `Up to ${notice.maxStudents} students`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
            <IconCalendar className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            {formattedExpiryDate ? (
              <span>
                Valid until <strong className="text-foreground">{formattedExpiryDate}</strong>
                {notice.daysRemaining !== null ? ` (${notice.daysRemaining} days remaining)` : ''}
              </span>
            ) : (
              <span>
                <strong className="text-foreground">Ongoing complimentary access</strong> — no expiry date
              </span>
            )}
          </div>

          {/* Unlocked features checklist */}
          {notice.unlockedFeatures.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Features Unlocked
              </p>
              <div className="flex flex-wrap gap-1.5">
                {notice.unlockedFeatures.map((label) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground"
                  >
                    <IconCheck className="h-3 w-3 text-primary" aria-hidden="true" />
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col gap-2.5 pt-2">
            <Button
              size="lg"
              className="w-full font-semibold"
              onClick={() => acknowledge()}
              data-testid="comped-offer-accept"
            >
              Accept Offer &amp; Start Building
            </Button>

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => acknowledge('/dashboard/admin/courses/new')}
              >
                <IconPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Create a Course
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => acknowledge('/dashboard/admin/appearance')}
              >
                <IconPalette className="h-3.5 w-3.5" aria-hidden="true" />
                Customize Theme
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
