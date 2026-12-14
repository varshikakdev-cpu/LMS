import { createHash } from 'node:crypto'

export interface DurableIdempotencyRecord<T> {
  payloadHash: string
  result: T
  createdAt: string
}

export type IdempotencyLookupResult<T> =
  | { hit: false }
  | { hit: true; mismatch: true }
  | { hit: true; mismatch?: false; result: T }

export function buildIdempotencySettingKey(
  scope: string,
  tenantId: string,
  userId: string,
  idempotencyKey: string,
): string {
  const digest = createHash('sha256')
    .update(`${scope}:${tenantId}:${userId}:${idempotencyKey.trim()}`)
    .digest('hex')
    .slice(0, 32)
  return `idem_${scope}_${digest}`
}

export function hashIdempotencyPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export async function getDurableIdempotencyResult<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: {
    scope: string
    tenantId: string
    userId: string
    idempotencyKey?: string
    payload: unknown
  },
): Promise<IdempotencyLookupResult<T>> {
  const trimmedKey = params.idempotencyKey?.trim()
  if (!trimmedKey || typeof admin?.from !== 'function') {
    return { hit: false }
  }

  try {
    const settingKey = buildIdempotencySettingKey(
      params.scope,
      params.tenantId,
      params.userId,
      trimmedKey,
    )
    const table = admin.from('tenant_settings')
    if (typeof table?.select !== 'function') {
      return { hit: false }
    }
    const { data } = await table
      .select('setting_value')
      .eq('tenant_id', params.tenantId)
      .eq('setting_key', settingKey)
      .maybeSingle()

    const value = data?.setting_value as Partial<DurableIdempotencyRecord<T>> | undefined
    if (!value || !value.payloadHash || !value.result) {
      return { hit: false }
    }

    const currentHash = hashIdempotencyPayload(params.payload)
    if (value.payloadHash !== currentHash) {
      return { hit: true, mismatch: true }
    }

    return { hit: true, result: value.result }
  } catch {
    return { hit: false }
  }
}

export async function saveDurableIdempotencyResult<T>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  params: {
    scope: string
    tenantId: string
    userId: string
    idempotencyKey?: string
    payload: unknown
    result: T
  },
): Promise<void> {
  const trimmedKey = params.idempotencyKey?.trim()
  if (!trimmedKey || typeof admin?.from !== 'function') {
    return
  }

  try {
    const settingKey = buildIdempotencySettingKey(
      params.scope,
      params.tenantId,
      params.userId,
      trimmedKey,
    )
    const table = admin.from('tenant_settings')
    if (typeof table?.upsert !== 'function') {
      return
    }
    const record: DurableIdempotencyRecord<T> = {
      payloadHash: hashIdempotencyPayload(params.payload),
      result: params.result,
      createdAt: new Date().toISOString(),
    }
    await table.upsert(
      {
        tenant_id: params.tenantId,
        setting_key: settingKey,
        setting_value: record,
      },
      { onConflict: 'tenant_id,setting_key' },
    )
  } catch {
    // Non-fatal if persistence fails in restricted test mocks
  }
}
