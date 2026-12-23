import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimit } from '@/lib/rate-limit'
import { sendEmail } from '@/lib/email/send'
import { getMailerStatus } from '@/lib/email/status'
import { createAdminClient } from '@/lib/supabase/admin'

const contactLimiter = rateLimit({
  interval: 60 * 1000,
  uniqueTokenPerInterval: 500,
})

const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  subject: z.string().trim().max(160).optional(),
  message: z.string().trim().min(5).max(3000),
})

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous'
  try {
    await contactLimiter.check(5, ip)
  } catch {
    return NextResponse.json(
      { error: 'Too many messages sent. Please wait a minute and try again.' },
      { status: 429 },
    )
  }

  const parsed = contactSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please complete your name, valid email, and message.' }, { status: 400 })
  }

  const { name, email, subject, message } = parsed.data
  const topic = subject || 'General inquiry'

  // Durable CRM backup on default platform tenant so no Enterprise inquiry is dropped
  let persisted = false
  try {
    const admin = createAdminClient()
    const { error } = await admin.from('education_leads').insert({
      tenant_id: '00000000-0000-0000-0000-000000000001',
      full_name: name,
      email: email.toLowerCase(),
      source: 'platform_contact',
      stage: 'new_enquiry',
      notes: `[${topic}]\n${message}`.slice(0, 1500),
    })
    persisted = !error
  } catch {
    persisted = false
  }

  const mailer = getMailerStatus()
  const recipient = process.env.CONTACT_EMAIL?.trim() || mailer.from
  let emailed = false
  if (recipient) {
    emailed = await sendEmail({
      to: recipient,
      replyTo: email,
      subject: `[HOTTN Contact] ${topic}`,
      html: [
        `<h2>New Platform Contact Inquiry</h2>`,
        `<p><strong>Name:</strong> ${escapeHtml(name)}</p>`,
        `<p><strong>Email:</strong> ${escapeHtml(email)}</p>`,
        `<p><strong>Subject:</strong> ${escapeHtml(topic)}</p>`,
        `<hr />`,
        `<p style="white-space:pre-wrap">${escapeHtml(message)}</p>`,
      ].join(''),
    })
  }

  if (!persisted && !emailed) {
    return NextResponse.json(
      { error: 'Unable to send message right now. Please try again shortly.' },
      { status: 503 },
    )
  }

  return NextResponse.json({ ok: true, emailed })
}
