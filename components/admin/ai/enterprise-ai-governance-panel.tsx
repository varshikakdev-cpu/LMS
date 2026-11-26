'use client'

import { useState, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  ARISTOTLE_MODES,
  type AristotleLearningMode,
} from '@/lib/ai/aristotle-modes'
import {
  toggleEmergencyAiStop,
  updateTenantAiGovernancePolicy,
  type GovernanceSnapshot,
} from '@/app/actions/admin/ai-governance'
import {
  IconShieldCheck,
  IconAlertOctagon,
  IconDownload,
} from '@tabler/icons-react'

function formatMicroUsd(microUsd: number): string {
  const dollars = microUsd / 1_000_000
  return `$${dollars.toFixed(dollars > 0 && dollars < 0.01 ? 4 : 2)}`
}

function csvSafeCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}

export function EnterpriseAiGovernancePanel({
  snapshot,
}: {
  snapshot: GovernanceSnapshot
}) {
  const t = useTranslations('aiGovernance')
  const [isPending, startTransition] = useTransition()

  const [aiTutorEnabled, setAiTutorEnabled] = useState(snapshot.policy.aiTutorEnabled)
  const [emergencyStop, setEmergencyStop] = useState(snapshot.policy.emergencyStop)
  const [allowedModes, setAllowedModes] = useState<AristotleLearningMode[]>(
    snapshot.policy.allowedModes
  )
  const [academicIntegrityMode, setAcademicIntegrityMode] = useState<'strict' | 'standard'>(
    snapshot.policy.academicIntegrityMode
  )
  const [minorSafeMode, setMinorSafeMode] = useState(snapshot.policy.minorSafeMode)
  const [retentionPolicy, setRetentionPolicy] = useState<'ephemeral_until_approved' | 'session_only'>(
    snapshot.policy.retentionPolicy === 'session_only'
      ? 'session_only'
      : 'ephemeral_until_approved'
  )

  const [userDailyUsd, setUserDailyUsd] = useState(
    (snapshot.budget.perUserDailyCapMicroUsd / 1_000_000).toFixed(2)
  )
  const [userMonthlyUsd, setUserMonthlyUsd] = useState(
    (snapshot.policy.perUserMonthlyCapMicroUsd / 1_000_000).toFixed(2)
  )
  const [tenantDailyUsd, setTenantDailyUsd] = useState(
    (snapshot.budget.tenantDailyCapMicroUsd / 1_000_000).toFixed(2)
  )
  const [tenantMonthlyUsd, setTenantMonthlyUsd] = useState(
    (snapshot.budget.tenantMonthlyCapMicroUsd / 1_000_000).toFixed(2)
  )
  const [courseOverrideId, setCourseOverrideId] = useState('')
  const [courseOverrideEnabled, setCourseOverrideEnabled] = useState(true)

  const toggleMode = (mode: AristotleLearningMode) => {
    setAllowedModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    )
  }

  const handleEmergencyToggle = (next: boolean) => {
    setEmergencyStop(next)
    startTransition(async () => {
      const res = await toggleEmergencyAiStop(next)
      if (res.ok) {
        toast.success(next ? t('toast.emergencyEnabled') : t('toast.emergencyCleared'))
      } else {
        setEmergencyStop(!next)
        toast.error(t('toast.saveFailed'))
      }
    })
  }

  const handleSave = () => {
    startTransition(async () => {
      const parsedCourse = Number(courseOverrideId.trim())
      const res = await updateTenantAiGovernancePolicy({
        aiTutorEnabled,
        emergencyStop,
        allowedModes,
        allowedSourceTypes: ['lesson', 'exercise', 'study_guide'],
        academicIntegrityMode,
        minorSafeMode,
        retentionPolicy,
        perUserDailyCapMicroUsd: Math.max(0, Math.round(Number(userDailyUsd || 0) * 1_000_000)),
        perUserMonthlyCapMicroUsd: Math.max(0, Math.round(Number(userMonthlyUsd || 0) * 1_000_000)),
        tenantDailyCapMicroUsd: Math.max(0, Math.round(Number(tenantDailyUsd || 0) * 1_000_000)),
        tenantMonthlyCapMicroUsd: Math.max(0, Math.round(Number(tenantMonthlyUsd || 0) * 1_000_000)),
        ...(Number.isInteger(parsedCourse) && parsedCourse > 0
          ? { courseOverrideCourseId: parsedCourse, courseOverrideEnabled }
          : {}),
      })
      if (res.ok) {
        toast.success(t('toast.saved'))
      } else {
        toast.error(t('toast.saveFailed'))
      }
    })
  }

  return (
    <div className="space-y-6" data-testid="enterprise-ai-governance-panel">
      {/* Emergency Stop & Global Controls */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <IconShieldCheck className="h-5 w-5 text-primary" aria-hidden />
              <div>
                <CardTitle>{t('title')}</CardTitle>
                <CardDescription>{t('description')}</CardDescription>
              </div>
            </div>
            <Badge variant={emergencyStop ? 'destructive' : 'secondary'}>
              {emergencyStop ? t('status.emergencyStopped') : t('status.active')}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <IconAlertOctagon className="h-5 w-5 text-destructive shrink-0 mt-0.5" aria-hidden />
              <div>
                <Label htmlFor="emergency-stop-switch" className="text-sm font-semibold">
                  {t('controls.emergencyStop')}
                </Label>
                <p className="text-xs text-muted-foreground">{t('controls.emergencyStopDesc')}</p>
              </div>
            </div>
            <Switch
              id="emergency-stop-switch"
              data-testid="ai-emergency-stop-toggle"
              checked={emergencyStop}
              disabled={isPending}
              onCheckedChange={handleEmergencyToggle}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-4">
            <div>
              <Label htmlFor="ai-tutor-enabled-switch" className="text-sm font-medium">
                {t('controls.tutorEnabled')}
              </Label>
              <p className="text-xs text-muted-foreground">{t('controls.tutorEnabledDesc')}</p>
            </div>
            <Switch
              id="ai-tutor-enabled-switch"
              data-testid="ai-tutor-enabled-toggle"
              checked={aiTutorEnabled}
              disabled={isPending}
              onCheckedChange={setAiTutorEnabled}
            />
          </div>

          {/* 4 Learning Modes */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">{t('controls.allowedModes')}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {ARISTOTLE_MODES.map((mode) => {
                const enabled = allowedModes.includes(mode)
                return (
                  <div
                    key={mode}
                    className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                  >
                    <span className="text-sm">{t(`modes.${mode}`)}</span>
                    <Switch
                      data-testid={`gov-mode-${mode}`}
                      checked={enabled}
                      disabled={isPending}
                      onCheckedChange={() => toggleMode(mode)}
                    />
                  </div>
                )
              })}
            </div>
          </div>

          {/* Spending Caps (USD -> Micro-USD) */}
          <div className="space-y-3">
            <Label className="text-sm font-medium">{t('controls.budgetsTitle')}</Label>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="cap-user-daily" className="text-xs text-muted-foreground">
                  {t('controls.userDailyCap')}
                </Label>
                <Input
                  id="cap-user-daily"
                  data-testid="gov-cap-user-daily"
                  type="number"
                  min="0"
                  step="0.01"
                  value={userDailyUsd}
                  onChange={(e) => setUserDailyUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cap-user-monthly" className="text-xs text-muted-foreground">
                  {t('controls.userMonthlyCap')}
                </Label>
                <Input
                  id="cap-user-monthly"
                  data-testid="gov-cap-user-monthly"
                  type="number"
                  min="0"
                  step="0.01"
                  value={userMonthlyUsd}
                  onChange={(e) => setUserMonthlyUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cap-tenant-daily" className="text-xs text-muted-foreground">
                  {t('controls.tenantDailyCap')}
                </Label>
                <Input
                  id="cap-tenant-daily"
                  data-testid="gov-cap-tenant-daily"
                  type="number"
                  min="0"
                  step="0.01"
                  value={tenantDailyUsd}
                  onChange={(e) => setTenantDailyUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cap-tenant-monthly" className="text-xs text-muted-foreground">
                  {t('controls.tenantMonthlyCap')}
                </Label>
                <Input
                  id="cap-tenant-monthly"
                  data-testid="gov-cap-tenant-monthly"
                  type="number"
                  min="0"
                  step="0.01"
                  value={tenantMonthlyUsd}
                  onChange={(e) => setTenantMonthlyUsd(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Minor Safety, Academic Integrity & Retention */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <span className="text-xs font-medium">{t('controls.minorSafeMode')}</span>
              <Switch checked={minorSafeMode} onCheckedChange={setMinorSafeMode} />
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <span className="text-xs font-medium">{t('controls.strictIntegrity')}</span>
              <Switch
                checked={academicIntegrityMode === 'strict'}
                onCheckedChange={(v) => setAcademicIntegrityMode(v ? 'strict' : 'standard')}
              />
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <span className="text-xs font-medium">{t('controls.retentionLabel')}</span>
              <select
                className="rounded border border-border bg-background px-2 py-1 text-xs"
                value={retentionPolicy}
                onChange={(e) =>
                  setRetentionPolicy(
                    e.target.value === 'session_only'
                      ? 'session_only'
                      : 'ephemeral_until_approved'
                  )
                }
              >
                <option value="ephemeral_until_approved">{t('controls.retentionEphemeral')}</option>
                <option value="session_only">{t('controls.retentionSessionOnly')}</option>
              </select>
            </div>
          </div>

          {/* Course Override */}
          <div className="flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
            <div className="space-y-1">
              <Label htmlFor="course-override-id" className="text-xs text-muted-foreground">
                {t('controls.courseOverrideId')}
              </Label>
              <Input
                id="course-override-id"
                type="number"
                placeholder="2001"
                value={courseOverrideId}
                onChange={(e) => setCourseOverrideId(e.target.value)}
                className="w-36"
              />
            </div>
            <div className="flex items-center gap-2 pb-1.5">
              <Switch
                checked={courseOverrideEnabled}
                onCheckedChange={setCourseOverrideEnabled}
              />
              <span className="text-xs text-muted-foreground">
                {courseOverrideEnabled ? t('controls.courseEnabled') : t('controls.courseDisabled')}
              </span>
            </div>
            <div className="ml-auto">
              <Button
                type="button"
                data-testid="save-ai-governance-btn"
                disabled={isPending}
                onClick={handleSave}
              >
                {t('controls.savePolicy')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Governance Audit Log */}
      <Card>
        <CardHeader>
          <CardTitle>{t('audit.title')}</CardTitle>
          <CardDescription>{t('audit.description')}</CardDescription>
        </CardHeader>
        <CardContent>
          {snapshot.auditEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('audit.empty')}</p>
          ) : (
            <Table data-testid="ai-governance-audit-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('audit.action')}</TableHead>
                  <TableHead>{t('audit.resource')}</TableHead>
                  <TableHead>{t('audit.outcome')}</TableHead>
                  <TableHead>{t('audit.timestamp')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshot.auditEvents.slice(0, 10).map((evt) => (
                  <TableRow key={evt.id}>
                    <TableCell className="font-mono text-xs">{evt.action}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{evt.targetResource}</TableCell>
                    <TableCell>
                      <Badge variant={evt.outcome === 'denied' ? 'destructive' : 'secondary'}>
                        {evt.outcome}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(evt.createdAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function EnterpriseAiAnalyticsSection({
  snapshot,
}: {
  snapshot: GovernanceSnapshot
}) {
  const t = useTranslations('aiGovernance')
  const { analytics } = snapshot

  const handleExportCsv = () => {
    const header = ['Provider', 'Model', 'Category', 'Turns', 'MicroUSD'].map(csvSafeCell).join(',')
    const rows = analytics.providerBreakdown.map((p) =>
      [
        p.providerId,
        p.modelId,
        p.isSimulated ? 'Simulated' : 'Real Billed',
        p.count,
        p.microUsd,
      ]
        .map(csvSafeCell)
        .join(',')
    )
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `makt-ai-governance-${analytics.days}d.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Card data-testid="enterprise-ai-analytics-card">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{t('analytics.title')}</CardTitle>
            <CardDescription>{t('analytics.description')}</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={handleExportCsv} className="gap-1.5">
            <IconDownload className="h-4 w-4" />
            <span>{t('analytics.exportCsv')}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border p-3" data-testid="ai-analytics-real-spend">
            <p className="text-xs text-muted-foreground">{t('analytics.realSpend')}</p>
            <p className="text-xl font-semibold tabular-nums">
              {formatMicroUsd(analytics.realSettledMicroUsd)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t('analytics.realTurns', { count: analytics.realTurnCount })}
            </p>
          </div>
          <div className="rounded-lg border border-border p-3" data-testid="ai-analytics-simulated-spend">
            <p className="text-xs text-muted-foreground">{t('analytics.simulatedSpend')}</p>
            <p className="text-xl font-semibold tabular-nums">
              {formatMicroUsd(analytics.simulatedEstimatedMicroUsd)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t('analytics.simulatedTurns', { count: analytics.simulatedTurnCount })}
            </p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-xs text-muted-foreground">{t('analytics.activeLearners')}</p>
            <p className="text-xl font-semibold tabular-nums">{analytics.activeLearners}</p>
            <p className="text-[11px] text-muted-foreground">
              {t('analytics.sessions', { count: analytics.totalSessions })}
            </p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-xs text-muted-foreground">{t('analytics.deniedRequests')}</p>
            <p className="text-xl font-semibold tabular-nums">{analytics.deniedCount}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
