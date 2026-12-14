import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { runCohortOnboardingDrip } from '@/lib/onboarding/drip-service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim()
  const provided = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!cronSecret || !provided || !safeEqual(provided, cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await runCohortOnboardingDrip(createAdminClient())
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    console.error('[onboarding-drip] run failed', err)
    return NextResponse.json({ error: 'Onboarding drip run failed' }, { status: 500 })
  }
}
