'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenant, getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getTenantAiEnabled } from '@/lib/ai/ui-flags'

const WORKSPACE_SETTING_KEY = 'academy_workspace_state'

const workspaceRefSchema = z.object({
  objective: z.string().trim().min(5).max(500),
  subject: z.string().trim().max(120).optional(),
  audience: z.string().trim().max(120).optional(),
  language: z.enum(['en', 'es', 'ta']).optional(),
  duration: z.string().trim().max(80).optional(),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  priceInr: z.number().min(0).max(10_000_000).optional(),
  courseId: z.number().int().positive().nullable().optional(),
  productId: z.number().int().positive().nullable().optional(),
  pageSlug: z.string().trim().max(160).nullable().optional(),
})

export interface AcademyWorkspaceRef {
  objective: string
  subject?: string
  audience?: string
  language?: 'en' | 'es' | 'ta'
  duration?: string
  difficulty?: 'beginner' | 'intermediate' | 'advanced'
  priceInr?: number
  courseId?: number | null
  productId?: number | null
  pageSlug?: string | null
  updatedAt: string
}

export interface ReadinessCheckItem {
  id: string
  label: string
  category: 'mandatory' | 'recommended'
  passed: boolean
  detail: string
  actionLabel: string
  actionHref: string
}

export interface AcademyWorkspaceState {
  tenantName: string
  tenantSlug: string
  aiProviderConfigured: boolean
  workspaceRef: AcademyWorkspaceRef | null
  course: {
    courseId: number
    title: string
    status: string
    lessonCount: number
    publishedLessonCount: number
  } | null
  product: {
    productId: number
    name: string
    price: number
    currency: string
    status: string
    paymentProvider: string | null
  } | null
  landingPage: {
    pageId: string
    slug: string
    title: string
    isPublished: boolean
  } | null
  aristotle: {
    configured: boolean
    enabled: boolean
  }
  marketing: {
    socialOrPromoConfigured: boolean
  }
  crm: {
    leadCount: number
  }
  payments: {
    stripeConfigured: boolean
    razorpayConfigured: boolean
    manualAvailable: boolean
  }
  readinessChecks: ReadinessCheckItem[]
  mandatoryBlockers: number
  readyToLaunch: boolean
}

async function requireAdminContext() {
  const [userId, tenantId, role, tenant] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
    getCurrentTenant(),
  ])
  if (!userId || role !== 'admin') {
    throw new Error('Unauthorized: admin access required')
  }
  return { userId, tenantId, tenant }
}

