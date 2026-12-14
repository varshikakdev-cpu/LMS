import { createHmac, timingSafeEqual } from 'node:crypto'

export interface UnsubscribePayload {
  tenantId: string
  email: string
}

function getUnsubscribeSecret(): string {
  return (
    process.env.MARKETING_UNSUBSCRIBE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.RESEND_API_KEY ||
    'local-test-unsubscribe-secret'
  )
}

export function createUnsubscribeToken(tenantId: string, email: string): string {
  const normalized = email.trim().toLowerCase()
  const payloadB64 = Buffer.from(
    JSON.stringify({ t: tenantId, e: normalized }),
    'utf8',
  ).toString('base64url')
  const sig = createHmac('sha256', getUnsubscribeSecret())
    .update(payloadB64)
    .digest('base64url')
  return `${payloadB64}.${sig}`
}

export function verifyUnsubscribeToken(token: string): UnsubscribePayload | null {
  const parts = token.trim().split('.')
  if (parts.length !== 2) return null
  const [payloadB64, sigB64] = parts
  if (!payloadB64 || !sigB64) return null

  const expectedSig = createHmac('sha256', getUnsubscribeSecret())
    .update(payloadB64)
    .digest('base64url')

  const sigBuf = Buffer.from(sigB64, 'utf8')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      t?: unknown
      e?: unknown
    }
    if (typeof parsed.t !== 'string' || typeof parsed.e !== 'string') return null
    if (!parsed.t || !parsed.e.includes('@')) return null
    return { tenantId: parsed.t, email: parsed.e.trim().toLowerCase() }
  } catch {
    return null
  }
}
