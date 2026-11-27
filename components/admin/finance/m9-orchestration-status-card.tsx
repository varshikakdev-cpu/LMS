import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'

export interface M9FinanceSummary {
  razorpaySandboxConfigured: boolean
  simulatedOrderCount: number
  sandboxOrderCount: number
  liveOrderCount: number
  verifiedSellersCount: number
}

export function M9OrchestrationStatusCard({ summary }: { summary: M9FinanceSummary }) {
  return (
    <Card data-testid="m9-finance-orchestration-card">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Payment Gateway &amp; Ledger Environment</CardTitle>
            <CardDescription>
              Strict separation between SIMULATED, SANDBOX, and LIVE payment orchestration.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary" data-testid="m9-env-badge-simulated">
              SIMULATED ({summary.simulatedOrderCount})
            </Badge>
            <Badge variant="outline" data-testid="m9-env-badge-sandbox">
              SANDBOX ({summary.sandboxOrderCount})
            </Badge>
            <Badge variant="destructive" data-testid="m9-env-badge-live">
              LIVE ({summary.liveOrderCount})
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Razorpay Gateway + Route</p>
          <p className="mt-1 text-sm font-medium">
            {summary.razorpaySandboxConfigured
              ? 'Sandbox Credentials Configured'
              : 'Sandbox Not Configured (Fail-Closed)'}
          </p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Verified Seller Onboarding Profiles</p>
          <p className="mt-1 text-sm font-medium tabular-nums">{summary.verifiedSellersCount}</p>
        </div>
      </CardContent>
    </Card>
  )
}
