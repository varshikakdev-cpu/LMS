'use client'

import React from 'react'
import { Users, AlertTriangle, CheckCircle2, UserCheck, Mail } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import type { InstitutionSeatUtilization } from '@/lib/institution/types'

interface SeatUtilizationWidgetProps {
  seats: InstitutionSeatUtilization
  className?: string
}

export function SeatUtilizationWidget({ seats, className }: SeatUtilizationWidgetProps) {
  const {
    activeSeats,
    invitedSeats,
    seatQuota,
    availableSeats,
    utilizationPercent,
    isNearLimit,
    isAtLimit,
  } = seats

  // Determine progress color
  let progressColor = 'bg-primary'
  let badgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' = 'secondary'
  let statusText = 'Normal'

  if (isAtLimit) {
    progressColor = 'bg-destructive'
    badgeVariant = 'destructive'
    statusText = 'Quota Full'
  } else if (isNearLimit) {
    progressColor = 'bg-amber-500'
    badgeVariant = 'destructive'
    statusText = 'Near Limit'
  } else if (utilizationPercent >= 75) {
    progressColor = 'bg-amber-400'
    badgeVariant = 'secondary'
    statusText = 'Elevated'
  } else {
    badgeVariant = 'outline'
    statusText = 'Healthy'
  }

  return (
    <Card className={className} data-testid="seat-utilization-widget">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="space-y-1">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            Institutional Seat Allocation
          </CardTitle>
          <CardDescription className="text-xs">
            {activeSeats + invitedSeats} of {seatQuota} seats allocated ({utilizationPercent}%)
          </CardDescription>
        </div>
        <Badge variant={badgeVariant} className="text-xs font-medium">
          {statusText}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4 pt-2">
        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className={`h-full transition-all duration-300 ${progressColor}`}
              style={{ width: `${Math.min(100, utilizationPercent)}%` }}
              role="progressbar"
              aria-valuenow={utilizationPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>

        {/* Breakdown Stats */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="rounded-lg border bg-card p-2">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
              <span>Active</span>
            </div>
            <p className="font-semibold text-sm" data-testid="active-seats-count">{activeSeats}</p>
          </div>

          <div className="rounded-lg border bg-card p-2">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <Mail className="h-3.5 w-3.5 text-blue-500" />
              <span>Pending</span>
            </div>
            <p className="font-semibold text-sm" data-testid="invited-seats-count">{invitedSeats}</p>
          </div>

          <div className="rounded-lg border bg-card p-2">
            <div className="flex items-center justify-center gap-1 text-muted-foreground mb-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Available</span>
            </div>
            <p className="font-semibold text-sm" data-testid="available-seats-count">{availableSeats}</p>
          </div>
        </div>

        {/* Warning Alert if near or at limit */}
        {isAtLimit ? (
          <div className="flex items-center gap-2 rounded-md bg-destructive/10 p-2.5 text-xs text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Seat limit reached. New invitations and member joins are blocked.</span>
          </div>
        ) : isNearLimit ? (
          <div className="flex items-center gap-2 rounded-md bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Institution has used &ge;90% of configured seat capacity.</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
