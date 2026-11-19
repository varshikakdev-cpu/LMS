/**
 * Development Payment Simulator REST API Route
 * Milestone 1 Slice 1.3
 *
 * Dedicated endpoint for automated QA and Playwright test executions.
 * Protected by multi-layer production lockouts.
 */

import { NextRequest, NextResponse } from 'next/server'
import { isPaymentSimulatorAllowed, assertSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { assertAuthorizedSimulatorCaller } from '@/lib/payments/simulator/auth'
import { startSimulatedCheckout, triggerSimulatedScenario } from '@/lib/payments/simulator/service'
import type { SimulatorScenario } from '@/lib/payments/state-machine/types'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  // Layer 1: Production lockout — return 404 immediately in production or when simulator is disabled
  if (!isPaymentSimulatorAllowed()) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  try {
    assertSimulatorAllowed()
    const caller = await assertAuthorizedSimulatorCaller()

    const body = await req.json()
    const { action } = body

    if (action === 'checkout') {
      const { productId, planId, idempotencyKey } = body
      const session = await startSimulatedCheckout({
        productId: productId ? Number(productId) : undefined,
        planId: planId ? Number(planId) : undefined,
        idempotencyKey,
      })
      return NextResponse.json({ success: true, data: session })
    }

    if (action === 'transition') {
      const { transactionId, scenario, refundAmount, idempotencyKey, reason } = body
      if (!transactionId || !scenario) {
        return NextResponse.json(
          { error: 'Missing required fields: transactionId and scenario' },
          { status: 400 }
        )
      }

      const result = await triggerSimulatedScenario({
        transactionId: Number(transactionId),
        scenario: scenario as SimulatorScenario,
        refundAmount: refundAmount ? Number(refundAmount) : undefined,
        idempotencyKey,
        reason,
      })

      return NextResponse.json({ success: true, data: result })
    }

    return NextResponse.json({ error: `Unknown action: '${action}'` }, { status: 400 })
  } catch (err: unknown) {
    const errorObj = err as { name?: string; code?: string; message?: string }
    const status = errorObj.name === 'SimulatorAuthError' || errorObj.code === 'UNAUTHORIZED_SIMULATOR_CALLER'
      ? 403
      : errorObj.name === 'SecurityViolationError'
      ? 403
      : 500

    return NextResponse.json(
      { error: errorObj.message || 'Payment simulation failed', code: errorObj.code },
      { status }
    )
  }
}
