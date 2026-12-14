import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  buildUnsubscribeSettingKey,
  verifyUnsubscribeToken,
} from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function invalidTokenResponse() {
  return new NextResponse(
    '<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;"><h2>Invalid or expired unsubscribe link</h2><p>Please contact the academy administrator if you wish to update your email preferences.</p></body></html>',
    { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}

/**
 * GET renders a confirmation form without mutating state (protects against email link scanners).
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? ''
  const payload = verifyUnsubscribeToken(token)
  if (!payload) {
    return invalidTokenResponse()
  }

  return new NextResponse(
    `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;">
      <h2>Confirm Unsubscribe</h2>
      <p>Click below to unsubscribe <strong>${escapeHtml(payload.email)}</strong> from future promotional campaign emails from this academy.</p>
      <form method="POST" action="/api/marketing/unsubscribe">
        <input type="hidden" name="token" value="${escapeHtml(token)}" />
        <button type="submit" style="padding:10px 18px;border:0;border-radius:6px;background:#111827;color:#fff;cursor:pointer;font-size:14px;">Confirm Unsubscribe</button>
      </form>
    </body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}

/**
 * POST atomically records the opt-out (supports confirmation form and RFC 8058 one-click unsubscribe).
 */
export async function POST(req: NextRequest) {
  let token = req.nextUrl.searchParams.get('token') ?? ''
  if (!token) {
    try {
      const formData = await req.formData()
      const raw = formData.get('token')
      if (typeof raw === 'string') token = raw
    } catch {
      // Fallback if body is not form-encoded
    }
  }

  const payload = verifyUnsubscribeToken(token)
  if (!payload) {
    return invalidTokenResponse()
  }

  const admin = createAdminClient()
  const key = buildUnsubscribeSettingKey(payload.email)
  await admin.from('tenant_settings').upsert(
    {
      tenant_id: payload.tenantId,
      setting_key: key,
      setting_value: {
        email: payload.email,
        unsubscribedAt: new Date().toISOString(),
      },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  return new NextResponse(
    `<!doctype html><html><body style="font-family:sans-serif;padding:40px;max-width:520px;margin:auto;">
      <h2>You are unsubscribed</h2>
      <p><strong>${escapeHtml(payload.email)}</strong> has been removed from future marketing campaign emails from this academy.</p>
    </body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
