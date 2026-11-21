import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import {
  getInstitutionOverview,
  updateInstitutionBranding,
} from '@/lib/institution/institution-service'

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

    const overview = await getInstitutionOverview(targetTenantId)
    if (!overview) {
      return NextResponse.json({ error: 'Institution not found' }, { status: 404 })
    }

    return NextResponse.json(overview.branding)
  } catch (error) {
    console.error('[institution-branding-api] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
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

    const body = await request.json()
    const result = await updateInstitutionBranding(
      targetTenantId,
      {
        logoUrl: body.logoUrl,
        brandPrimary: body.brandPrimary,
        brandSecondary: body.brandSecondary,
        brandFont: body.brandFont,
      },
      { id: user.id, email: user.email }
    )

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({ success: true, branding: result.branding })
  } catch (error) {
    console.error('[institution-branding-patch] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
