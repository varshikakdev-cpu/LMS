'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  createMyStudentReferralCode,
  redeemReferralCode,
  type ReferralCodeRecord,
  type ReferralRedemptionRecord,
} from '@/app/actions/referrals'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { IconCopy, IconLoader2, IconShare, IconShieldCheck } from '@tabler/icons-react'

const usd = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((cents ?? 0) / 100)

export function StudentReferralsClient({
  myCode,
  myEarnings,
  baseShareUrl,
}: {
  myCode: ReferralCodeRecord | null
  myEarnings: ReferralRedemptionRecord[]
  baseShareUrl: string
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [redeemInput, setRedeemInput] = useState('')

  const handleGenerate = () => {
    startTransition(async () => {
      const res = await createMyStudentReferralCode()
      if (!res.success) toast.error(res.error)
      else {
        toast.success(`Your referral code ${res.data.code} is ready!`)
        router.refresh()
      }
    })
  }

  const handleRedeem = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await redeemReferralCode({ code: redeemInput, scope: 'school' })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success(`Referral code applied! (${res.discountPercent}% discount unlocked)`)
      setRedeemInput('')
      router.refresh()
    })
  }

  const copyMyLink = async () => {
    if (!myCode) return
    const url = `${baseShareUrl}?ref=${encodeURIComponent(myCode.code)}`
    await navigator.clipboard.writeText(url)
    toast.success(`Copied ${url}`)
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        {/* 1. My Affiliate Link */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <IconShare className="h-4 w-4 text-primary" />
              My Affiliate Link
            </CardTitle>
            <CardDescription>
              Share your code with classmates. You earn 10% commission (verified by admin) and they get 10% off.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {myCode ? (
              <>
                <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2.5">
                  <div>
                    <p className="font-mono text-base font-bold" data-testid="student-my-referral-code">
                      {myCode.code}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Uses: {myCode.uses_count} / {myCode.max_uses ?? '∞'} · Status: {myCode.status}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={copyMyLink}>
                    <IconCopy className="mr-1.5 h-4 w-4" />
                    Copy Link
                  </Button>
                </div>
              </>
            ) : (
              <Button
                type="button"
                onClick={handleGenerate}
                disabled={isPending}
                data-testid="generate-student-referral-btn"
              >
                {isPending && <IconLoader2 className="mr-2 h-4 w-4 animate-spin" />}
                Generate My Affiliate Code
              </Button>
            )}
          </CardContent>
        </Card>

        {/* 2. Apply a Referral Code */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <IconShieldCheck className="h-4 w-4 text-primary" />
              Apply a Referral Code
            </CardTitle>
            <CardDescription>
              Have an invite code from a friend? Enter it once below. Self-referrals are automatically blocked.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRedeem} className="flex items-center gap-2">
              <Input
                value={redeemInput}
                onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                placeholder="Enter code (e.g. PARTNER20)"
                data-testid="student-redeem-input"
                required
              />
              <Button type="submit" disabled={isPending} data-testid="student-redeem-submit">
                {isPending && <IconLoader2 className="mr-2 h-4 w-4 animate-spin" />}
                Apply
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* 3. Earnings History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">My Referral Commissions ({myEarnings.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {myEarnings.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No referral redemptions on your code yet.
            </p>
          ) : (
            <div className="divide-y">
              {myEarnings.map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{e.referred_name || 'Referred Student'}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(e.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-medium tabular-nums">{usd(e.commission_cents)}</span>
                    <Badge variant={e.status === 'paid' || e.status === 'approved' ? 'default' : 'secondary'} className="capitalize">
                      {e.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
