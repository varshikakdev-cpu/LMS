/**
 * Milestone 1 Slice 1.1 — Direct PostgREST Bypass & Multi-Org Role Verification
 *
 * Simulates direct calls to Supabase PostgREST (/rest/v1/*) that BYPASS the Next.js proxy.
 * Tests:
 * 1. Attacker (Mallory) directly calling PostgREST with a forged x-tenant-id header.
 * 2. Multi-tenant user (Alice) with different roles across organizations:
 *    - Tenant A: student
 *    - Tenant B: admin
 *    - Tenant C: non-member
 * 3. Banned user (Bob) attempting direct PostgREST access.
 * 4. Anonymous public visitor accessing catalog vs private data.
 * 5. Super admin cross-tenant access.
 */
import { describe, expect, it } from 'vitest'

interface TenantUser {
  userId: string
  tenantId: string
  role: 'student' | 'teacher' | 'admin'
  status: 'active' | 'banned' | 'removed'
}

interface SuperAdmin {
  userId: string
}

// In-memory simulation of PostgreSQL get_tenant_id() and get_tenant_role()
class PostgresContextSimulator {
  private tenantUsers: TenantUser[] = []
  private superAdmins: SuperAdmin[] = []

  constructor() {
    // Seed fixtures
    this.tenantUsers = [
      { userId: 'alice-id', tenantId: 'tenant-a', role: 'student', status: 'active' },
      { userId: 'alice-id', tenantId: 'tenant-b', role: 'admin', status: 'active' },
      { userId: 'bob-id', tenantId: 'tenant-a', role: 'student', status: 'banned' },
      { userId: 'mallory-id', tenantId: 'tenant-c', role: 'student', status: 'active' },
    ]
    this.superAdmins = [
      { userId: 'superadmin-id' },
    ]
  }

  // Exact implementation of 20261119130000_decouple_tenant_session_rls.sql
  getTenantId(authUid: string | null, requestHeaders: Record<string, string>, jwtClaims: Record<string, unknown>): string | null {
    // Branch 1: Anon
    if (!authUid) {
      return requestHeaders['x-tenant-id'] || '00000000-0000-0000-0000-000000000001'
    }

    // Branch 2: Authenticated user with x-tenant-id header
    const headerTenant = requestHeaders['x-tenant-id'] || null
    if (headerTenant) {
      const isMember = this.tenantUsers.some(
        tu => tu.userId === authUid && tu.tenantId === headerTenant && tu.status === 'active'
      )
      const isSuperAdmin = this.superAdmins.some(sa => sa.userId === authUid)

      if (isMember || isSuperAdmin) {
        return headerTenant
      }
    }

    // Branch 3: Fallback to JWT claim if valid active membership
    const jwtTenant = (jwtClaims.tenant_id as string) || null
    if (jwtTenant) {
      const isMember = this.tenantUsers.some(
        tu => tu.userId === authUid && tu.tenantId === jwtTenant && tu.status === 'active'
      )
      const isSuperAdmin = this.superAdmins.some(sa => sa.userId === authUid)

      if (isMember || isSuperAdmin) {
        return jwtTenant
      }
    }

    // Branch 4: Fail closed
    return null
  }

  getTenantRole(authUid: string | null, requestHeaders: Record<string, string>, jwtClaims: Record<string, unknown>): string {
    if (!authUid) return 'student'

    if (this.superAdmins.some(sa => sa.userId === authUid)) {
      return 'admin'
    }

    const activeTenant = this.getTenantId(authUid, requestHeaders, jwtClaims)
    if (!activeTenant) return 'student'

    const membership = this.tenantUsers.find(
      tu => tu.userId === authUid && tu.tenantId === activeTenant && tu.status === 'active'
    )

    return membership?.role ?? 'student'
  }

  // Simulate RLS query filter evaluation
  evaluateCoursesRls(
    authUid: string | null,
    requestHeaders: Record<string, string>,
    jwtClaims: Record<string, unknown>,
    courseRows: Array<{ id: string; tenantId: string; title: string }> = [
      { id: 'c1', tenantId: 'tenant-a', title: 'Tenant A Intro' },
      { id: 'c2', tenantId: 'tenant-b', title: 'Tenant B Advanced' },
      { id: 'c3', tenantId: 'tenant-c', title: 'Tenant C Basics' },
    ]
  ) {
    const activeTenant = this.getTenantId(authUid, requestHeaders, jwtClaims)
    if (!activeTenant) {
      return [] // fails closed
    }
    return courseRows.filter(c => c.tenantId === activeTenant)
  }
}

