'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Sparkles,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Globe,
  CreditCard,
  Megaphone,
  Bot,
  ArrowRight,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  executeApprovedAcademyBlueprint,
  proposeAcademyBlueprint,
  type AcademyBlueprint,
} from '@/app/actions/admin/academy-manager'
import {
  clearAcademyWorkspaceRef,
  saveAcademyWorkspaceRef,
  type AcademyWorkspaceState,
} from '@/app/actions/admin/academy-workspace'

export function AcademyWorkspaceClient({
  initialState,
}: {
  initialState: AcademyWorkspaceState
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [state] = useState<AcademyWorkspaceState>(initialState)

  const [objective, setObjective] = useState(
    initialState.workspaceRef?.objective ?? '',
  )
  const [audience, setAudience] = useState(
    initialState.workspaceRef?.audience ?? 'Students & Working Professionals',
  )
  const [language, setLanguage] = useState<'en' | 'es' | 'ta'>(
    initialState.workspaceRef?.language ?? 'en',
  )
  const [priceInr, setPriceInr] = useState<number>(
    initialState.workspaceRef?.priceInr ?? 2999,
  )

  const [blueprint, setBlueprint] = useState<AcademyBlueprint | null>(null)
  const [aiPowered, setAiPowered] = useState<boolean | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>('')

  const handleGenerateBlueprint = (e: React.FormEvent) => {
    e.preventDefault()
    if (objective.trim().length < 5) {
      toast.error('Please describe your academy goal (at least 5 characters).')
      return
    }
    startTransition(async () => {
      const res = await proposeAcademyBlueprint({
        topic: objective,
        audience,
        durationDays: 30,
        priceInr,
        language,
      })
      if (!res.ok || !res.blueprint) {
        toast.error(res.error || 'Could not generate academy blueprint.')
        return
      }
      setBlueprint(res.blueprint)
      setAiPowered(res.aiPowered)
      setIdempotencyKey(`acad-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      await saveAcademyWorkspaceRef({
        objective,
        audience,
        language,
        priceInr,
        courseId: initialState.workspaceRef?.courseId ?? null,
        productId: initialState.workspaceRef?.productId ?? null,
        pageSlug: initialState.workspaceRef?.pageSlug ?? null,
      })
      toast.success(
        res.aiPowered
          ? 'AI Academy blueprint generated for your review.'
          : 'Structured template blueprint prepared for your review.',
      )
    })
  }

  const handleApproveAndCreate = () => {
    if (!blueprint) return
    startTransition(async () => {
      const res = await executeApprovedAcademyBlueprint(blueprint, idempotencyKey)
      if (!res.ok || !res.courseId) {
        toast.error(res.error || 'Failed to create academy draft records.')
        return
      }
      await saveAcademyWorkspaceRef({
        objective,
        audience,
        language,
        priceInr: blueprint.priceInr,
        courseId: res.courseId,
        productId: res.productId ?? null,
        pageSlug: `course-${res.courseId}`,
      })
      setBlueprint(null)
      toast.success(
        `Created draft course (${res.lessonCount ?? 0} lessons)${res.productId ? ' and inactive product' : ''}.`,
      )
      router.refresh()
    })
  }

  const handleResetWorkspace = () => {
    startTransition(async () => {
      await clearAcademyWorkspaceRef()
      setObjective('')
      setBlueprint(null)
      toast.success('Workspace reference cleared. Existing courses and products remain untouched.')
      router.refresh()
    })
  }

  const courseEditorHref = state.course
    ? `/dashboard/teacher/courses/ai?courseId=${state.course.courseId}`
    : '/dashboard/teacher/courses/ai'
  const pageArchitectHref = state.course
    ? `/dashboard/admin/landing-page?newForCourse=${state.course.courseId}`
    : '/dashboard/admin/landing-page'
  const productHref = state.product
    ? `/dashboard/admin/products/${state.product.productId}/edit`
    : '/dashboard/admin/products/new'

  return (
    <div className="space-y-6">
      {/* Top Status Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border bg-card p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{state.tenantName}</h2>
            <Badge variant={state.readyToLaunch ? 'default' : 'secondary'}>
              {state.readyToLaunch
                ? 'Ready to Launch'
                : `${state.mandatoryBlockers} Mandatory Blocker${state.mandatoryBlockers === 1 ? '' : 's'}`}
            </Badge>
            <Badge variant="outline">
              {state.aiProviderConfigured ? 'AI Provider Ready' : 'Template / BYOK Needed'}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {state.workspaceRef?.objective
              ? `Active goal: ${state.workspaceRef.objective}`
              : 'Describe your academy goal below to create a draft course, landing page, and pricing plan.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.refresh()}
            disabled={isPending}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh Status
          </Button>
          {state.workspaceRef && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetWorkspace}
              disabled={isPending}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              New Plan
            </Button>
          )}
        </div>
      </div>

      {/* Step 1: Guided Academy Setup */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            1. Guided Academy Setup (Approval-Driven)
          </CardTitle>
          <CardDescription>
            Generate an editable academy blueprint. Draft courses and inactive products are only created after you approve.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleGenerateBlueprint} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="academy-objective">Academy Goal</Label>
              <Textarea
                id="academy-objective"
                rows={2}
                placeholder="e.g., Create a 60-day digital marketing academy for beginners, supporting Tamil and English, with a course fee of ₹4,999."
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="academy-audience">Target Audience</Label>
              <Input
                id="academy-audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="academy-language">Language</Label>
                <select
                  id="academy-language"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'en' | 'es' | 'ta')}
                >
                  <option value="en">English</option>
                  <option value="ta">Tamil (தமிழ்)</option>
                  <option value="es">Spanish (Español)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="academy-price">Course Fee (INR)</Label>
                <Input
                  id="academy-price"
                  type="number"
                  min={0}
                  value={priceInr}
                  onChange={(e) => setPriceInr(Number(e.target.value) || 0)}
                />
              </div>
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Preparing Blueprint...' : 'Generate Academy Blueprint'}
              </Button>
            </div>
          </form>

          {blueprint && (
            <div className="rounded-lg border bg-muted/30 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Blueprint Preview</span>
                  <Badge variant={aiPowered ? 'default' : 'secondary'}>
                    {aiPowered ? 'AI Generated' : 'Template Fallback'}
                  </Badge>
                </div>
                <span className="text-xs text-muted-foreground">
                  Creates draft course + {blueprint.lessons.length} draft lessons + inactive product
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Course Title</Label>
                  <Input
                    value={blueprint.courseTitle}
                    onChange={(e) => setBlueprint({ ...blueprint, courseTitle: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Product Name (INR {blueprint.priceInr})</Label>
                  <Input
                    value={blueprint.productName}
                    onChange={(e) => setBlueprint({ ...blueprint, productName: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-xs">Course Description</Label>
                  <Textarea
                    rows={2}
                    value={blueprint.courseDescription}
                    onChange={(e) =>
                      setBlueprint({ ...blueprint, courseDescription: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Proposed Lessons ({blueprint.lessons.length})</Label>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {blueprint.lessons.map((l, idx) => (
                    <li key={idx} className="rounded border bg-background px-2.5 py-1.5">
                      <span className="font-medium text-foreground">{idx + 1}. {l.title}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setBlueprint(null)}>
                  Discard
                </Button>
                <Button size="sm" onClick={handleApproveAndCreate} disabled={isPending}>
                  Approve & Create Draft Records
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Connected Module Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-primary" />
              2. Course Architect
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              {state.course
                ? `${state.course.title} · ${state.course.lessonCount} lessons (${state.course.status})`
                : 'Expand your curriculum or upload PDF/Markdown materials.'}
            </p>
            <Link
              href={courseEditorHref}
              className={buttonVariants({ size: 'sm', variant: 'outline', className: 'w-full justify-between' })}
            >
              Open Course Architect <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Globe className="h-4 w-4 text-primary" />
              3. Academy Website
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              {state.landingPage
                ? `/${state.landingPage.slug} (${state.landingPage.isPublished ? 'Published' : 'Draft'})`
                : 'Create a course landing page draft without overwriting your published site.'}
            </p>
            <Link
              href={pageArchitectHref}
              className={buttonVariants({ size: 'sm', variant: 'outline', className: 'w-full justify-between' })}
            >
              Open Page Architect <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CreditCard className="h-4 w-4 text-primary" />
              4. Product & Checkout
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              {state.product
                ? `${state.product.name} · ${state.product.currency} ${state.product.price} (${state.product.status})`
                : 'No linked product yet. Online gateways: ' +
                  ([
                    state.payments.stripeConfigured ? 'Stripe' : null,
                    state.payments.razorpayConfigured ? 'Razorpay' : null,
                    'Manual',
                  ]
                    .filter(Boolean)
                    .join(', '))}
            </p>
            <Link
              href={productHref}
              className={buttonVariants({ size: 'sm', variant: 'outline', className: 'w-full justify-between' })}
            >
              Manage Pricing & Product <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Megaphone className="h-4 w-4 text-primary" />
              5. Marketing & CRM
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              {state.crm.leadCount} CRM leads ·{' '}
              {state.marketing.socialOrPromoConfigured
                ? 'Marketing channels configured'
                : 'Configure WhatsApp, Instagram & promo drafts'}
            </p>
            <div className="flex gap-2">
              <Link
                href="/dashboard/admin/marketing"
                className={buttonVariants({ size: 'sm', variant: 'outline', className: 'flex-1' })}
              >
                Marketing
              </Link>
              <Link
                href="/dashboard/admin/crm"
                className={buttonVariants({ size: 'sm', variant: 'outline', className: 'flex-1' })}
              >
                CRM
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="h-4 w-4 text-primary" />
              6. Aristotle AI Tutor Readiness
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-xs">
            <p className="text-muted-foreground">
              {state.aiProviderConfigured
                ? state.aristotle.enabled
                  ? 'Aristotle AI Tutor is enabled for your linked course.'
                  : 'AI provider configured. Enable Aristotle inside your course settings when ready.'
                : 'Configure a tenant AI provider (BYOK) or platform AI key in AI Settings.'}
            </p>
            <Link
              href="/dashboard/admin/settings/ai"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              AI Settings <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Evidence-Based Launch Readiness */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Launch Readiness Checklist</CardTitle>
          <CardDescription>
            Computed directly from live course, page, product, payment, and AI records.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {state.readinessChecks.map((item) => (
            <div
              key={item.id}
              className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                {item.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                ) : (
                  <AlertCircle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      item.category === 'mandatory' ? 'text-destructive' : 'text-warning'
                    }`}
                  />
                )}
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{item.label}</span>
                    <Badge variant={item.category === 'mandatory' ? 'secondary' : 'outline'} className="text-[10px]">
                      {item.category === 'mandatory' ? 'Mandatory' : 'Recommended'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
              </div>
              <Link
                href={item.actionHref}
                className={buttonVariants({ size: 'sm', variant: 'ghost', className: 'self-start sm:self-center' })}
              >
                {item.actionLabel} <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
