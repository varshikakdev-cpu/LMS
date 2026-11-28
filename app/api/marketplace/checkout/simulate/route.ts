import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { isPaymentSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { executeMarketplacePaymentSimulation } from '@/lib/marketplace/simulator-service'
import type { SimulatedPaymentScenario } from '@/lib/marketplace/types'

async function getAuthenticatedUser() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Cannot set cookies in server components
          }
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  return user
}

export async function POST(req: NextRequest) {
  // Gate 1: Production lockout evaluation
  if (!isPaymentSimulatorAllowed()) {
    return NextResponse.json(
      {
        error: 'PAYMENT_SIMULATOR_DISABLED: Payment simulation is permanently disabled in this environment.',
      },
      { status: 403 }
    )
  }

  // Gate 2: Authentication
  const user = await getAuthenticatedUser()
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { orderId, scenario = 'success' } = body

    if (!orderId || typeof orderId !== 'string') {
      return NextResponse.json({ error: 'Missing or invalid orderId' }, { status: 400 })
    }

    const validScenarios: SimulatedPaymentScenario[] = [
      'success',
      'decline',
      'user_cancel',
      'timeout',
      'full_refund',
      'partial_refund',
    ]

    if (!validScenarios.includes(scenario)) {
      return NextResponse.json(
        { error: `Invalid scenario "${scenario}". Must be one of: ${validScenarios.join(', ')}` },
        { status: 400 }
      )
    }

    const result = await executeMarketplacePaymentSimulation({
      orderId,
      scenario,
      callerUserId: user.id,
      callerRole: 'qa_engineer',
    })

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({
      success: true,
      orderId: result.orderId,
      scenario: result.scenario,
      newOrderStatus: result.newOrderStatus,
      transactionId: result.transactionId,
    })
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Simulation execution failed' },
      { status: 500 }
    )
  }
}
