import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getSiemQueueMetrics } from '@/lib/audit/siem-service'
import {
  processSiemQueueBatch,
  replayDeadLetterQueue,
} from '@/lib/audit/siem-dispatcher'

export async function GET() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const tenantId = await getCurrentTenantId()
  const [role, superAdmin] = await Promise.all([
    getActiveMemberRole(),
    isSuperAdmin(),
  ])

  if (role !== 'admin' && !superAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const metrics = await getSiemQueueMetrics(tenantId)
    return NextResponse.json(metrics)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to get queue metrics'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const tenantId = await getCurrentTenantId()
  const [role, superAdmin] = await Promise.all([
    getActiveMemberRole(),
    isSuperAdmin(),
  ])

  if (role !== 'admin' && !superAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: { action?: string; destinationId?: string } = {}
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  try {
    if (body.action === 'replay_dlq') {
      const replayed = await replayDeadLetterQueue(tenantId, body.destinationId)
      return NextResponse.json({ ok: true, replayedCount: replayed })
    }

    // Default: process queue batch
    const result = await processSiemQueueBatch(20)
    return NextResponse.json(result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Queue operation failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
