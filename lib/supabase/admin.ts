import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { getUserRole } from './get-user-role'
import { getCurrentTenantId, getCurrentUserId } from './tenant'

/**
 * Creates a Supabase client with service role permissions.
 * WARNING: This bypasses Row Level Security. Only use after verifying admin access
 * or in authorized system processes and background jobs.
 */
export function createAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

  if (!serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for admin operations')
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  })
}

/**
 * Verifies that the current user has admin role for the current tenant.
 * Throws an error if the user is not authenticated or not an admin.
 * Returns verified session context { userId, tenantId, role: 'admin' }.
 */
export async function verifyAdminAccess(): Promise<{ userId: string; tenantId: string; role: 'admin' }> {
  const userId = await getCurrentUserId()
  if (!userId) {
    throw new Error('Unauthorized: Authentication required')
  }

  const role = await getUserRole()
  if (role !== 'admin') {
    throw new Error('Unauthorized: Admin access required')
  }

  const tenantId = await getCurrentTenantId()
  return { userId, tenantId, role: 'admin' }
}

/**
 * Type for server action results
 */
export type ActionResult<T = unknown> =
  | { success: true; data?: T }
  | { success: false; error: string }
