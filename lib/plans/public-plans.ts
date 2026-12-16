import { unstable_cache } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'

async function fetchActivePlatformPlans() {
  const adminClient = createAdminClient()
  const { data, error } = await adminClient
    .from('platform_plans')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .limit(20)
  if (error) {
    console.error('[public-plans] failed to load platform_plans:', error.message)
    throw new Error(error.message)
  }
  return data || []
}

const cachedPlatformPlans = unstable_cache(fetchActivePlatformPlans, ['public-platform-plans'], {
  revalidate: 300,
  tags: ['platform-plans'],
})

/**
 * Active platform plans cached for 5 minutes so /platform-pricing and
 * root-domain /pricing respond without a cold DB query on every hit.
 * Falls back safely to `[]` without poisoning the cache if the DB errors.
 */
export async function getPublicPlatformPlans() {
  try {
    if (process.env.VITEST) {
      return await fetchActivePlatformPlans()
    }
    const plans = await cachedPlatformPlans()
    if (!plans || plans.length === 0) {
      return await fetchActivePlatformPlans()
    }
    return plans
  } catch {
    return []
  }
}
