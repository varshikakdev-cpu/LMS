'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { IconUsers, IconUserPlus, IconTicket, IconAlertTriangle } from '@tabler/icons-react'

interface SeatUtilizationCardProps {
  seatQuota: number
  activeSeats: number
  invitedSeats: number
  availableSeats: number
  utilizationPercent: number
}

export function SeatUtilizationCard({
  seatQuota,
  activeSeats,
  invitedSeats,
  availableSeats,
  utilizationPercent,
}: SeatUtilizationCardProps) {
  const isNearCapacity = utilizationPercent >= 90
  const isAtCapacity = availableSeats <= 0

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <IconTicket className="h-5 w-5 text-primary" />
            Institutional Seat Allocation & Utilization
          </CardTitle>
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
              isAtCapacity
                ? 'bg-destructive/10 text-destructive border border-destructive/20'
                : isNearCapacity
                ? 'bg-warning/10 text-warning border border-warning/20'
                : 'bg-success/10 text-success border border-success/20'
            }`}
          >
            {isAtCapacity ? 'Capacity Reached' : `${availableSeats} Seats Available`}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Progress Bar */}
        <div>
          <div className="flex justify-between text-xs text-muted-foreground mb-1.5 font-medium">
            <span>Utilization: {utilizationPercent}%</span>
            <span>
              {activeSeats + invitedSeats} / {seatQuota} Seats
            </span>
          </div>
          <div className="w-full bg-secondary h-2.5 rounded-full overflow-hidden flex">
            <div
              className="bg-primary h-full transition-all duration-300"
              style={{ width: `${Math.min(100, (activeSeats / seatQuota) * 100)}%` }}
              title={`Active members: ${activeSeats}`}
            />
            <div
              className="bg-warning/70 h-full transition-all duration-300"
              style={{ width: `${Math.min(100 - (activeSeats / seatQuota) * 100, (invitedSeats / seatQuota) * 100)}%` }}
              title={`Pending invitations: ${invitedSeats}`}
            />
          </div>
        </div>

        {/* Metric Badges */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="bg-secondary/40 rounded-lg p-2.5 text-center border border-border/50">
            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground mb-1">
              <IconUsers className="h-3.5 w-3.5 text-primary" />
              <span>Active</span>
            </div>
            <div className="text-lg font-bold text-foreground">{activeSeats}</div>
          </div>

          <div className="bg-secondary/40 rounded-lg p-2.5 text-center border border-border/50">
            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground mb-1">
              <IconUserPlus className="h-3.5 w-3.5 text-warning" />
              <span>Pending</span>
            </div>
            <div className="text-lg font-bold text-foreground">{invitedSeats}</div>
          </div>

          <div className="bg-secondary/40 rounded-lg p-2.5 text-center border border-border/50">
            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground mb-1">
              <IconTicket className="h-3.5 w-3.5 text-success" />
              <span>Quota</span>
            </div>
            <div className="text-lg font-bold text-foreground">{seatQuota}</div>
          </div>
        </div>

        {isNearCapacity && (
          <div className="flex items-start gap-2 p-2.5 bg-warning/10 border border-warning/20 rounded-md text-xs text-warning">
            <IconAlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Institution has utilized over 90% of allocated seat capacity. Additional roster imports requiring new seats
              must not exceed {availableSeats} seat(s).
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
