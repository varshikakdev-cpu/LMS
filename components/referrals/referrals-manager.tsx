'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  createReferralCode,
  reviewReferralRedemption,
  toggleReferralCodeStatus,
  type ReferralCodeRecord,
  type ReferralRedemptionRecord,
} from '@/app/actions/referrals'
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
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  IconCheck,
  IconCopy,
  IconLoader2,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react'

const usd = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((cents ?? 0) / 100)

export function ReferralsManager({
  scope,
  baseShareUrl,
  codes,
  redemptions,
}: {
  scope: 'platform' | 'school'
  baseShareUrl: string
  codes: ReferralCodeRecord[]
  redemptions: ReferralRedemptionRecord[]
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [referrerEmail, setReferrerEmail] = useState('')
  const [label, setLabel] = useState('')
  const [commissionPercent, setCommissionPercent] = useState('15')
  const [discountPercent, setDiscountPercent] = useState('10')
  const [maxUses, setMaxUses] = useState('100')

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await createReferralCode({
        code,
        scope,
        referrerEmail,
        label: label || undefined,
        commissionPercent: Number(commissionPercent),
        discountPercent: Number(discountPercent),
        maxUses: maxUses.trim() ? Number(maxUses) : null,
      })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(`Referral code ${res.data.code} created`)
      setOpen(false)
      setCode('')
      setReferrerEmail('')
      setLabel('')
      router.refresh()
    })
  }

  const handleToggle = (row: ReferralCodeRecord) => {
    const next = row.status === 'active' ? 'paused' : 'active'
    startTransition(async () => {
      const res = await toggleReferralCodeStatus(row.id, next)
      if (!res.success) toast.error(res.error)
      else {
        toast.success(`Code ${row.code} ${next === 'active' ? 'activated' : 'paused'}`)
        router.refresh()
      }
    })
  }

  const handleReview = (id: string, action: 'approve' | 'mark_paid' | 'reject') => {
    startTransition(async () => {
      const res = await reviewReferralRedemption(id, action)
      if (!res.success) toast.error(res.error)
      else {
        toast.success(`Commission ${action.replace('_', ' ')}`)
        router.refresh()
      }
    })
  }

  const copyLink = async (refCode: string) => {
    const url = `${baseShareUrl}?ref=${encodeURIComponent(refCode)}`
    await navigator.clipboard.writeText(url)
    toast.success(`Copied ${url}`)
  }

  return (
    <div className="space-y-6">
      {/* Guardrails summary + Create button */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <IconShieldCheck className="h-4 w-4 text-primary shrink-0" />
          <span>
            Built-in safeguards: self-referrals blocked, 1 redemption per user/code, 50% max commission/discount cap, and admin payout approval required.
          </span>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger
            render={
              <Button size="sm" data-testid="create-referral-code-trigger">
                <IconPlus className="mr-1.5 h-4 w-4" />
                New Affiliate Code
              </Button>
            }
          />
          <DialogContent data-testid="create-referral-code-dialog">
            <DialogHeader>
              <DialogTitle>Create Affiliate Referral Code</DialogTitle>
              <DialogDescription>
                Assign a tracked code to a partner or member. Commissions start as pending until verified.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ref-code">Code (4–24 chars)</Label>
                  <Input
                    id="ref-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="PARTNER20"
                    required
                    data-testid="referral-code-input"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ref-email">Referrer Email</Label>
                  <Input
                    id="ref-email"
                    type="email"
                    value={referrerEmail}
                    onChange={(e) => setReferrerEmail(e.target.value)}
                    placeholder="partner@example.com"
                    required
                    data-testid="referral-email-input"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ref-label">Label (optional)</Label>
                <Input
                  id="ref-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="YouTube Partner Campaign"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ref-comm">Commission % (0–50)</Label>
                  <Input
                    id="ref-comm"
                    type="number"
                    min={0}
                    max={50}
                    value={commissionPercent}
                    onChange={(e) => setCommissionPercent(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ref-disc">Discount % (0–50)</Label>
                  <Input
                    id="ref-disc"
                    type="number"
                    min={0}
                    max={50}
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ref-max">Max Uses</Label>
                  <Input
                    id="ref-max"
                    type="number"
                    min={1}
                    max={1000000}
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    placeholder="Unlimited"
                  />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isPending} data-testid="referral-submit-btn">
                  {isPending && <IconLoader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Create Code
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Referral Codes Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Affiliate Codes ({codes.length})</CardTitle>
          <CardDescription>Shareable links, usage limits, and commission rates.</CardDescription>
        </CardHeader>
        <CardContent>
          {codes.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No affiliate codes yet. Create one above to get started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-4">Code</th>
                    <th className="py-2.5 pr-4">Referrer</th>
                    <th className="py-2.5 pr-4 text-right">Commission</th>
                    <th className="py-2.5 pr-4 text-right">Discount</th>
                    <th className="py-2.5 pr-4 text-right">Uses</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {codes.map((row) => (
                    <tr key={row.id} data-testid={`referral-code-row-${row.code}`}>
                      <td className="py-3 pr-4">
                        <div className="font-mono font-semibold">{row.code}</div>
                        {row.label && <div className="text-xs text-muted-foreground">{row.label}</div>}
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {row.referrer_name || row.referrer_user_id.slice(0, 8)}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">{row.commission_percent}%</td>
                      <td className="py-3 pr-4 text-right tabular-nums">{row.discount_percent}%</td>
                      <td className="py-3 pr-4 text-right tabular-nums">
                        {row.uses_count} / {row.max_uses ?? '∞'}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge variant={row.status === 'active' ? 'default' : 'secondary'} className="capitalize">
                          {row.status}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button type="button" size="xs" variant="outline" onClick={() => copyLink(row.code)}>
                            <IconCopy className="mr-1 h-3.5 w-3.5" />
                            Link
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() => handleToggle(row)}
                          >
                            {row.status === 'active' ? (
                              <IconPlayerPause className="h-3.5 w-3.5" />
                            ) : (
                              <IconPlayerPlay className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Commission Redemptions Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Referral Redemptions &amp; Payouts ({redemptions.length})</CardTitle>
          <CardDescription>Verify referrals before approving and marking payouts complete.</CardDescription>
        </CardHeader>
        <CardContent>
          {redemptions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No redemptions recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-4">Code</th>
                    <th className="py-2.5 pr-4">Referrer → Referred</th>
                    <th className="py-2.5 pr-4 text-right">Order</th>
                    <th className="py-2.5 pr-4 text-right">Commission</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {redemptions.map((r) => (
                    <tr key={r.id} data-testid={`redemption-row-${r.id}`}>
                      <td className="py-3 pr-4 font-mono font-medium">{r.code || '—'}</td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {r.referrer_name || r.referrer_user_id.slice(0, 8)} → {r.referred_name || r.referred_user_id.slice(0, 8)}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">{usd(r.order_amount_cents)}</td>
                      <td className="py-3 pr-4 text-right font-medium tabular-nums">{usd(r.commission_cents)}</td>
                      <td className="py-3 pr-4">
                        <Badge
                          variant={r.status === 'paid' || r.status === 'approved' ? 'default' : r.status === 'rejected' ? 'destructive' : 'secondary'}
                          className="capitalize"
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        {r.status === 'pending' && (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={isPending}
                              onClick={() => handleReview(r.id, 'approve')}
                            >
                              <IconCheck className="mr-1 h-3.5 w-3.5" />
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={isPending}
                              onClick={() => handleReview(r.id, 'reject')}
                            >
                              <IconX className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        )}
                        {r.status === 'approved' && (
                          <Button
                            size="xs"
                            disabled={isPending}
                            onClick={() => handleReview(r.id, 'mark_paid')}
                          >
                            Mark Paid
                          </Button>
                        )}
                        {(r.status === 'paid' || r.status === 'rejected') && (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
