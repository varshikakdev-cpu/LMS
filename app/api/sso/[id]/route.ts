import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { removeSsoProvider } from '@/lib/sso/sso-service'

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const [role, superAdmin] = await Promise.all([
    getActiveMemberRole(),
    isSuperAdmin(),
  ])

  if (role !== 'admin' && !superAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const result = await removeSsoProvider(id, { id: user.id, email: user.email })
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json({ ok: true, provider: result.provider })
}
