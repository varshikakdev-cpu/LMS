import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { loadScopedReferrals } from '@/lib/referrals/load-referrals'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { StudentReferralsClient } from '@/components/referrals/student-referrals-client'

export default async function StudentReferralsPage() {
  const [userId, tenantId, hdrs] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    headers(),
  ])
  if (!userId) {
    redirect('/auth/login')
  }

  const host = hdrs.get('x-forwarded-host') || hdrs.get('host') || 'localhost:3000'
  const isLocal = host.includes('localhost') || host.includes('lvh.me') || host.startsWith('127.')
  const protocol = isLocal ? 'http' : (hdrs.get('x-forwarded-proto') || 'https')
  const baseShareUrl = `${protocol}://${host}/en/courses`

  const { codes, redemptions } = await loadScopedReferrals({
    scope: 'school',
    tenantId,
    referrerUserId: userId,
  })

  return (
    <PageShell variant="default" data-testid="student-referrals-page">
      <PageHeader
        title="Referrals & Affiliate Earnings"
        description="Share your personal affiliate code or apply a friend's referral code."
      />
      <StudentReferralsClient
        myCode={codes[0] ?? null}
        myEarnings={redemptions}
        baseShareUrl={baseShareUrl}
      />
    </PageShell>
  )
}
