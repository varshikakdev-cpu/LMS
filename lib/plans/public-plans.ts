import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'

async function fetchActivePlatformPlans() {
  const adminClient = createAdminClient()
  const { data } = await adminClient
    .from('platform_plans')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
  return data || []
}

const cachedPlatformPlans = unstable_cache(fetchActivePlatformPlans, ['public-platform-plans'], {
  revalidate: 300,
  tags: ['platform-plans'],
})

/**
 * Active platform plans cached for 5 minutes so /platform-pricing and
 * root-domain /pricing respond without a cold DB query on every hit.
 */
export async function getPublicPlatformPlans() {
  if (process.env.VITEST) {
    return fetchActivePlatformPlans()
  }
  return cachedPlatformPlans()
}
