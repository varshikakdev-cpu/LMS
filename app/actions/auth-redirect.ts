'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

export interface PostLoginDestination {
  path: string
  schoolSlug?: string
  isPlatformRoot?: boolean
  handoffToken?: string
  suspendedOrg?: string
}

/**
 * Returns whether the currently authenticated user is a platform Super Admin.
 * Used by client-side auth forms after sign-in to route Super Admins to
 * `/platform` when no explicit `next` / `redirectTo` path was requested.
 */
export async function checkCurrentUserIsSuperAdmin(): Promise<boolean> {
  return isSuperAdmin()
}

/**
 * Resolves a username (e.g. `sankar`) or email address to its auth email
 * so the login form can accept either an email or a username.
 */
export async function resolveLoginIdentifier(identifier: string): Promise<string> {
  const trimmed = identifier.trim()
  if (!trimmed || trimmed.includes('@')) {
    return trimmed
  }

  const envUsername = (process.env.SUPER_ADMIN_USERNAME || '').trim().toLowerCase()
  const envEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim()
  if (envUsername && envEmail && trimmed.toLowerCase() === envUsername) {
    return envEmail
  }

  const adminClient = createAdminClient()
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id')
    .ilike('username', trimmed)
    .maybeSingle()

  if (!profile?.id) {
    return trimmed
  }

  const { data: authUser } = await adminClient.auth.admin.getUserById(profile.id)
  return authUser?.user?.email || trimmed
}

/**
 * Generates a one-time magiclink token_hash for the currently authenticated user
 * so local development (`localhost` -> `<slug>.localhost`, where browsers do not
 * share host-only cookies across subdomains) can establish a session on the new
 * tenant subdomain via `/auth/confirm` without forcing a second login.
 */
export async function createLocalSubdomainHandoffToken(): Promise<string | null> {
  if (process.env.NODE_ENV === 'production') {
    return null
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user?.email) {
    return null
  }

  const adminClient = createAdminClient()
  const { data, error } = await adminClient.auth.admin.generateLink({
    type: 'magiclink',
    email: user.email,
  })

  if (error || !data.properties?.hashed_token) {
    return null
  }

  return data.properties.hashed_token
}

const ROLE_PRIORITY: Record<string, number> = {
  admin: 3,
  teacher: 2,
  student: 1,
}

/**
 * Resolves where an authenticated user should land after password sign-in when
 * no explicit `next` / `redirectTo` path was provided.
 *
 * - Super Admins on the root platform domain go to `/platform`.
 * - Organization creators/teachers/members signing in on the root domain
 *   (`localhost` / `lvh.me`) without an admin/teacher role there are sent to
 *   their organization's subdomain dashboard rather than landing as a default
 *   tenant student or bouncing to `/join-school`.
 */
export async function resolvePostLoginDestination(
  currentTenantId?: string | null,
  fallbackRole = 'student'
): Promise<PostLoginDestination> {
  const isDefaultTenant = !currentTenantId || currentTenantId === DEFAULT_TENANT_ID

  if (await isSuperAdmin()) {
    const handoffToken = !isDefaultTenant ? await createLocalSubdomainHandoffToken() : null
    return {
      path: '/platform',
      isPlatformRoot: !isDefaultTenant,
      ...(handoffToken ? { handoffToken } : {}),
    }
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { path: `/dashboard/${fallbackRole}` }
  }

  const adminClient = createAdminClient()
  const { data: memberships } = await adminClient
    .from('tenant_users')
    .select('tenant_id, role, tenants(slug, name, status)')
    .eq('user_id', user.id)
    .eq('status', 'active')

  const rows = (memberships ?? []).map((m) => {
    const tenantRow = (Array.isArray(m.tenants) ? m.tenants[0] : m.tenants) as {
      slug?: string | null
      name?: string | null
      status?: string | null
    } | null
    return {
      tenantId: m.tenant_id,
      role: m.role,
      slug: tenantRow?.slug ?? null,
      name: tenantRow?.name ?? null,
      tenantStatus: tenantRow?.status ?? 'active',
    }
  })

  if (!isDefaultTenant) {
    const match = rows.find((r) => r.tenantId === currentTenantId)
    if (match && match.tenantStatus === 'suspended') {
      return { path: '/auth/login', suspendedOrg: match.name || match.slug || 'this organization' }
    }
    return { path: `/dashboard/${match?.role || fallbackRole}` }
  }

  const defaultRow = rows.find((r) => r.tenantId === DEFAULT_TENANT_ID)
  const schoolRows = rows
    .filter((r) => r.tenantId !== DEFAULT_TENANT_ID && r.slug)
    .sort((a, b) => (ROLE_PRIORITY[b.role] ?? 0) - (ROLE_PRIORITY[a.role] ?? 0))

  const activeSchoolRows = schoolRows.filter((r) => r.tenantStatus === 'active')
  const suspendedSchool = schoolRows.find((r) => r.tenantStatus === 'suspended')

  const elevatedSchool = activeSchoolRows.find((r) => r.role === 'admin' || r.role === 'teacher')
  const targetSchool = elevatedSchool ?? (!defaultRow ? activeSchoolRows[0] : undefined)

  if (!targetSchool && suspendedSchool && !defaultRow) {
    return {
      path: '/auth/login',
      suspendedOrg: suspendedSchool.name || suspendedSchool.slug || 'this organization',
    }
  }

  if (targetSchool?.slug) {
    const handoffToken = (await createLocalSubdomainHandoffToken()) ?? undefined
    return {
      path: `/dashboard/${targetSchool.role}`,
      schoolSlug: targetSchool.slug,
      handoffToken,
    }
  }

  return { path: `/dashboard/${defaultRow?.role || fallbackRole}` }
}
