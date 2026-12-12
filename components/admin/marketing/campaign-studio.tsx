'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Copy, Sparkles, Megaphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  generateAcademyLaunchPlan,
  generateCampaignDraft,
  type CampaignChannel,
} from '@/app/actions/admin/marketing-ai'

export function CampaignStudio({ schoolName }: { schoolName: string }) {
  const [isPending, startTransition] = useTransition()

  const [channel, setChannel] = useState<CampaignChannel>('whatsapp')
  const [topic, setTopic] = useState('')
  const [offer, setOffer] = useState('')
  const [draftSubject, setDraftSubject] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [draftAiPowered, setDraftAiPowered] = useState(false)

  const [planTopic, setPlanTopic] = useState('')
  const [planAudience, setPlanAudience] = useState('College students')
  const [planDays, setPlanDays] = useState('30')
  const [planPrice, setPlanPrice] = useState('2999')
  const [planOutput, setPlanOutput] = useState('')
  const [planAiPowered, setPlanAiPowered] = useState(false)

  const handleDraft = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await generateCampaignDraft({ channel, topic, offer })
      if (!res.ok) {
        toast.error(res.error || 'Could not generate draft')
        return
      }
      setDraftSubject(res.subject || '')
      setDraftBody(res.body)
      setDraftAiPowered(res.aiPowered)
      toast.success(res.aiPowered ? 'AI draft ready for review' : 'Template draft ready for review')
    })
  }

  const handlePlan = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await generateAcademyLaunchPlan({
        topic: planTopic,
        audience: planAudience,
        durationDays: Number(planDays),
        priceInr: Number(planPrice),
      })
      if (!res.ok) {
        toast.error(res.error || 'Could not generate launch plan')
        return
      }
      setPlanOutput(res.plan)
      setPlanAiPowered(res.aiPowered)
      toast.success(res.aiPowered ? 'AI launch blueprint ready' : 'Launch blueprint ready')
    })
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Copied to clipboard')
    } catch {
      toast.error('Failed to copy')
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="h-4 w-4 text-primary" />
            Consent-Based Campaign Copy Studio
          </CardTitle>
          <CardDescription>
            Draft WhatsApp, Instagram, or Email announcements for {schoolName}. Nothing is sent automatically without your review.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleDraft} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="camp-channel">Channel</Label>
                <select
                  id="camp-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as CampaignChannel)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="whatsapp">WhatsApp (Opt-in)</option>
                  <option value="instagram">Instagram Caption</option>
                  <option value="email">Email Newsletter</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="camp-offer">Price / Offer (optional)</Label>
                <Input
                  id="camp-offer"
                  value={offer}
                  onChange={(e) => setOffer(e.target.value)}
                  placeholder="₹2,999 — New Batch"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="camp-topic">Course / Campaign Topic</Label>
              <Input
                id="camp-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="30-Day Python Programming Bootcamp"
                required
              />
            </div>
            <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
              Generate Draft for Review
            </Button>
          </form>

          {draftBody && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <Badge variant={draftAiPowered ? 'default' : 'secondary'}>
                  {draftAiPowered ? 'AI Generated' : 'Template Fallback'}
                </Badge>
              </div>
              {draftSubject && (
                <div className="text-xs font-semibold text-foreground">Subject: {draftSubject}</div>
              )}
              <Textarea value={draftBody} onChange={(e) => setDraftBody(e.target.value)} rows={5} className="text-xs" />
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => copyText(draftSubject ? `Subject: ${draftSubject}\n\n${draftBody}` : draftBody)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Approved Draft
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            AI Academy Setup Planner
          </CardTitle>
          <CardDescription>
            Generate an approval-ready curriculum, pricing, and onboarding checklist for a new program.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handlePlan} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="plan-topic">Program Topic</Label>
              <Input
                id="plan-topic"
                value={planTopic}
                onChange={(e) => setPlanTopic(e.target.value)}
                placeholder="Python Programming Academy"
                required
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="plan-audience">Audience</Label>
                <Input
                  id="plan-audience"
                  value={planAudience}
                  onChange={(e) => setPlanAudience(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="plan-days">Duration (days)</Label>
                <Input
                  id="plan-days"
                  type="number"
                  value={planDays}
                  onChange={(e) => setPlanDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="plan-price">Fee (INR ₹)</Label>
                <Input
                  id="plan-price"
                  type="number"
                  value={planPrice}
                  onChange={(e) => setPlanPrice(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
              Generate Launch Plan
            </Button>
          </form>

          {planOutput && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <Badge variant={planAiPowered ? 'default' : 'secondary'}>
                  {planAiPowered ? 'AI Generated' : 'Template Fallback'}
                </Badge>
              </div>
              <Textarea value={planOutput} onChange={(e) => setPlanOutput(e.target.value)} rows={7} className="font-mono text-xs" />
              <div className="flex justify-end">
                <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => copyText(planOutput)}>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Blueprint
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
