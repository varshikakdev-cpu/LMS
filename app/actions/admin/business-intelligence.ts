'use server'

import { generateText } from 'ai'
import { z } from 'zod'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { aiActionError } from '@/lib/ai/action-error'
import {
  buildFallbackBiBriefing,
  type EducationBiMetrics,
} from '@/lib/bi/education-bi'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

const biMetricsSchema = z.object({
  funnel: z.object({
    totalLeads: z.number().nonnegative(),
    convertedLeads: z.number().nonnegative(),
    leadConversionRatePct: z.number().nonnegative(),
    activeEnrollments: z.number().nonnegative(),
    paidTransactionCount: z.number().nonnegative(),
    netRevenueCents: z.number(),
    currency: z.string().min(1).max(10),
  }),
  retention: z.object({
    distinctActiveLearners: z.number().nonnegative(),
    learnersWithProgress: z.number().nonnegative(),
    zeroProgressLearners: z.number().nonnegative(),
    overallCompletionRatePct: z.number().nonnegative(),
    avgExamScorePct: z.number().nullable(),
  }),
  topCourses: z.array(
    z.object({
      courseId: z.number(),
      title: z.string(),
      enrollments: z.number(),
      completionRatePct: z.number(),
    }),
  ),
  attentionCourses: z.array(
    z.object({
      courseId: z.number(),
      title: z.string(),
      enrollments: z.number(),
      completionRatePct: z.number(),
    }),
  ),
})

export async function generateExecutiveBiBriefingAction(
  metrics: EducationBiMetrics,
): Promise<{
  ok: boolean
  briefing?: string
  aiGenerated?: boolean
  fallbackReason?: string
  error?: string
}> {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getUserRole(),
  ])

  if (!userId || !tenantId || role !== 'admin') {
    return { ok: false, error: 'Unauthorized: admin access required' }
  }

  const parsed = biMetricsSchema.safeParse(metrics)
  if (!parsed.success) {
    return { ok: false, error: 'Invalid business intelligence metrics payload.' }
  }

  const ai = createTenantAi(tenantId, { actorId: userId })
  try {
    const { model } = await ai.getModelForFeature('starter_course')
    const { text } = await generateText({
      model,
      system:
        'You are an Education Business Intelligence analyst for an online academy. Summarize ONLY the verified metrics provided in the prompt in 3 concise paragraphs (Admissions & Revenue, Learning Retention, Recommended Next Actions). Never invent or extrapolate numbers not present in the input.',
      prompt: `Verified Tenant BI Metrics (JSON):\n${JSON.stringify(parsed.data, null, 2)}`,
    })

    const trimmed = text.trim()
    if (trimmed) {
      return { ok: true, briefing: trimmed, aiGenerated: true }
    }
  } catch (err) {
    const aiErr = await aiActionError(err, {
      tenantId,
      feature: 'starter_course',
      role: 'admin',
      actorId: userId,
      providerId: ai.lastProviderId(),
    })
    return {
      ok: true,
      briefing: buildFallbackBiBriefing(parsed.data),
      aiGenerated: false,
      fallbackReason:
        aiErr?.message ??
        (err instanceof Error ? err.message : 'AI provider unavailable; generated deterministic BI summary.'),
    }
  }

  return {
    ok: true,
    briefing: buildFallbackBiBriefing(parsed.data),
    aiGenerated: false,
    fallbackReason: 'Deterministic BI summary generated.',
  }
}