export async function getAcademyWorkspaceState(): Promise<AcademyWorkspaceState> {
  const { tenantId, tenant } = await requireAdminContext()
  const admin = createAdminClient()

  const [settingRes, aiProviderConfigured, marketingRes, crmRes] = await Promise.all([
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .eq('setting_key', WORKSPACE_SETTING_KEY)
      .maybeSingle(),
    getTenantAiEnabled(),
    admin
      .from('tenant_settings')
      .select('setting_key, setting_value')
      .eq('tenant_id', tenantId)
      .in('setting_key', [
        'marketing_instagram',
        'marketing_whatsapp',
        'marketing_promo_enabled',
      ]),
    admin
      .from('education_leads')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId),
  ])

  const rawRef = settingRes.data?.setting_value as AcademyWorkspaceRef | undefined
  const workspaceRef = rawRef && typeof rawRef.objective === 'string' ? rawRef : null

  let course: AcademyWorkspaceState['course'] = null
  if (workspaceRef?.courseId) {
    const { data: courseRow } = await admin
      .from('courses')
      .select('course_id, title, status')
      .eq('course_id', workspaceRef.courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (courseRow) {
      const { data: lessonRows } = await admin
        .from('lessons')
        .select('id, status')
        .eq('course_id', courseRow.course_id)
        .eq('tenant_id', tenantId)

      const allLessons = lessonRows ?? []
      course = {
        courseId: courseRow.course_id,
        title: courseRow.title,
        status: courseRow.status,
        lessonCount: allLessons.length,
        publishedLessonCount: allLessons.filter((l) => l.status === 'published').length,
      }
    }
  }

  let product: AcademyWorkspaceState['product'] = null
  if (workspaceRef?.productId) {
    const { data: prodRow } = await admin
      .from('products')
      .select('product_id, name, price, currency, status, payment_provider')
      .eq('product_id', workspaceRef.productId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (prodRow) {
      product = {
        productId: prodRow.product_id,
        name: prodRow.name,
        price: Number(prodRow.price ?? 0),
        currency: prodRow.currency ?? 'INR',
        status: prodRow.status,
        paymentProvider: prodRow.payment_provider ?? null,
      }
    }
  }

  let landingPage: AcademyWorkspaceState['landingPage'] = null
  if (workspaceRef?.courseId) {
    const { data: pageRow } = await admin
      .from('landing_pages')
      .select('page_id, slug, title, is_published')
      .eq('tenant_id', tenantId)
      .ilike('slug', workspaceRef.pageSlug || `course-${workspaceRef.courseId}%`)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (pageRow) {
      landingPage = {
        pageId: pageRow.page_id,
        slug: pageRow.slug,
        title: pageRow.title,
        isPublished: Boolean(pageRow.is_published),
      }
    }
  }

  let aristotle = { configured: false, enabled: false }
  if (course) {
    const { data: tutorRow } = await admin
      .from('course_ai_tutors')
      .select('id, enabled')
      .eq('course_id', course.courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (tutorRow) {
      aristotle = { configured: true, enabled: Boolean(tutorRow.enabled) }
    }
  }

  const marketingConfigured = (marketingRes.data ?? []).some((row) => {
    const v = row.setting_value as { value?: string; enabled?: boolean } | null
    return Boolean(v?.enabled || (typeof v?.value === 'string' && v.value.trim().length > 0))
  })

  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY)
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  const payments = {
    stripeConfigured,
    razorpayConfigured,
    manualAvailable: true,
  }

  const courseEditorHref = course
    ? `/dashboard/teacher/courses/ai?courseId=${course.courseId}`
    : '/dashboard/teacher/courses/ai'
  const pageArchitectHref = course
    ? `/dashboard/admin/landing-page?newForCourse=${course.courseId}`
    : '/dashboard/admin/landing-page'
  const productHref = product
    ? `/dashboard/admin/products/${product.productId}/edit`
    : '/dashboard/admin/products/new'

  const readinessChecks: ReadinessCheckItem[] = [
    {
      id: 'academy_blueprint',
      label: 'Academy Objective & Draft Course',
      category: 'mandatory',
      passed: Boolean(course && course.lessonCount > 0),
      detail: course
        ? `${course.title} (${course.lessonCount} lessons, ${course.status})`
        : 'Generate and approve an academy blueprint to create your draft course.',
      actionLabel: course ? 'Refine in Course Architect' : 'Create Blueprint',
      actionHref: courseEditorHref,
    },
    {
      id: 'course_published',
      label: 'Course & Lessons Published',
      category: 'mandatory',
      passed: Boolean(course && course.status === 'published' && course.publishedLessonCount > 0),
      detail: course
        ? `${course.publishedLessonCount}/${course.lessonCount} lessons published · course is ${course.status}`
        : 'Publish your course and at least one lesson before student enrollment.',
      actionLabel: 'Manage Course',
      actionHref: course ? `/dashboard/teacher/courses/${course.courseId}` : '/dashboard/teacher/courses',
    },
    {
      id: 'academy_page',
      label: 'Academy Landing Page Draft / Published',
      category: 'recommended',
      passed: Boolean(landingPage),
      detail: landingPage
        ? `/${landingPage.slug} (${landingPage.isPublished ? 'Published' : 'Draft'})`
        : 'Create a course sales page in Page Architect without overwriting your main site.',
      actionLabel: landingPage ? 'Edit Page' : 'Open Page Architect',
      actionHref: pageArchitectHref,
    },
    {
      id: 'commercial_product',
      label: 'Commercial Product & Pricing',
      category: 'recommended',
      passed: Boolean(product && product.status === 'active'),
      detail: product
        ? `${product.name} (${product.currency} ${product.price}) · ${product.status}`
        : 'Create and activate a product when ready to accept student payments.',
      actionLabel: product ? 'Configure Product' : 'Create Product',
      actionHref: productHref,
    },
    {
      id: 'payment_gateway',
      label: 'Online Payment Gateway (Stripe / Razorpay)',
      category: 'recommended',
      passed: stripeConfigured || razorpayConfigured,
      detail:
        stripeConfigured || razorpayConfigured
          ? `Active: ${[stripeConfigured ? 'Stripe' : null, razorpayConfigured ? 'Razorpay' : null].filter(Boolean).join(' + ')}`
          : 'No online gateway keys detected in env; manual payment requests remain available.',
      actionLabel: 'Payment Settings',
      actionHref: '/dashboard/admin/monetization',
    },
    {
      id: 'aristotle_tutor',
      label: 'Aristotle AI Tutor & Provider',
      category: 'recommended',
      passed: aiProviderConfigured && (!course || aristotle.enabled),
      detail: !aiProviderConfigured
        ? 'Configure a tenant AI provider (BYOK) or platform AI key to enable AI Tutor.'
        : aristotle.enabled
          ? 'Enabled for this course and ready for enrolled students.'
          : 'AI provider ready; enable Aristotle Tutor inside course settings if desired.',
      actionLabel: 'AI Settings',
      actionHref: '/dashboard/admin/settings/ai',
    },
    {
      id: 'marketing_crm',
      label: 'Marketing & Lead Capture',
      category: 'recommended',
      passed: marketingConfigured || (crmRes.count ?? 0) > 0,
      detail: `${marketingConfigured ? 'Channels configured' : 'No channels configured yet'} · ${crmRes.count ?? 0} CRM leads`,
      actionLabel: 'Open Marketing',
      actionHref: '/dashboard/admin/marketing',
    },
  ]

  const mandatoryBlockers = readinessChecks.filter(
    (c) => c.category === 'mandatory' && !c.passed,
  ).length

  return {
    tenantName: tenant?.name ?? 'Your Academy',
    tenantSlug: tenant?.slug ?? 'default',
    aiProviderConfigured,
    workspaceRef,
    course,
    product,
    landingPage,
    aristotle,
    marketing: { socialOrPromoConfigured: marketingConfigured },
    crm: { leadCount: crmRes.count ?? 0 },
    payments,
    readinessChecks,
    mandatoryBlockers,
    readyToLaunch: mandatoryBlockers === 0,
  }
}

export async function saveAcademyWorkspaceRef(
  input: z.input<typeof workspaceRefSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requireAdminContext()
  const parsed = workspaceRefSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Invalid academy workspace parameters.' }
  }

  const admin = createAdminClient()

  // Verify tenant ownership of referenced course/product IDs (tenant isolation)
  if (parsed.data.courseId) {
    const { data: ownCourse } = await admin
      .from('courses')
      .select('course_id')
      .eq('course_id', parsed.data.courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (!ownCourse) {
      return { ok: false, error: 'Referenced course not found in this organization.' }
    }
  }

  if (parsed.data.productId) {
    const { data: ownProduct } = await admin
      .from('products')
      .select('product_id')
      .eq('product_id', parsed.data.productId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (!ownProduct) {
      return { ok: false, error: 'Referenced product not found in this organization.' }
    }
  }

  const payload: AcademyWorkspaceRef = {
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  }

  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: WORKSPACE_SETTING_KEY,
      setting_value: payload,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath('/[locale]/dashboard/admin/academy', 'page')
  return { ok: true }
}

export async function clearAcademyWorkspaceRef(): Promise<{ ok: boolean }> {
  const { tenantId } = await requireAdminContext()
  const admin = createAdminClient()
  await admin
    .from('tenant_settings')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('setting_key', WORKSPACE_SETTING_KEY)

  revalidatePath('/[locale]/dashboard/admin/academy', 'page')
  return { ok: true }
}
