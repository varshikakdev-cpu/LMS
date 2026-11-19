/**
 * Simulator Caller Authentication & Authorization
 * Milestone 1 Slice 1.3
 *
 * Verifies that only explicitly authorized developers, QA agents, and tenant
 * administrators can invoke simulated transaction transitions.
 *
 * SECURITY INVARIANT:
 * Email domain suffixes (e.g. @e2etest.com) are NEVER accepted as sufficient
 * authorization. The caller must possess a verified session, active tenant
 * membership, and explicit staff or tester permissions.
 */

import 'server-only'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { createClient } from '@/lib/supabase/server'

export class SimulatorAuthError extends Error {
  constructor(message: string, public readonly code: string = 'UNAUTHORIZED_SIMULATOR_CALLER') {
    super(message)
    this.name = 'SimulatorAuthError'
  }
}

export interface SimulatorCallerContext {
  userId: string
  tenantId: string
  role: 'admin' | 'teacher' | 'student'
  isExplicitTester: boolean
}

/**
 * Asserts that the caller is authenticated and explicitly authorized to use the simulator.
 */
export async function assertAuthorizedSimulatorCaller(): Promise<SimulatorCallerContext> {
  const userId = await getCurrentUserId()
  if (!userId) {
    throw new SimulatorAuthError('Authentication required to invoke payment simulation', 'AUTH_REQUIRED')
  }

  const tenantId = await getCurrentTenantId()
  const role = await getUserRole()
  if (!role) {
    throw new SimulatorAuthError('Active tenant membership required to invoke payment simulation', 'NO_MEMBERSHIP')
  }

  // Check explicit tester configuration in environment (comma-separated user UUIDs)
  const allowedTestUsers = (process.env.SIMULATOR_TEST_USERS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const isCi = process.env.CI === 'true'
  const isExplicitTester = allowedTestUsers.includes(userId) || isCi

  // Authorization policy:
  // Tenant Admins and Teachers are authorized to simulate payments in dev/test deployments.
  // Students are ONLY authorized if they are an explicitly configured test user or in CI.
  const isAuthorized = role === 'admin' || role === 'teacher' || isExplicitTester

  if (!isAuthorized) {
    throw new SimulatorAuthError(
      'Unauthorized: Payment simulator requires staff role or explicit test agent authorization',
      'INSUFFICIENT_PERMISSIONS'
    )
  }

  return {
    userId,
    tenantId,
    role,
    isExplicitTester,
  }
}
