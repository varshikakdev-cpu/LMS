import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getInstitutionSeatUtilization } from '@/lib/institution/institution-service'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const [role, superAdmin] = await Promise.all([
      getActiveMemberRole(),
      isSuperAdmin(),
    ])

    if (role !== 'admin' && !superAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Institution administrator access required' },
        { status: 403 }
      )
    }

    let targetTenantId = await getCurrentTenantId()
    const queryTenantId = request.nextUrl.searchParams.get('tenant_id')
    if (queryTenantId && superAdmin) {
      targetTenantId = queryTenantId
    }

    const utilization = await getInstitutionSeatUtilization(targetTenantId)
    return NextResponse.json(utilization)
  } catch (error) {
    console.error('[institution-seats-api] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
