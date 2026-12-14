import { createHmac, timingSafeEqual } from 'node:crypto'

export type ResendDeliveryEventType =
  | 'email.sent'
  | 'email.delivered'
  | 'email.bounced'
  | 'email.complained'
  | 'email.delivery_delayed'

export interface ResendWebhookEvent {
  type: ResendDeliveryEventType | string
  created_at?: string
  data?: {
    email_id?: string
    to?: string[]
    tags?: Record<string, string> | Array<{ name: string; value: string }>
  }
}

export function verifyResendWebhookSignature(params: {
  rawBody: string
  svixId: string | null
  svixTimestamp: string | null
  svixSignature: string | null
  secret: string
  nowSeconds?: number
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params
  if (!svixId || !svixTimestamp || !svixSignature || !secret) return false

  const tsNum = Number(svixTimestamp)
  if (!Number.isFinite(tsNum)) return false
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (Math.abs(now - tsNum) > 300) return false

  const base64Secret = secret.startsWith('whsec_') ? secret.slice(6) : secret
  const secretBytes = Buffer.from(base64Secret, 'base64')
  if (secretBytes.length === 0) return false

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`
  const expectedSig = createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')

  const signatures = svixSignature.split(' ').map((s) => s.trim()).filter(Boolean)
  for (const sigEntry of signatures) {
    const [version, sigVal] = sigEntry.split(',')
    if (version !== 'v1' || !sigVal) continue
    const actualBuf = Buffer.from(sigVal, 'utf8')
    if (actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)) {
      return true
    }
  }
  return false
}

export function extractTagValue(
  tags: ResendWebhookEvent['data'] extends { tags?: infer T } ? T : unknown,
  key: string,
): string | null {
  if (!tags) return null
  if (Array.isArray(tags)) {
    const found = tags.find((t) => t && t.name === key)
    return found?.value ?? null
  }
  if (typeof tags === 'object') {
    const val = (tags as Record<string, unknown>)[key]
    return typeof val === 'string' ? val : null
  }
  return null
}

export type CanonicalMessageStatus = 'sent' | 'delivery_delayed' | 'delivered' | 'bounced' | 'complained'

const STATUS_RANK: Record<CanonicalMessageStatus, number> = {
  sent: 1,
  delivery_delayed: 1,
  delivered: 2,
  bounced: 3,
  complained: 4,
}

export function mapResendEventToStatus(eventType: string): CanonicalMessageStatus | null {
  if (eventType === 'email.sent') return 'sent'
  if (eventType === 'email.delivery_delayed') return 'delivery_delayed'
  if (eventType === 'email.delivered') return 'delivered'
  if (eventType === 'email.bounced') return 'bounced'
  if (eventType === 'email.complained') return 'complained'
  return null
}

export function shouldTransitionMessageStatus(
  current: CanonicalMessageStatus | null | undefined,
  next: CanonicalMessageStatus,
): boolean {
  if (!current) return true
  return STATUS_RANK[next] > STATUS_RANK[current]
}
