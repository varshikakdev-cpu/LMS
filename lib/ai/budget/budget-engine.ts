import type { SupabaseClient } from '@supabase/supabase-js'
import { priceForModel, type TokenCounts } from '@/lib/ai/pricing'

/** 1 USD = 1,000,000 micro-USD (exact integer accounting, zero binary float drift). */
export const MICRO_USD_PER_USD = 1_000_000

/**
 * Computes exact integer micro-USD cost from verified `MODEL_PRICES` rates.
 * Returns a safe fallback estimate when the model price is not yet cataloged.
 */
export function estimateMicroUsdCost(modelId: string, tokens: TokenCounts): number {
  const price = priceForModel(modelId)
  if (!price) {
    // Conservative default: $0.50 / 1M input, $2.00 / 1M output -> integer micro-USD
    return Math.ceil((tokens.inputTokens * 0.5 + tokens.outputTokens * 2.0))
  }
  const cached = Math.min(tokens.cachedInputTokens ?? 0, tokens.inputTokens)
  const fresh = tokens.inputTokens - cached
  // price.input is USD per 1M tokens === micro-USD per 1 token!
  const rawMicroUsd =
    fresh * price.input +
    cached * (price.cachedInput ?? price.input) +
    tokens.outputTokens * price.output
  return Math.max(1, Math.ceil(rawMicroUsd))
}

export interface BudgetReservationResult {
  allowed: boolean
  reservationId?: string
  reservedMicroUsd?: number
  remainingMicroUsd?: number
  reason?: 'user_daily_cap' | 'tenant_daily_cap' | 'tenant_monthly_cap' | 'provider_cap'
  idempotentReplay?: boolean
}

export async function reserveAiBudget(
  client: SupabaseClient,
  params: {
    tenantId: string
    userId: string
    providerId: string
    modelId: string
    feature: string
    idempotencyKey: string
    estimatedMicroUsd: number
    ttlSeconds?: number
  }
): Promise<BudgetReservationResult> {
  const { data, error } = await client.rpc('ai_reserve_budget', {
    _tenant_id: params.tenantId,
    _user_id: params.userId,
    _provider_id: params.providerId,
    _model_id: params.modelId,
    _feature: params.feature,
    _idempotency_key: params.idempotencyKey,
    _estimated_micro_usd: Math.max(0, Math.trunc(params.estimatedMicroUsd)),
    _ttl_seconds: params.ttlSeconds ?? 120,
  })

  if (error) {
    return { allowed: false, reason: 'tenant_daily_cap' }
  }

  const res = data as {
    allowed?: boolean
    reservation_id?: string
    reserved_micro_usd?: number
    remaining_micro_usd?: number
    reason?: BudgetReservationResult['reason']
    idempotent_replay?: boolean
  } | null

  if (!res || res.allowed !== true) {
    return {
      allowed: false,
      reason: res?.reason ?? 'tenant_daily_cap',
      remainingMicroUsd: res?.remaining_micro_usd ?? 0,
    }
  }

  return {
    allowed: true,
    reservationId: res.reservation_id,
    reservedMicroUsd: res.reserved_micro_usd,
    remainingMicroUsd: res.remaining_micro_usd,
    idempotentReplay: Boolean(res.idempotent_replay),
  }
}

export async function settleAiBudget(
  client: SupabaseClient,
  params: {
    tenantId: string
    reservationId: string
    actualMicroUsd: number
  }
): Promise<{ settled: boolean; actualMicroUsd?: number; idempotentReplay?: boolean }> {
  const { data, error } = await client.rpc('ai_settle_budget', {
    _tenant_id: params.tenantId,
    _reservation_id: params.reservationId,
    _actual_micro_usd: Math.max(0, Math.trunc(params.actualMicroUsd)),
  })
  if (error) return { settled: false }
  const res = data as { settled?: boolean; actual_micro_usd?: number; idempotent_replay?: boolean } | null
  return {
    settled: Boolean(res?.settled),
    actualMicroUsd: res?.actual_micro_usd,
    idempotentReplay: Boolean(res?.idempotent_replay),
  }
}

export async function releaseAiBudget(
  client: SupabaseClient,
  params: {
    tenantId: string
    reservationId: string
    reason?: string
  }
): Promise<{ released: boolean }> {
  const { data, error } = await client.rpc('ai_release_budget', {
    _tenant_id: params.tenantId,
    _reservation_id: params.reservationId,
    _reason: params.reason ?? 'released',
  })
  if (error) return { released: false }
  const res = data as { released?: boolean } | null
  return { released: Boolean(res?.released) }
}
