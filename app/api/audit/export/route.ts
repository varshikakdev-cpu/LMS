import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { exportAuditLogs } from '@/lib/audit/audit-service'
import type { AuditEventFilters } from '@/lib/audit/types'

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

  let body: { format?: 'json' | 'csv'; filters?: AuditEventFilters } = {}
  try {
    body = await request.json()
  } catch {
    // Default to CSV
    body = { format: 'csv' }
  }

  const format = body.format === 'json' ? 'json' : 'csv'

  try {
    const content = await exportAuditLogs(tenantId, format, body.filters)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const filename = `audit-logs-${tenantId}-${timestamp}.${format}`

    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': format === 'json' ? 'application/json' : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Export failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
