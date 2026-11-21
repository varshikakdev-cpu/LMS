import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { updateSsoProviderStatus } from '@/lib/sso/sso-service'
import type { SsoProviderStatus } from '@/lib/sso/types'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Privileged endpoint: ONLY platform super-admins can activate or approve SSO providers
  const superAdmin = await isSuperAdmin()
  if (!superAdmin) {
    return NextResponse.json({ error: 'Forbidden: Super Admin access required to alter SSO status' }, { status: 403 })
  }

  let body: { status: SsoProviderStatus; externalProviderId?: string; failureReason?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const validStatuses: SsoProviderStatus[] = ['pending_approval', 'active', 'disabled', 'failed']
  if (!validStatuses.includes(body.status)) {
    return NextResponse.json({ error: 'Invalid status transition' }, { status: 400 })
  }

  const result = await updateSsoProviderStatus(
    id,
    body.status,
    { id: user.id, email: user.email },
    {
      externalProviderId: body.externalProviderId,
      failureReason: body.failureReason,
    }
  )

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json({ ok: true, provider: result.provider })
}
