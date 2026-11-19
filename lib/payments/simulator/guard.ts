/**
 * Multi-Layer Production Lockout Guard for Payment Simulator
 * Milestone 1 Slice 1.3
 *
 * Enforces that the payment simulator is permanently excluded and disabled
 * from production environments across multiple independent controls.
 */

import 'server-only'

export class SecurityViolationError extends Error {
  constructor(message: string, public readonly code: string = 'SIMULATOR_LOCKOUT') {
    super(message)
    this.name = 'SecurityViolationError'
  }
}

/**
 * Evaluates whether the simulator is allowed in the current environment.
 * Requires ALL independent lockout gates to pass.
 */
export function isPaymentSimulatorAllowed(): boolean {
  // Gate 1: Strict NODE_ENV check — production is permanently locked out
  if (process.env.NODE_ENV === 'production') {
    return false
  }

  // Gate 2: Explicit server-side feature toggle
  if (process.env.ENABLE_PAYMENT_SIMULATOR !== 'true') {
    return false
  }

  // Gate 3: Next.js build-phase protection
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return false
  }

  // Gate 4: Domain protection (cannot be dialed on commercial SaaS root or subdomains)
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').toLowerCase()
  const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || '').toLowerCase()
  const forbiddenDomains = ['maktlearning.com', 'makt.academy', 'makt.app']

  for (const domain of forbiddenDomains) {
    if (appUrl.includes(domain) || platformDomain.includes(domain)) {
      return false
    }
  }

  return true
}

/**
 * Asserts that the payment simulator is permitted.
 * Throws a fatal SecurityViolationError if any lockout gate triggers.
 */
export function assertSimulatorAllowed(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new SecurityViolationError(
      'SECURITY VIOLATION: Payment Simulator is permanently disabled in production environments',
      'ENV_PRODUCTION'
    )
  }

  if (process.env.ENABLE_PAYMENT_SIMULATOR !== 'true') {
    throw new SecurityViolationError(
      'UNAUTHORIZED: Payment Simulator is not enabled on this deployment (ENABLE_PAYMENT_SIMULATOR!=true)',
      'FLAG_DISABLED'
    )
  }

  if (process.env.NEXT_PHASE === 'phase-production-build') {
    throw new SecurityViolationError(
      'SECURITY VIOLATION: Payment Simulator cannot be executed during production build phase',
      'BUILD_PHASE'
    )
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').toLowerCase()
  const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || '').toLowerCase()
  const forbiddenDomains = ['maktlearning.com', 'makt.academy', 'makt.app']

  for (const domain of forbiddenDomains) {
    if (appUrl.includes(domain) || platformDomain.includes(domain)) {
      throw new SecurityViolationError(
        `SECURITY VIOLATION: Payment Simulator is disabled on production domain '${domain}'`,
        'PROD_DOMAIN'
      )
    }
  }
}
