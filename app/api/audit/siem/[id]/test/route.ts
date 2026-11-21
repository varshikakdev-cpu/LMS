import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { testSiemDestinationConnection } from '@/lib/audit/siem-dispatcher'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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

  const { id } = await params

  try {
    const result = await testSiemDestinationConnection(id, tenantId)
    return NextResponse.json(result)
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Test failed'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
