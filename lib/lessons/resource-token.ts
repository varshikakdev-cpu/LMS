import crypto from 'crypto'

interface LocalResourceTokenPayload {
  t: string
  l: number
  r: number
  u: string
  exp: number
}

function getSigningSecret(): string {
  const secret =
    process.env.CHALLENGE_IP_HASH_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (secret) return secret
  if (process.env.NODE_ENV !== 'production') {
    return 'dev-local-resource-signing-secret'
  }
  throw new Error('Missing server signing secret for local lesson resource download')
}

export function signLocalResourceToken({
  tenantId,
  lessonId,
  resourceId,
  userId,
  ttlSeconds = 300,
}: {
  tenantId: string
  lessonId: number
  resourceId: number
  userId: string
  ttlSeconds?: number
}): string {
  const payload: LocalResourceTokenPayload = {
    t: tenantId,
    l: lessonId,
    r: resourceId,
    u: userId,
    exp: Date.now() + ttlSeconds * 1000,
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyLocalResourceToken(token: string): {
  tenantId: string
  lessonId: number
  resourceId: number
  userId: string
} | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null

  let expectedSig: string
  try {
    expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(encoded)
      .digest('base64url')
  } catch {
    return null
  }

  const a = Buffer.from(sig, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<LocalResourceTokenPayload>
    if (
      typeof parsed.t !== 'string' ||
      typeof parsed.u !== 'string' ||
      typeof parsed.l !== 'number' ||
      typeof parsed.r !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null
    }
    if (parsed.exp <= Date.now()) return null
    return {
      tenantId: parsed.t,
      lessonId: parsed.l,
      resourceId: parsed.r,
      userId: parsed.u,
    }
  } catch {
    return null
  }
}
