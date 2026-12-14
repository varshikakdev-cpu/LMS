'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Copy, Sparkles, Megaphone, CheckCircle2, Send, Users, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  generateCampaignDraft,
  type CampaignChannel,
} from '@/app/actions/admin/marketing-ai'
import {
  executeApprovedAcademyBlueprint,
  proposeAcademyBlueprint,
  type AcademyBlueprint,
} from '@/app/actions/admin/academy-manager'
import {
  getCampaignAudienceAndLogs,
  sendApprovedEmailCampaign,
  type AudienceSegment,
  type CampaignAudienceSummary,
} from '@/app/actions/admin/campaign-delivery'

export function CampaignStudio({ schoolName }: { schoolName: string }) {
  const [isPending, startTransition] = useTransition()

  const [channel, setChannel] = useState<CampaignChannel>('whatsapp')
  const [topic, setTopic] = useState('')
  const [offer, setOffer] = useState('')
  const [draftSubject, setDraftSubject] = useState('')
  const [draftBody, setDraftBody] = useState('')
  const [draftAiPowered, setDraftAiPowered] = useState(false)
  const [segment, setSegment] = useState<AudienceSegment>('all_active_leads')
  const [audience, setAudience] = useState<CampaignAudienceSummary | null>(null)
  const [campaignIdemKey, setCampaignIdemKey] = useState('')

  const [planTopic, setPlanTopic] = useState('')
  const [planAudience, setPlanAudience] = useState('College students')
  const [planDays, setPlanDays] = useState('30')
  const [planPrice, setPlanPrice] = useState('2999')
  const [blueprint, setBlueprint] = useState<AcademyBlueprint | null>(null)
  const [planAiPowered, setPlanAiPowered] = useState(false)
  const [createdResult, setCreatedResult] = useState<{
    courseId: number
    productId?: number
    lessonCount: number
  } | null>(null)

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
      setCampaignIdemKey(`camp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      toast.success(res.aiPowered ? 'AI draft ready for review' : 'Template draft ready for review')
    })
  }

  const handleLoadAudience = () => {
    startTransition(async () => {
      const summary = await getCampaignAudienceAndLogs(
        segment,
        channel === 'whatsapp' ? draftBody : undefined,
      )
      setAudience(summary)
      toast.success(`Loaded ${summary.eligibleEmailCount} eligible recipients`)
    })
  }

  const handleSendEmailCampaign = () => {
    if (!draftSubject.trim() || !draftBody.trim()) {
      toast.error('Please provide both a subject and message body.')
      return
    }
    startTransition(async () => {
      const res = await sendApprovedEmailCampaign({
        segment,
        subject: draftSubject,
        body: draftBody,
        idempotencyKey: campaignIdemKey || `camp-${Date.now()}`,
      })
      if (!res.ok) {
        toast.error(res.error || 'Could not send email campaign')
        return
      }
      toast.success(
        `Campaign processed: ${res.acceptedCount ?? 0} accepted, ${res.failedCount ?? 0} failed`,
      )
      const updated = await getCampaignAudienceAndLogs(segment)
      setAudience(updated)
    })
  }

  const handleProposeBlueprint = (e: React.FormEvent) => {
    e.preventDefault()
    setCreatedResult(null)
    startTransition(async () => {
      const res = await proposeAcademyBlueprint({
        topic: planTopic,
        audience: planAudience,
        durationDays: Number(planDays),
        priceInr: Number(planPrice),
      })
      if (!res.ok || !res.blueprint) {
        toast.error(res.error || 'Could not generate blueprint')
        return
      }
      setBlueprint(res.blueprint)
      setPlanAiPowered(res.aiPowered)
      toast.success(res.aiPowered ? 'AI blueprint ready for your approval' : 'Template blueprint ready for review')
    })
  }

  const handleApproveAndCreate = () => {
    if (!blueprint) return
    startTransition(async () => {
      const res = await executeApprovedAcademyBlueprint(blueprint)
      if (!res.ok || !res.courseId) {
        toast.error(res.error || 'Could not create draft course')
        return
      }
      setCreatedResult({
        courseId: res.courseId,
        productId: res.productId,
        lessonCount: res.lessonCount ?? blueprint.lessons.length,
      })
      toast.success('Draft course & product created! Nothing was published automatically.')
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Audience segment"
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    value={segment}
                    onChange={(e) => setSegment(e.target.value as AudienceSegment)}
                  >
                    <option value="all_active_leads">All Active CRM Leads</option>
                    <option value="new_enquiries">New Enquiries Only</option>
                    <option value="interested_leads">Interested / Counselling Leads</option>
                    <option value="enrolled_students">Enrolled Students</option>
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={isPending}
                    onClick={handleLoadAudience}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Preview Audience
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => copyText(draftSubject ? `Subject: ${draftSubject}\n\n${draftBody}` : draftBody)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Draft
                  </Button>
                  {channel === 'email' && (
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5"
                      disabled={isPending || !audience?.mailerConfigured || (audience?.eligibleEmailCount ?? 0) === 0}
                      onClick={handleSendEmailCampaign}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Approve &amp; Send Email
                    </Button>
                  )}
                </div>
              </div>

              {audience && (
                <div className="space-y-2 rounded border bg-background p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Consented eligible: <strong>{audience.eligibleEmailCount}</strong> · No opt-in excluded:{' '}
                      <strong>{audience.consentMissingExcluded}</strong> · Unsubscribed:{' '}
                      <strong>{audience.unsubscribedExcluded}</strong>
                    </span>
                    <Badge variant={audience.mailerConfigured ? 'default' : 'secondary'}>
                      {audience.mailerConfigured ? `Mailer: ${audience.mailerFrom}` : 'Mailer not configured'}
                    </Badge>
                  </div>

                  {channel === 'whatsapp' && audience.whatsappLinks.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <p className="font-medium text-foreground">
                        WhatsApp Click-to-Chat Opt-In Links ({audience.whatsappLinks.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {audience.whatsappLinks.slice(0, 6).map((w, i) => (
                          <a
                            key={i}
                            href={w.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] hover:bg-muted"
                          >
                            {w.name} <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {audience.recentRuns.length > 0 && (
                    <div className="space-y-1 border-t pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-foreground">Recent Email Campaign Runs</p>
                        <span className="text-[11px] text-muted-foreground">
                          Webhook events: {audience.deliveryStats.delivered} delivered ·{' '}
                          {audience.deliveryStats.bounced} bounced ·{' '}
                          {audience.deliveryStats.complained} complained
                        </span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-muted-foreground">
                        {audience.recentRuns.slice(0, 3).map((r) => (
                          <li key={r.id}>
                            {r.subject} · {r.acceptedCount}/{r.recipientCount} provider accepted ({r.segment})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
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
            Step 1: Generate a structured blueprint. Step 2: Review and approve to create draft courses &amp; inactive pricing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleProposeBlueprint} className="space-y-3">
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
              Generate Blueprint
            </Button>
          </form>

          {blueprint && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant={planAiPowered ? 'default' : 'secondary'}>
                  {planAiPowered ? 'AI Generated' : 'Template Fallback'}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {blueprint.lessons.length} draft lessons · ₹{blueprint.priceInr.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="space-y-2">
                <Input
                  value={blueprint.courseTitle}
                  onChange={(e) => setBlueprint({ ...blueprint, courseTitle: e.target.value })}
                  aria-label="Course title"
                />
                <Textarea
                  value={blueprint.courseDescription}
                  onChange={(e) => setBlueprint({ ...blueprint, courseDescription: e.target.value })}
                  rows={2}
                  className="text-xs"
                  aria-label="Course description"
                />
              </div>

              <ul className="space-y-1 text-xs text-muted-foreground list-disc pl-4">
                {blueprint.lessons.map((l, i) => (
                  <li key={i}>{l.title}</li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => copyText(blueprint.promoCopy)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Promo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPending}
                  onClick={handleApproveAndCreate}
                >
                  Approve &amp; Create Drafts
                </Button>
              </div>
            </div>
          )}

          {createdResult && (
            <div className="rounded-lg border border-border bg-card p-3 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Created draft course ({createdResult.lessonCount} draft lessons)
                {createdResult.productId ? ' + inactive product' : ''}
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href={`/dashboard/teacher/courses/${createdResult.courseId}`}
                  className="font-semibold text-primary hover:underline"
                >
                  Edit Draft Course →
                </Link>
                <Link
                  href={`/dashboard/teacher/courses/ai?courseId=${createdResult.courseId}`}
                  className="font-semibold text-primary hover:underline"
                >
                  Expand in Course Architect →
                </Link>
                {createdResult.productId && (
                  <Link
                    href={`/dashboard/admin/products/${createdResult.productId}/edit`}
                    className="font-semibold text-primary hover:underline"
                  >
                    Review Draft Product →
                  </Link>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
