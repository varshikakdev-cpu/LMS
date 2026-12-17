'use server'

import { generateText, Output } from 'ai'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenant, getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { checkCourseLimit } from '@/app/actions/teacher/courses'
import { courseLimitMessage } from '@/lib/billing/plan-limit-error'
import {
  getDurableIdempotencyResult,
  hashIdempotencyPayload,
  saveDurableIdempotencyResult,
} from '@/lib/ai/idempotency'

const blueprintSchema = z.object({
  courseTitle: z.string().min(3).max(120),
  courseDescription: z.string().min(20).max(600),
  productName: z.string().min(3).max(120),
  lessons: z
    .array(
      z.object({
        title: z.string().min(3).max(150),
        contentStub: z.string().min(30).max(1500),
      }),
    )
    .min(2)
    .max(8),
  promoCopy: z.string().min(20).max(800),
})

export interface AcademyBlueprint {
  courseTitle: string
  courseDescription: string
  productName: string
  priceInr: number
  lessons: Array<{ title: string; contentStub: string }>
  promoCopy: string
}

export interface ProposeBlueprintResult {
  ok: boolean
  aiPowered: boolean
  blueprint?: AcademyBlueprint
  error?: string
}

export interface ExecuteBlueprintResult {
  ok: boolean
  courseId?: number
  productId?: number
  lessonCount?: number
  error?: string
}

async function requireAdminContext() {
  const [userId, tenantId, role, tenant] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
    getCurrentTenant(),
  ])
  if (!userId || role !== 'admin') {
    throw new Error('Forbidden: admin access required')
  }
  return { userId, tenantId, schoolName: tenant?.name || 'Our Academy' }
}

export async function proposeAcademyBlueprint(input: {
  topic: string
  audience: string
  durationDays: number
  priceInr: number
  language?: 'en' | 'es' | 'ta'
}): Promise<ProposeBlueprintResult> {
  const { userId, tenantId, schoolName } = await requireAdminContext()
  const topic = input.topic.trim()
  if (topic.length < 3) {
    return { ok: false, aiPowered: false, error: 'Please describe your program topic.' }
  }

  const days = Math.max(1, Math.min(365, Math.round(input.durationDays || 30)))
  const priceInr = Math.max(0, Math.round(input.priceInr || 0))
  const audience = input.audience.trim() || 'students'
  const language = input.language ?? 'en'
  const languageName =
    language === 'ta' ? 'Tamil (தமிழ்)' : language === 'es' ? 'Spanish (Español)' : 'English'

  try {
    const ai = createTenantAi(tenantId, { actorId: userId })
    const { model } = await ai.getModelForFeature('starter_course')
    const { output } = await generateText({
      model,
      output: Output.object({ schema: blueprintSchema }),
      system:
        `You design structured, approval-ready academy launch blueprints for educators in ${languageName}. Never invent fake testimonials or student counts.`,
      prompt: `Design a ${days}-day "${topic}" program for ${audience} at "${schoolName}" priced at ₹${priceInr} in ${languageName}.
Provide a clear course title, 2-3 sentence catalog description, product name, 4-6 sequential lessons with Markdown stubs, and concise promo copy in ${languageName}.`,
    })

    return {
      ok: true,
      aiPowered: true,
      blueprint: {
        ...output,
        priceInr,
      },
    }
  } catch {
    return {
      ok: true,
      aiPowered: false,
      blueprint: {
        courseTitle: `${days}-Day ${topic} Program`,
        courseDescription: `A structured ${days}-day ${topic} curriculum designed for ${audience} at ${schoolName}, combining guided lessons and hands-on practice.`,
        productName: `${topic} — ${days}-Day Cohort`,
        priceInr,
        lessons: [
          {
            title: `Module 1: Foundations of ${topic}`,
            contentStub: `## Overview\nIntroduce core concepts and setup for ${audience}.\n\n> TODO: Add lesson video or examples.`,
          },
          {
            title: `Module 2: Core Workflows & Practice`,
            contentStub: `## Guided Practice\nWalk through practical exercises step by step.\n\n> TODO: Attach starter files or checkpoint quiz.`,
          },
          {
            title: `Module 3: Applied Mini-Project`,
            contentStub: `## Project Brief\nApply everything learned in a real-world mini-project.\n\n> TODO: Define grading rubric.`,
          },
          {
            title: `Module 4: Assessment & Certification`,
            contentStub: `## Final Review\nReview key takeaways and complete the final assessment.\n\n> TODO: Link final exam and certificate.`,
          },
        ],
        promoCopy: `Admissions open at ${schoolName} for the ${days}-Day ${topic} Program for ${audience} (₹${priceInr.toLocaleString('en-IN')}). Message us to reserve your seat.`,
      },
    }
  }
}

const RECENT_ACADEMY_EXECUTIONS = new Map<
  string,
  { payloadHash: string; result: ExecuteBlueprintResult }
>()

