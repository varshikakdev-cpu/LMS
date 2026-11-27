import crypto from 'node:crypto'

export function isRazorpaySandboxConfigured(): boolean {
  const keyId = process.env.RAZORPAY_KEY_ID ?? ''
  const keySecret = process.env.RAZORPAY_KEY_SECRET ?? ''
  return keyId.startsWith('rzp_test_') && keySecret.length > 0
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
