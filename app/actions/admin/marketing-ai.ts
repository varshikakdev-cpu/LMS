'use server'

import { generateText } from 'ai'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenant, getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

export type CampaignChannel = 'whatsapp' | 'instagram' | 'email'

export interface CampaignDraftResult {
  ok: boolean
  aiPowered: boolean
  subject?: string
  body: string
  error?: string
}

export interface AcademyPlanResult {
  ok: boolean
  aiPowered: boolean
  plan: string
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

export async function generateCampaignDraft(input: {
  channel: CampaignChannel
  topic: string
  offer?: string
}): Promise<CampaignDraftResult> {
  const { userId, tenantId, schoolName } = await requireAdminContext()
  const topic = input.topic.trim()
  if (topic.length < 3) {
    return { ok: false, aiPowered: false, body: '', error: 'Please enter a course or campaign topic.' }
  }

  const offer = input.offer?.trim() || ''

  try {
    const ai = createTenantAi(tenantId, { actorId: userId })
    const { model } = await ai.getModelForFeature('starter_course')
    const { text } = await generateText({
      model,
      prompt: `Write a concise, consent-based ${input.channel} promotional draft for "${schoolName}".
Topic: ${topic}
${offer ? `Offer/Price: ${offer}` : ''}
Rules:
- Keep it honest, clear, and non-spammy.
- Include a clear call to action.
- If channel is email, start line 1 with "Subject: <subject>" then a blank line and body.
- Do not invent fake student counts or testimonials.`,
    })

    if (input.channel === 'email') {
      const match = /^Subject:\s*(.+)\n+([\s\S]*)$/i.exec(text.trim())
      if (match) {
        return { ok: true, aiPowered: true, subject: match[1].trim(), body: match[2].trim() }
      }
    }
    return { ok: true, aiPowered: true, body: text.trim() }
  } catch {
    // Clean deterministic template fallback when school BYOK AI key is not configured
    if (input.channel === 'email') {
      return {
        ok: true,
        aiPowered: false,
        subject: `Enroll in ${topic} at ${schoolName}`,
        body: `Hi,\n\nWe are excited to invite you to ${topic} at ${schoolName}.${offer ? `\n\nDetails: ${offer}` : ''}\n\nReply to this email or visit our website to reserve your seat.\n\nReply STOP to unsubscribe from future updates.`,
      }
    }
    if (input.channel === 'whatsapp') {
      return {
        ok: true,
        aiPowered: false,
        body: `Hello from ${schoolName}! Admissions are open for *${topic}*.${offer ? ` (${offer})` : ''} Reply here if you would like syllabus details or a counselling call.`,
      }
    }
    return {
      ok: true,
      aiPowered: false,
      body: `New at ${schoolName}: ${topic}${offer ? ` — ${offer}` : ''}. Link in bio to view the full curriculum and enroll!`,
    }
  }
}

export async function generateAcademyLaunchPlan(input: {
  topic: string
  audience: string
  durationDays: number
  priceInr: number
}): Promise<AcademyPlanResult> {
  const { userId, tenantId, schoolName } = await requireAdminContext()
  const topic = input.topic.trim()
  if (topic.length < 3) {
    return { ok: false, aiPowered: false, plan: '', error: 'Please describe your academy topic.' }
  }

  const days = Math.max(1, Math.min(365, Math.round(input.durationDays || 30)))
  const price = Math.max(0, Math.round(input.priceInr || 0))
  const audience = input.audience.trim() || 'students'

  try {
    const ai = createTenantAi(tenantId, { actorId: userId })
    const { model } = await ai.getModelForFeature('starter_course')
    const { text } = await generateText({
      model,
      prompt: `Create a practical, approval-ready launch blueprint for "${schoolName}".
Goal: ${days}-day ${topic} program for ${audience}, priced at ₹${price}.
Include:
1. 4-week curriculum structure
2. Lead capture & counselling workflow (using CRM & Enquiries)
3. Launch week announcement checklist (Instagram, WhatsApp opt-in, Email)
4. First-week student onboarding checklist.`,
    })
    return { ok: true, aiPowered: true, plan: text.trim() }
  } catch {
    return {
      ok: true,
      aiPowered: false,
      plan: [
        `# ${schoolName} — ${days}-Day ${topic} Launch Blueprint (₹${price.toLocaleString('en-IN')})`,
        `Target Audience: ${audience}`,
        '',
        '## 1. Curriculum & Assessment Setup',
        '- Create draft course via Courses -> New (or AI Course Architect).',
        '- Add 4 weekly modules with 1 practical assignment + 1 checkpoint quiz per module.',
        '',
        '## 2. Pricing & Checkout',
        `- Create a Product priced at ₹${price.toLocaleString('en-IN')} (INR) with UPI / Razorpay / Manual payment enabled.`,
        '',
        '## 3. Enquiries & Onboarding',
        '- Share your school landing page URL so enquiries flow into Dashboard -> CRM & Enquiries.',
        '- Schedule an orientation live class in Online Meets.',
      ].join('\n'),
    }
  }
}