export async function executeApprovedAcademyBlueprint(
  blueprint: AcademyBlueprint,
  idempotencyKey?: string,
): Promise<ExecuteBlueprintResult> {
  const { userId, tenantId } = await requireAdminContext()

  const parsed = blueprintSchema
    .extend({ priceInr: z.number().min(0).max(10_000_000) })
    .safeParse(blueprint)

  if (!parsed.success) {
    return { ok: false, error: 'Invalid blueprint fields. Please check title, description, and lessons.' }
  }

  const trimmedKey = idempotencyKey?.trim()
  const payloadHash = hashIdempotencyPayload(parsed.data)
  if (trimmedKey) {
    const cacheKey = `${tenantId}:${userId}:${trimmedKey}`
    const cached = RECENT_ACADEMY_EXECUTIONS.get(cacheKey)
    if (cached) {
      if (cached.payloadHash !== payloadHash) {
        return { ok: false, error: 'Idempotency key already used with a different blueprint payload.' }
      }
      if (cached.result.ok) return cached.result
    }
  }

  const admin = createAdminClient()

  if (trimmedKey) {
    const durableHit = await getDurableIdempotencyResult<ExecuteBlueprintResult>(admin, {
      scope: 'academy',
      tenantId,
      userId,
      idempotencyKey: trimmedKey,
      payload: parsed.data,
    })
    if (durableHit.hit) {
      if (durableHit.mismatch) {
        return { ok: false, error: 'Idempotency key already used with a different blueprint payload.' }
      }
      return durableHit.result
    }
  }

  const limit = await checkCourseLimit()
  if (!limit.canCreate) {
    return { ok: false, error: courseLimitMessage(limit) }
  }

  // Idempotency / double-submit guard: return recent matching draft course if created within 5 minutes
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()
  const { data: recentDuplicate } = await admin
    .from('courses')
    .select('course_id')
    .eq('tenant_id', tenantId)
    .eq('author_id', userId)
    .eq('title', parsed.data.courseTitle.trim())
    .eq('status', 'draft')
    .gte('created_at', fiveMinutesAgo)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (recentDuplicate?.course_id) {
    return {
      ok: true,
      courseId: recentDuplicate.course_id,
      lessonCount: parsed.data.lessons.length,
    }
  }

  // Ensure author profile row exists for FK
  await admin
    .from('profiles')
    .upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })

  // 1. Create DRAFT course (never auto-published)
  const { data: course, error: courseErr } = await admin
    .from('courses')
    .insert({
      title: parsed.data.courseTitle.trim(),
      description: parsed.data.courseDescription.trim(),
      thumbnail_url: null,
      category_id: null,
      author_id: userId,
      tenant_id: tenantId,
      status: 'draft',
    })
    .select('course_id')
    .single()

  if (courseErr || !course) {
    return { ok: false, error: courseErr?.message || 'Could not create draft course' }
  }

  // 2. Create DRAFT lessons
  const lessonRows = parsed.data.lessons.map((l, idx) => ({
    course_id: course.course_id,
    tenant_id: tenantId,
    title: l.title.trim(),
    description: null,
    content: l.contentStub.trim(),
    video_url: null,
    sequence: idx + 1,
    status: 'draft' as const,
    publish_at: null,
  }))

  const { error: lessonsErr } = await admin.from('lessons').insert(lessonRows)
  if (lessonsErr) {
    await admin.from('courses').delete().eq('course_id', course.course_id).eq('tenant_id', tenantId)
    return { ok: false, error: lessonsErr.message }
  }

  // 3. Create INACTIVE product (never auto-activated for sale) + link to course
  let productId: number | undefined
  if (parsed.data.priceInr > 0) {
    const { data: product, error: prodErr } = await admin
      .from('products')
      .insert({
        name: parsed.data.productName.trim(),
        description: parsed.data.courseDescription.trim(),
        price: parsed.data.priceInr,
        currency: 'INR',
        payment_provider: 'manual',
        status: 'inactive',
        tenant_id: tenantId,
      })
      .select('product_id')
      .single()

    if (prodErr || !product?.product_id) {
      await admin.from('courses').delete().eq('course_id', course.course_id).eq('tenant_id', tenantId)
      return { ok: false, error: prodErr?.message || 'Could not create draft product' }
    }

    productId = product.product_id
    const { error: linkErr } = await admin.from('product_courses').insert({
      product_id: product.product_id,
      course_id: course.course_id,
    })
    if (linkErr) {
      await admin.from('products').delete().eq('product_id', product.product_id).eq('tenant_id', tenantId)
      await admin.from('courses').delete().eq('course_id', course.course_id).eq('tenant_id', tenantId)
      return { ok: false, error: linkErr.message }
    }
  }

  revalidatePath('/[locale]/dashboard/teacher/courses', 'page')
  revalidatePath('/[locale]/dashboard/admin/courses', 'page')
  revalidatePath('/[locale]/dashboard/admin/products', 'page')

  const result: ExecuteBlueprintResult = {
    ok: true,
    courseId: course.course_id,
    productId,
    lessonCount: lessonRows.length,
  }
  if (trimmedKey) {
    RECENT_ACADEMY_EXECUTIONS.set(`${tenantId}:${userId}:${trimmedKey}`, {
      payloadHash,
      result,
    })
    await saveDurableIdempotencyResult(admin, {
      scope: 'academy',
      tenantId,
      userId,
      idempotencyKey: trimmedKey,
      payload: parsed.data,
      result,
    })
  }
  return result
}
