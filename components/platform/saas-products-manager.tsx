'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  createSaasProduct,
  deleteSaasProduct,
  toggleSaasProductFeatured,
  toggleSaasProductStatus,
  updateSaasProduct,
  type SaasProductRecord,
} from '@/app/actions/platform/saas-products'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  IconApps,
  IconCode,
  IconLoader2,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react'

export function SaasProductsManager({
  products,
  scope = 'platform',
  tenantSlug,
}: {
  products: SaasProductRecord[]
  scope?: 'platform' | 'school'
  tenantSlug?: string
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<SaasProductRecord | null>(null)
  const [deletingProduct, setDeletingProduct] = useState<SaasProductRecord | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [appUrl, setAppUrl] = useState('')
  const [tagline, setTagline] = useState('')
  const [featuredInLms, setFeaturedInLms] = useState(true)
  const [commissionType, setCommissionType] = useState<'recurring' | 'one_time'>('recurring')
  const [defaultCommissionPercent, setDefaultCommissionPercent] = useState('20')
  const [holdDays, setHoldDays] = useState('14')

  function resetForm() {
    setEditingProduct(null)
    setName('')
    setSlug('')
    setSlugTouched(false)
    setAppUrl('')
    setTagline('')
    setFeaturedInLms(true)
    setCommissionType('recurring')
    setDefaultCommissionPercent('20')
    setHoldDays('14')
  }

  function openCreateDialog() {
    resetForm()
    setOpen(true)
  }

  function openEditDialog(p: SaasProductRecord) {
    setEditingProduct(p)
    setName(p.name)
    setSlug(p.slug)
    setSlugTouched(true)
    setAppUrl(p.app_url)
    setTagline(p.tagline ?? '')
    setFeaturedInLms(p.featured_in_lms)
    setCommissionType(p.commission_type)
    setDefaultCommissionPercent(String(p.default_commission_percent))
    setHoldDays(String(p.hold_days))
    setOpen(true)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      if (editingProduct) {
        const res = await updateSaasProduct({
          id: editingProduct.id,
          name,
          slug,
          appUrl,
          tagline: tagline || undefined,
          featuredInLms,
          commissionType,
          defaultCommissionPercent: Number(defaultCommissionPercent),
          holdDays: Number(holdDays),
        })
        if (!res.success) {
          toast.error(res.error)
          return
        }
        toast.success(`SaaS product "${res.data.name}" updated`)
      } else {
        const res = await createSaasProduct({
          scope,
          name,
          slug,
          appUrl,
          tagline: tagline || undefined,
          featuredInLms,
          commissionType,
          defaultCommissionPercent: Number(defaultCommissionPercent),
          holdDays: Number(holdDays),
        })
        if (!res.success) {
          toast.error(res.error)
          return
        }
        toast.success(`SaaS product "${res.data.name}" registered`)
      }
      setOpen(false)
      resetForm()
      router.refresh()
    })
  }

  const handleDelete = () => {
    if (!deletingProduct) return
    const target = deletingProduct
    startTransition(async () => {
      const res = await deleteSaasProduct(target.id)
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(`SaaS product "${target.name}" deleted`)
      setDeletingProduct(null)
      router.refresh()
    })
  }

  const handleToggle = (p: SaasProductRecord) => {
    const next = p.status === 'active' ? 'paused' : 'active'
    startTransition(async () => {
      const res = await toggleSaasProductStatus(p.id, next)
      if (!res.success) toast.error(res.error)
      else {
        toast.success(`${p.name} ${next}`)
        router.refresh()
      }
    })
  }

  const handleToggleFeatured = (p: SaasProductRecord) => {
    startTransition(async () => {
      const res = await toggleSaasProductFeatured(p.id, !p.featured_in_lms)
      if (!res.success) toast.error(res.error)
      else {
        toast.success(
          !p.featured_in_lms
            ? `${p.name} is now featured in LMS dashboards`
            : `${p.name} hidden from LMS dashboards`
        )
        router.refresh()
      }
    })
  }

  return (
    <div className="mb-8 space-y-6" data-testid="saas-products-manager">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <IconApps className="h-4 w-4 text-primary" />
              {scope === 'school' ? `Your Organization SaaS Products (${products.length})` : `SaaS Products (${products.length})`}
            </CardTitle>
            <CardDescription>
              {scope === 'school'
                ? 'Add your organization’s own SaaS tools to feature in your school and track referral sales.'
                : 'Register all SaaS products that partners can promote with a single affiliate account.'}
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={openCreateDialog} data-testid="add-saas-product-btn">
            <IconPlus className="mr-1.5 h-4 w-4" />
            Add SaaS Product
          </Button>
          <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
              setOpen(nextOpen)
              if (!nextOpen) resetForm()
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingProduct ? `Edit ${editingProduct.name}` : 'Register SaaS Product'}</DialogTitle>
                <DialogDescription>
                  {editingProduct
                    ? 'Update SaaS product details, referral link target, or commission rates.'
                    : 'Connect another SaaS product so affiliates can promote it and send paid conversions here.'}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sp-name">Product Name</Label>
                    <Input
                      id="sp-name"
                      value={name}
                      onChange={(e) => {
                        const val = e.target.value
                        setName(val)
                        if (!slugTouched) {
                          setSlug(
                            val
                              .toLowerCase()
                              .trim()
                              .replace(/[^a-z0-9]+/g, '-')
                              .replace(/^-+|-+$/g, '')
                              .slice(0, 40)
                          )
                        }
                      }}
                      placeholder="e.g. MAKT CRM Pro"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sp-slug">Product Slug</Label>
                    <Input
                      id="sp-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true)
                        setSlug(e.target.value.toLowerCase())
                      }}
                      placeholder="e.g. makt-crm"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sp-url">Signup / Landing URL</Label>
                  <Input
                    id="sp-url"
                    type="url"
                    value={appUrl}
                    onChange={(e) => setAppUrl(e.target.value)}
                    placeholder="https://crm.yourdomain.com/signup"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sp-tagline">Short Description (for LMS showcase)</Label>
                  <Input
                    id="sp-tagline"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="e.g. Manage leads, invoices, and client pipelines."
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={featuredInLms}
                    onChange={(e) => setFeaturedInLms(e.target.checked)}
                    className="h-4 w-4 rounded border"
                  />
                  Show in LMS &ldquo;Recommended Tools&rdquo; shelf
                </label>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="sp-type">Commission Type</Label>
                    <select
                      id="sp-type"
                      value={commissionType}
                      onChange={(e) => setCommissionType(e.target.value as 'recurring' | 'one_time')}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="recurring">Recurring</option>
                      <option value="one_time">One-Time</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sp-pct">Default % (0–50)</Label>
                    <Input
                      id="sp-pct"
                      type="number"
                      min={0}
                      max={50}
                      value={defaultCommissionPercent}
                      onChange={(e) => setDefaultCommissionPercent(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sp-hold">Hold Days</Label>
                    <Input
                      id="sp-hold"
                      type="number"
                      min={0}
                      max={90}
                      value={holdDays}
                      onChange={(e) => setHoldDays(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    {isPending && <IconLoader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {editingProduct ? 'Save Changes' : 'Save Product'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No SaaS products added yet. Click &ldquo;Add SaaS Product&rdquo; to showcase your own tool inside your organization.
            </p>
          ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {products.map((p) => (
              <div
                key={p.id}
                data-testid={`saas-product-card-${p.slug}`}
                className="flex items-start justify-between gap-3 rounded-lg border p-3.5 text-sm"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{p.name}</span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {p.slug}
                    </Badge>
                    <Badge variant={p.status === 'active' ? 'default' : 'secondary'} className="text-[10px] capitalize">
                      {p.status}
                    </Badge>
                    {p.featured_in_lms && (
                      <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                        Featured in LMS
                      </Badge>
                    )}
                  </div>
                  {p.tagline && <p className="text-xs text-foreground/80">{p.tagline}</p>}
                  <p className="truncate text-xs text-muted-foreground">{p.app_url}?ref=CODE</p>
                  <p className="text-xs text-muted-foreground">
                    {p.default_commission_percent}% {p.commission_type.replace('_', '-')} · {p.hold_days}d refund hold
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isPending}
                    onClick={() => openEditDialog(p)}
                    title={`Edit ${p.name}`}
                    aria-label={`Edit ${p.name}`}
                    data-testid={`edit-saas-product-${p.slug}`}
                  >
                    <IconPencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isPending}
                    onClick={() => setDeletingProduct(p)}
                    title={`Delete ${p.name}`}
                    aria-label={`Delete ${p.name}`}
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    data-testid={`delete-saas-product-${p.slug}`}
                  >
                    <IconTrash className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={p.featured_in_lms ? 'default' : 'outline'}
                    disabled={isPending}
                    onClick={() => handleToggleFeatured(p)}
                    data-testid={`toggle-featured-${p.slug}`}
                  >
                    {p.featured_in_lms ? 'Featured' : 'Feature'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isPending}
                    onClick={() => handleToggle(p)}
                    title={p.status === 'active' ? 'Pause product' : 'Activate product'}
                  >
                    {p.status === 'active' ? (
                      <IconPlayerPause className="h-3.5 w-3.5" />
                    ) : (
                      <IconPlayerPlay className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            ))}
          </div>
          )}
        </CardContent>
      </Card>

      {/* Delete confirmation dialog */}
      <Dialog open={!!deletingProduct} onOpenChange={(nextOpen) => !nextOpen && setDeletingProduct(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete SaaS product?</DialogTitle>
            <DialogDescription>
              This permanently removes <strong>{deletingProduct?.name}</strong> from your organization. Existing conversion records stay preserved.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingProduct(null)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDelete} disabled={isPending} data-testid="confirm-delete-saas-product">
              {isPending && <IconLoader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Integration Example */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <IconCode className="h-4 w-4 text-primary" />
            Cross-App Webhook Integration (For Your Other SaaS Apps)
          </CardTitle>
          <CardDescription>
            When a customer pays on any external SaaS product (e.g. CRM), call this endpoint with header <code className="rounded bg-muted px-1">x-api-key</code>:
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-lg bg-muted/60 p-3 text-xs leading-relaxed">
{`POST /api/platform/referrals/convert
Header: x-api-key: <AFFILIATE_CONVERSION_SECRET>
Body: {${scope === 'school' ? `\n  "tenantSlug": "${tenantSlug || 'your-org-slug'}",` : ''}
  "productSlug": "crm-suite",
  "referralCode": "PARTNER20",
  "referredEmail": "buyer@company.com",
  "externalOrderId": "inv_2026_001",
  "amountCents": 4900
}`}
          </pre>
        </CardContent>
      </Card>
    </div>
  )
}
