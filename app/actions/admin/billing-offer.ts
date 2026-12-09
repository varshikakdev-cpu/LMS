'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId } from '@/lib/supabase/tenant'

/**
 * Mark the organization's billing-mode congratulations offer popup as seen/accepted
 * in `tenants.comped_notice_sent`. Scoped strictly to an admin of the current tenant.
 */
export async function dismissCompedOfferPopup(): Promise<{ ok: boolean }> {
  const [role, tenantId] = await Promise.all([getUserRole(), getCurrentTenantId()])
  if (role !== 'admin' || !tenantId) {
    return { ok: false }
  }

  const admin = createAdminClient()
  const { data: tenant } = await admin
    .from('tenants')
    .select('comped_notice_sent')
    .eq('id', tenantId)
    .maybeSingle()

  const existing =
    tenant?.comped_notice_sent &&
    typeof tenant.comped_notice_sent === 'object' &&
    !Array.isArray(tenant.comped_notice_sent)
      ? (tenant.comped_notice_sent as Record<string, unknown>)
      : {}

  const { error } = await admin
    .from('tenants')
    .update({
      comped_notice_sent: {
        ...existing,
        offer_popup_dismissed: true,
        offer_popup_seen_at: new Date().toISOString(),
      },
    })
    .eq('id', tenantId)

  if (error) {
    return { ok: false }
  }

  revalidatePath('/dashboard/admin')
  return { ok: true }
}
