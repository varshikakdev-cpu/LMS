import crypto from 'node:crypto'

export function isRazorpayConfigured(): boolean {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() ?? ''
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() ?? ''
  const hasValidPrefix = keyId.startsWith('rzp_test_') || keyId.startsWith('rzp_live_')
  return hasValidPrefix && keySecret.length > 0
}

export function isRazorpaySandboxConfigured(): boolean {
  const keyId = process.env.RAZORPAY_KEY_ID ?? ''
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? ''
  return keyId.startsWith('rzp_test_') && keySecret.length > 0
}

export interface CreateRazorpayOrderParams {
  amountPaise: number
  currency?: string
  receipt: string
  notes?: Record<string, string>
}

export interface RazorpayOrderResult {
  id: string
  amount: number
  currency: string
  receipt: string
  status: string
}

/**
 * Creates a Razorpay Order via Razorpay's REST API using Basic Auth.
 * `amountPaise` is in smallest currency unit (100 paise = ₹1 INR).
 */
export async function createRazorpayOrder(
  params: CreateRazorpayOrderParams
): Promise<RazorpayOrderResult> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim()
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured')
  }

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(params.amountPaise),
      currency: (params.currency || 'INR').toUpperCase(),
      receipt: params.receipt.slice(0, 40),
      notes: params.notes ?? {},
    }),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Razorpay order creation failed (${res.status}): ${errText || res.statusText}`)
  }

  return (await res.json()) as RazorpayOrderResult
}

/**
 * Verifies Razorpay Checkout payment signature (`order_id|payment_id`)
 * against `RAZORPAY_KEY_SECRET` using timing-safe comparison.
 */
export function verifyRazorpayPaymentSignature(params: {
  orderId: string
  paymentId: string
  signature: string
}): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!keySecret || !params.orderId || !params.paymentId || !params.signature) {
    return false
  }
  const expectedHex = crypto
    .createHmac('sha256', keySecret)
    .update(`${params.orderId}|${params.paymentId}`, 'utf8')
    .digest('hex')
  const providedBuf = Buffer.from(params.signature.trim(), 'hex')
  const expectedBuf = Buffer.from(expectedHex, 'hex')
  if (providedBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(providedBuf, expectedBuf)
}

/**
 * Verifies Razorpay HMAC-SHA256 webhook signature against the raw request body.
 * Supports dual-secret rotation (primary + optional secondary secret).
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secrets: string[]
): boolean {
  if (!rawBody || !signatureHeader) return false
  const provided = signatureHeader.trim()
  if (!/^[0-9a-f]{64}$/i.test(provided)) return false
  const providedBuf = Buffer.from(provided, 'hex')

  for (const secret of secrets) {
    if (!secret) continue
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('hex')
    const expectedBuf = Buffer.from(expectedHex, 'hex')
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return true
    }
  }
  return false
}