describe('M1 Slice 1.1 — Direct PostgREST Bypass & Multi-Org Role Verification', () => {
  const sim = new PostgresContextSimulator()

  const courses = [
    { id: 'c1', tenantId: 'tenant-a', title: 'Tenant A Intro' },
    { id: 'c2', tenantId: 'tenant-b', title: 'Tenant B Advanced' },
    { id: 'c3', tenantId: 'tenant-c', title: 'Tenant C Basics' },
  ]

  it('proves attacker Mallory directly calling PostgREST with forged x-tenant-id is blocked', () => {
    // Mallory holds a valid JWT for her own account (tenant-c)
    // She sends a direct curl request to PostgREST:
    // curl /rest/v1/courses -H "Authorization: Bearer <mallory>" -H "x-tenant-id: tenant-a"
    const authUid = 'mallory-id'
    const headers = { 'x-tenant-id': 'tenant-a' } // Spoofed!
    const claims = { sub: 'mallory-id', tenant_id: 'tenant-c' }

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    expect(resolvedTenant).not.toBe('tenant-a')
    // She does NOT belong to tenant-a, so header is rejected.
    // Her JWT claim is tenant-c (where she is active), so fallback resolves tenant-c.
    expect(resolvedTenant).toBe('tenant-c')

    // And if her JWT has no claim:
    const resolvedWithoutClaim = sim.getTenantId(authUid, headers, {})
    expect(resolvedWithoutClaim).toBeNull() // Fails closed!

    // Under RLS, she cannot see tenant-a courses
    const visible = sim.evaluateCoursesRls(authUid, headers, {})
    expect(visible.length).toBe(0)
  })

  it('verifies multi-tenant user Alice on Tenant A has student role and sees only Tenant A rows', () => {
    const authUid = 'alice-id'
    const headers = { 'x-tenant-id': 'tenant-a' }
    const claims = { sub: 'alice-id' } // No mutable tenant_id required in JWT

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    const resolvedRole = sim.getTenantRole(authUid, headers, claims)

    expect(resolvedTenant).toBe('tenant-a')
    expect(resolvedRole).toBe('student')

    const visible = sim.evaluateCoursesRls(authUid, headers, claims)
    expect(visible.map(c => c.id)).toEqual(['c1'])
  })

  it('verifies multi-tenant user Alice concurrently on Tenant B has admin role and sees only Tenant B rows', () => {
    const authUid = 'alice-id'
    const headers = { 'x-tenant-id': 'tenant-b' }
    const claims = { sub: 'alice-id' }

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    const resolvedRole = sim.getTenantRole(authUid, headers, claims)

    expect(resolvedTenant).toBe('tenant-b')
    expect(resolvedRole).toBe('admin')

    const visible = sim.evaluateCoursesRls(authUid, headers, claims)
    expect(visible.map(c => c.id)).toEqual(['c2'])
  })

  it('verifies Alice attempting to access Tenant C (where she is not a member) fails closed', () => {
    const authUid = 'alice-id'
    const headers = { 'x-tenant-id': 'tenant-c' }
    const claims = { sub: 'alice-id' }

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    expect(resolvedTenant).toBeNull()

    const visible = sim.evaluateCoursesRls(authUid, headers, claims)
    expect(visible.length).toBe(0)
  })

  it('verifies banned user Bob is denied access even when providing matching x-tenant-id', () => {
    const authUid = 'bob-id'
    const headers = { 'x-tenant-id': 'tenant-a' }
    const claims = { sub: 'bob-id', tenant_id: 'tenant-a' }

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    expect(resolvedTenant).toBeNull() // Fails closed for banned accounts!

    const visible = sim.evaluateCoursesRls(authUid, headers, claims)
    expect(visible.length).toBe(0)
  })

  it('verifies super admin can access any tenant via header', () => {
    const authUid = 'superadmin-id'
    const headers = { 'x-tenant-id': 'tenant-a' }
    const claims = { sub: 'superadmin-id' }

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    const resolvedRole = sim.getTenantRole(authUid, headers, claims)

    expect(resolvedTenant).toBe('tenant-a')
    expect(resolvedRole).toBe('admin')
  })

  it('verifies anonymous caller resolves requested tenant for catalog reads', () => {
    const authUid = null
    const headers = { 'x-tenant-id': 'tenant-b' }
    const claims = {}

    const resolvedTenant = sim.getTenantId(authUid, headers, claims)
    expect(resolvedTenant).toBe('tenant-b')

    const visible = sim.evaluateCoursesRls(authUid, headers, claims)
    expect(visible.map(c => c.id)).toEqual(['c2'])
  })
})
