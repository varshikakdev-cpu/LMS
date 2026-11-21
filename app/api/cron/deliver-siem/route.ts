/**
 * Cron: Deliver queued outbound SIEM audit events.
 * Runs every minute (vercel.json). Secured by CRON_SECRET.
 * Milestone 5 Slice 5.4 / Remediation R1 (FIND-M5-08)
 */
import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { processSiemQueueBatch } from '@/lib/audit/siem-dispatcher'

export const runtime = 'nodejs'
export const maxDuration = 60

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  const provided = req.headers.get('authorization')?.replace('Bearer ', '')

  if (!cronSecret || !provided || !safeEqual(provided, cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processSiemQueueBatch(50)
    return NextResponse.json({
      success: true,
      processed: result.processed,
      delivered: result.delivered,
      retried: result.retried,
      deadLettered: result.deadLettered,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'SIEM delivery run failed'
    console.error('[deliver-siem] run failed:', msg)
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
