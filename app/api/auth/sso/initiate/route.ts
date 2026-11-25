import { NextResponse } from 'next/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { initiateSsoLogin } from '@/lib/sso/sso-service'
import { getSafeNextPath } from '@/lib/auth/safe-next-path'

export async function POST(request: Request) {
  let body: { tenantId?: string; redirectTo?: string; emailDomain?: string } = {}
  try {
    body = await request.json()
  } catch {
    // Empty body is acceptable; fallback to header/context
  }

  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? 'localhost:3000'
  const proto = request.headers.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const origin = `${proto}://${host}`

  const tenantId = body.tenantId || (await getCurrentTenantId())
  if (!tenantId || tenantId === '00000000-0000-0000-0000-000000000001') {
    return NextResponse.json({ error: 'Institution not specified' }, { status: 400 })
  }

  const safeNext = getSafeNextPath(body.redirectTo, '/dashboard/student')
  const callbackUrl = `${origin}/api/auth/callback?next=${encodeURIComponent(safeNext)}`

  const result = await initiateSsoLogin(tenantId, callbackUrl)
  if (!result.ok || !result.url) {
    return NextResponse.json({ error: result.error || 'Failed to initiate SSO' }, { status: 400 })
  }

  return NextResponse.json({
    ok: true,
    url: result.url,
    ...(result.providerId ? { providerId: result.providerId, callbackUrl } : {}),
  })
}
