'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { saveOnboardingDripConfigAction } from '@/app/actions/admin/onboarding-drip'
import type { OnboardingDripConfig } from '@/lib/onboarding/drip-service'

export function OnboardingDripCard({
  initialConfig,
}: {
  initialConfig: OnboardingDripConfig
}) {
  const [isPending, startTransition] = useTransition()
  const [config, setConfig] = useState<OnboardingDripConfig>(initialConfig)

  const handleSave = () => {
    startTransition(async () => {
      const res = await saveOnboardingDripConfigAction(config)
      if (!res.ok) {
        toast.error(res.error || 'Could not save onboarding drip settings')
        return
      }
      toast.success('Cohort onboarding drip schedule saved')
    })
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <MailCheck className="h-4 w-4 text-primary" />
            Automated Cohort Onboarding Drip
          </CardTitle>
          <Badge variant={config.enabled ? 'default' : 'secondary'}>
            {config.enabled ? 'Enabled' : 'Paused'}
          </Badge>
        </div>
        <CardDescription>
          Send automated Day 0, Day 3, and Day 7 welcome and lesson-nudge emails to active cohort members. Respects opt-out suppression and never double-sends. Supports {'{{schoolName}}'} and {'{{studentName}}'}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
            className="h-4 w-4 rounded border-input"
          />
          Enable automated cohort onboarding emails
        </label>

        <div className="grid gap-4 md:grid-cols-3">
          {config.steps.map((step, idx) => (
            <div key={step.dayOffset} className="space-y-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Day {step.dayOffset}</span>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={step.enabled}
                    onChange={(e) => {
                      const next = [...config.steps]
                      next[idx] = { ...step, enabled: e.target.checked }
                      setConfig({ ...config, steps: next })
                    }}
                    className="h-3.5 w-3.5 rounded border-input"
                  />
                  Active
                </label>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input
                  value={step.subject}
                  onChange={(e) => {
                    const next = [...config.steps]
                    next[idx] = { ...step, subject: e.target.value }
                    setConfig({ ...config, steps: next })
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Message</Label>
                <Textarea
                  rows={4}
                  value={step.body}
                  onChange={(e) => {
                    const next = [...config.steps]
                    next[idx] = { ...step, body: e.target.value }
                    setConfig({ ...config, steps: next })
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <Button type="button" onClick={handleSave} disabled={isPending}>
            {isPending ? 'Saving...' : 'Save Drip Schedule'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
