import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import {
  requestSsoProvider,
  getTenantSsoProviders,
  getSpMetadata,
} from '@/lib/sso/sso-service'
import type { RequestSsoProviderInput } from '@/lib/sso/types'

async function isTenantAdminOrSuperAdmin(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
  userId: string
): Promise<boolean> {
  const admin = createAdminClient()
  const [{ data: membership }, { data: superAdminRow }] = await Promise.all([
    supabase
      .from('tenant_users')
      .select('role')
      .eq('tenant_id', tenantId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle(),
    admin
      .from('super_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle(),
  ])
  return membership?.role === 'admin' || Boolean(superAdminRow)
}

export async function GET() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const tenantId = await getCurrentTenantId()
  if (!(await isTenantAdminOrSuperAdmin(supabase, tenantId, user.id))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const providers = await getTenantSsoProviders(tenantId)
  const spMetadata = getSpMetadata()

  return NextResponse.json({
    providers,
    spMetadata,
  })
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const tenantId = await getCurrentTenantId()
  if (!(await isTenantAdminOrSuperAdmin(supabase, tenantId, user.id))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 })
  }

  const input = body as RequestSsoProviderInput
  const result = await requestSsoProvider(
    tenantId,
    input,
    { id: user.id, email: user.email }
  )

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json({
    ok: true,
    provider: result.provider,
  }, { status: 201 })
}
