'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getUserRole, isSuperAdmin } from '@/lib/supabase/get-user-role'

const saasProductFieldsSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,40}$/, 'Slug must be 2–40 lowercase letters, numbers, or hyphens'),
  name: z.string().trim().min(2).max(80),
  appUrl: z.string().trim().url('Enter a valid URL (https://...)'),
  commissionType: z.enum(['recurring', 'one_time']),
  defaultCommissionPercent: z.number().min(0).max(50),
  holdDays: z.number().int().min(0).max(90),
  tagline: z.string().trim().max(140).optional(),
  featuredInLms: z.boolean().optional(),
})

const createSaasProductSchema = saasProductFieldsSchema.extend({
  scope: z.enum(['platform', 'school']).optional().default('platform'),
})

const updateSaasProductSchema = saasProductFieldsSchema.extend({
  id: z.string().uuid(),
})

export interface SaasProductRecord {
  id: string
  tenant_id: string | null
  slug: string
  name: string
  app_url: string
  tagline: string | null
  featured_in_lms: boolean
  commission_type: 'recurring' | 'one_time'
  default_commission_percent: number
  hold_days: number
  status: 'active' | 'paused'
  created_at: string
}

const MAX_SCHOOL_PRODUCTS = 10
const MAX_SCHOOL_FEATURED = 6

async function resolveScopeContext(scope: 'platform' | 'school') {
  if (scope === 'platform') {
    if (!(await isSuperAdmin())) return null
    return { tenantId: null as string | null }
  }
  const role = await getUserRole()
  if (role !== 'admin') return null
  const tenantId = await getCurrentTenantId()
  return { tenantId }
}

function revalidateAllSaasViews() {
  revalidatePath('/platform/referrals')
  revalidatePath('/dashboard/admin/referrals')
  revalidatePath('/dashboard/student/browse')
  revalidatePath('/dashboard/admin')
  revalidatePath('/dashboard/teacher')
}

export async function createSaasProduct(input: z.input<typeof createSaasProductSchema>) {
  const parsed = createSaasProductSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid SaaS product' }
  }

  const d = parsed.data
  const ctx = await resolveScopeContext(d.scope)
  if (!ctx) {
    return { success: false as const, error: 'Forbidden' }
  }

  const admin = createAdminClient()

  if (d.scope === 'school' && ctx.tenantId) {
    const { count } = await admin
      .from('platform_saas_products')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
    if ((count ?? 0) >= MAX_SCHOOL_PRODUCTS) {
      return { success: false as const, error: `Organizations can register up to ${MAX_SCHOOL_PRODUCTS} SaaS products.` }
    }
  }

  const { data, error } = await admin
    .from('platform_saas_products')
    .insert({
      tenant_id: ctx.tenantId,
      slug: d.slug,
      name: d.name,
      app_url: d.appUrl,
      tagline: d.tagline || null,
      featured_in_lms: d.featuredInLms ?? false,
      commission_type: d.commissionType,
      default_commission_percent: d.defaultCommissionPercent,
      hold_days: d.holdDays,
      status: 'active',
    })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      return { success: false as const, error: `Product slug "${d.slug}" already exists` }
    }
    return { success: false as const, error: error.message }
  }

  revalidateAllSaasViews()
  return { success: true as const, data }
}

async function verifyProductOwnership(productId: string) {
  const admin = createAdminClient()
  const { data: product } = await admin
    .from('platform_saas_products')
    .select('id, tenant_id')
    .eq('id', productId)
    .maybeSingle()

  if (!product) return { error: 'Product not found' as const }

  if (product.tenant_id === null) {
    if (!(await isSuperAdmin())) return { error: 'Forbidden' as const }
    return { admin, product }
  }

  const role = await getUserRole()
  const tenantId = await getCurrentTenantId()
  if (role !== 'admin' || product.tenant_id !== tenantId) {
    return { error: 'Forbidden' as const }
  }
  return { admin, product }
}

export async function toggleSaasProductStatus(productId: string, nextStatus: 'active' | 'paused') {
  const check = await verifyProductOwnership(productId)
  if ('error' in check) return { success: false as const, error: check.error }

  const { error } = await check.admin
    .from('platform_saas_products')
    .update({ status: nextStatus })
    .eq('id', productId)

  if (error) return { success: false as const, error: error.message }

  revalidateAllSaasViews()
  return { success: true as const }
}

export async function toggleSaasProductFeatured(productId: string, featured: boolean) {
  const check = await verifyProductOwnership(productId)
  if ('error' in check) return { success: false as const, error: check.error }

  if (featured && check.product.tenant_id) {
    const { count } = await check.admin
      .from('platform_saas_products')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', check.product.tenant_id)
      .eq('featured_in_lms', true)
    if ((count ?? 0) >= MAX_SCHOOL_FEATURED) {
      return {
        success: false as const,
        error: `You can feature up to ${MAX_SCHOOL_FEATURED} SaaS tools in your school at once.`,
      }
    }
  }

  const { error } = await check.admin
    .from('platform_saas_products')
    .update({ featured_in_lms: featured })
    .eq('id', productId)

  if (error) return { success: false as const, error: error.message }

  revalidateAllSaasViews()
  return { success: true as const }
}

export async function updateSaasProduct(input: z.input<typeof updateSaasProductSchema>) {
  const parsed = updateSaasProductSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid SaaS product' }
  }

  const d = parsed.data
  const check = await verifyProductOwnership(d.id)
  if ('error' in check) return { success: false as const, error: check.error }

  if (d.featuredInLms && check.product.tenant_id) {
    const { data: current } = await check.admin
      .from('platform_saas_products')
      .select('featured_in_lms')
      .eq('id', d.id)
      .maybeSingle()

    if (!current?.featured_in_lms) {
      const { count } = await check.admin
        .from('platform_saas_products')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', check.product.tenant_id)
        .eq('featured_in_lms', true)
      if ((count ?? 0) >= MAX_SCHOOL_FEATURED) {
        return {
          success: false as const,
          error: `You can feature up to ${MAX_SCHOOL_FEATURED} SaaS tools in your school at once.`,
        }
      }
    }
  }

  const { data, error } = await check.admin
    .from('platform_saas_products')
    .update({
      slug: d.slug,
      name: d.name,
      app_url: d.appUrl,
      tagline: d.tagline || null,
      featured_in_lms: d.featuredInLms ?? false,
      commission_type: d.commissionType,
      default_commission_percent: d.defaultCommissionPercent,
      hold_days: d.holdDays,
    })
    .eq('id', d.id)
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      return { success: false as const, error: `Product slug "${d.slug}" already exists` }
    }
    return { success: false as const, error: error.message }
  }

  revalidateAllSaasViews()
  return { success: true as const, data }
}

export async function deleteSaasProduct(productId: string) {
  const check = await verifyProductOwnership(productId)
  if ('error' in check) return { success: false as const, error: check.error }

  const { error } = await check.admin
    .from('platform_saas_products')
    .delete()
    .eq('id', productId)

  if (error) return { success: false as const, error: error.message }

  revalidateAllSaasViews()
  return { success: true as const }
}
