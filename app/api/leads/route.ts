import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { rateLimit } from '@/lib/rate-limit'
import { buildConsentSettingKey } from '@/lib/marketing/unsubscribe-token'

const leadRateLimiter = rateLimit({
  interval: 60 * 1000,
  uniqueTokenPerInterval: 2000,
})

const leadSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional(),
  courseId: z.coerce.number().int().positive().optional(),
  notes: z.string().trim().max(1000).optional(),
  source: z.string().trim().max(40).optional(),
  marketingOptIn: z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous'
  try {
    await leadRateLimiter.check(10, ip)
  } catch {
    return NextResponse.json({ error: 'Too many enquiries. Please wait a minute.' }, { status: 429 })
  }

  const parsed = leadSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid enquiry details' }, { status: 400 })
  }

  const tenantId = await getCurrentTenantId()
  const admin = createAdminClient()

  if (parsed.data.courseId) {
    const { data: course } = await admin
      .from('courses')
      .select('course_id')
      .eq('course_id', parsed.data.courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (!course) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 })
    }
  }

  const normalizedEmail = parsed.data.email.toLowerCase()

  // Duplicate enquiry detection: update existing non-archived lead for same (tenant_id, email)
  const { data: existingLead } = await admin
    .from('education_leads')
    .select('id, phone, course_id, notes')
    .eq('tenant_id', tenantId)
    .eq('email', normalizedEmail)
    .neq('stage', 'archived')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existingLead) {
    const mergedNotes = parsed.data.notes
      ? [existingLead.notes, `[Follow-up enquiry ${new Date().toISOString().slice(0, 10)}]: ${parsed.data.notes}`]
          .filter(Boolean)
          .join('\n')
      : existingLead.notes

    await admin
      .from('education_leads')
      .update({
        phone: parsed.data.phone || existingLead.phone,
        course_id: parsed.data.courseId ?? existingLead.course_id,
        notes: mergedNotes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingLead.id)
      .eq('tenant_id', tenantId)

    if (parsed.data.marketingOptIn) {
      await admin.from('tenant_settings').upsert(
        {
          tenant_id: tenantId,
          setting_key: buildConsentSettingKey(normalizedEmail),
          setting_value: {
            email: normalizedEmail,
            consented: true,
            source: 'public_enquiry_form',
            consentedAt: new Date().toISOString(),
          },
        },
        { onConflict: 'tenant_id,setting_key' },
      )
    }

    return NextResponse.json({ ok: true, duplicate: true }, { status: 200 })
  }

  const { error } = await admin.from('education_leads').insert({
    tenant_id: tenantId,
    full_name: parsed.data.fullName,
    email: normalizedEmail,
    phone: parsed.data.phone || null,
    course_id: parsed.data.courseId ?? null,
    stage: 'new_enquiry',
    source: parsed.data.source || 'website',
    notes: parsed.data.notes || null,
  })

  if (error) {
    console.error('[api/leads] insert error:', error)
    return NextResponse.json({ error: 'Could not submit enquiry' }, { status: 500 })
  }

  if (parsed.data.marketingOptIn) {
    await admin.from('tenant_settings').upsert(
      {
        tenant_id: tenantId,
        setting_key: buildConsentSettingKey(normalizedEmail),
        setting_value: {
          email: normalizedEmail,
          consented: true,
          source: 'public_enquiry_form',
          consentedAt: new Date().toISOString(),
        },
      },
      { onConflict: 'tenant_id,setting_key' },
    )
  }

  return NextResponse.json({ ok: true }, { status: 201 })
}
