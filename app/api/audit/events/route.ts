import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import {
  getTenantAuditEvents,
  recordEnterpriseAuditEvent,
} from '@/lib/audit/audit-service'
import type { AuditCategory, AuditOutcome, RecordAuditEventInput } from '@/lib/audit/types'

export async function GET(request: Request) {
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

  const url = new URL(request.url)
  const category = (url.searchParams.get('category') as AuditCategory) || undefined
  const action = url.searchParams.get('action') || undefined
  const actorId = url.searchParams.get('actorId') || undefined
  const outcome = (url.searchParams.get('outcome') as AuditOutcome) || undefined
  const correlationId = url.searchParams.get('correlationId') || undefined
  const startDate = url.searchParams.get('startDate') || undefined
  const endDate = url.searchParams.get('endDate') || undefined
  const search = url.searchParams.get('search') || undefined
  const limit = url.searchParams.has('limit')
    ? parseInt(url.searchParams.get('limit')!, 10)
    : 50
  const offset = url.searchParams.has('offset')
    ? parseInt(url.searchParams.get('offset')!, 10)
    : 0

  try {
    const result = await getTenantAuditEvents(tenantId, {
      category,
      action,
      actorId,
      outcome,
      correlationId,
      startDate,
      endDate,
      search,
      limit,
      offset,
    })

    return NextResponse.json(result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to query audit events'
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

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 })
  }

  const input = body as RecordAuditEventInput
  if (!input.category || !input.action || !input.resourceType) {
    return NextResponse.json(
      { error: 'category, action, and resourceType are required' },
      { status: 400 }
    )
  }

  try {
    const event = await recordEnterpriseAuditEvent({
      ...input,
      tenantId,
      actorId: user.id,
      actorEmail: user.email,
      actorType: superAdmin ? 'super_admin' : 'admin',
    })

    return NextResponse.json(event, { status: 201 })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to record audit event'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
