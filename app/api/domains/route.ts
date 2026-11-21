import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import {
  getTenantDomains,
  requestCustomDomain,
} from '@/lib/domains/domain-service'
import { buildDnsInstructions } from '@/lib/domains/dns-instructions'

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

    const domains = await getTenantDomains(targetTenantId)
    const withInstructions = domains.map((d) => ({
      ...d,
      dnsInstructions: buildDnsInstructions(d.hostname, d.verificationMetadata),
    }))

    return NextResponse.json({ domains: withInstructions })
  } catch (error) {
    console.error('[domains-get] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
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
    const body = await request.json()
    if (body.tenant_id && superAdmin) {
      targetTenantId = body.tenant_id
    }

    if (!body.hostname) {
      return NextResponse.json({ error: 'Hostname is required' }, { status: 400 })
    }

    const result = await requestCustomDomain(targetTenantId, body.hostname, {
      id: user.id,
      email: user.email,
    })

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json(result)
  } catch (error) {
    console.error('[domains-post] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
