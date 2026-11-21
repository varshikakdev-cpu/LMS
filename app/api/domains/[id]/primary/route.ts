import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { setPrimaryDomain } from '@/lib/domains/domain-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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

    const tenantId = await getCurrentTenantId()
    const { id: domainId } = await params

    const result = await setPrimaryDomain(tenantId, domainId, {
      id: user.id,
      email: user.email,
    })

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json(result)
  } catch (error) {
    console.error('[domain-primary-post] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
