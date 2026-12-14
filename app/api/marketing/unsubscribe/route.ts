import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyUnsubscribeToken } from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

const UNSUB_SETTING_KEY = 'campaign_unsubscribes'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? ''
  const payload = verifyUnsubscribeToken(token)

  if (!payload) {
    return new NextResponse(
      '<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Invalid or expired unsubscribe link</h2><p>Please contact the academy administrator if you wish to update your email preferences.</p></body></html>',
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  }

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('tenant_settings')
    .select('setting_value')
    .eq('tenant_id', payload.tenantId)
    .eq('setting_key', UNSUB_SETTING_KEY)
    .maybeSingle()

  const currentList = Array.isArray((existing?.setting_value as { emails?: unknown })?.emails)
    ? ((existing?.setting_value as { emails: string[] }).emails)
    : []

  const updated = Array.from(
    new Set([...currentList.map((e) => e.trim().toLowerCase()), payload.email]),
  )

  await admin.from('tenant_settings').upsert(
    {
      tenant_id: payload.tenantId,
      setting_key: UNSUB_SETTING_KEY,
      setting_value: { emails: updated, updatedAt: new Date().toISOString() },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  return new NextResponse(
    `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>You are unsubscribed</h2><p><strong>${escapeHtml(payload.email)}</strong> has been removed from future marketing campaign emails from this academy.</p></body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
