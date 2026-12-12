import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { sendEmail } from '@/lib/email/send'
import { getMailerStatus } from '@/lib/email/status'

export async function POST() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user || !user.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenantId = await getCurrentTenantId()
    const admin = createAdminClient()
    const [{ data: membership }, { data: superAdminRow }] = await Promise.all([
      admin
        .from('tenant_users')
        .select('role')
        .eq('user_id', user.id)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .maybeSingle(),
      admin
        .from('super_admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

    if (membership?.role !== 'admin' && !superAdminRow) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 })
    }

    const status = getMailerStatus()
    if (!status.configured) {
      return NextResponse.json(
        {
          error: 'Mailer not configured. Set RESEND_API_KEY and EMAIL_FROM in your server .env.local.',
        },
        { status: 503 }
      )
    }

    const sent = await sendEmail({
      to: user.email,
      subject: 'Test email from your LMS Platform',
      html: `<p>Your transactional email setup (<strong>${status.from}</strong>) is working cleanly!</p>`,
    })

    if (!sent) {
      return NextResponse.json(
        { error: 'Mailer rejected the test message. Check your RESEND_API_KEY and domain DNS.' },
        { status: 502 }
      )
    }

    return NextResponse.json({ ok: true, to: user.email })
  } catch (err) {
    console.error('[api/admin/email/test] error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to send test email' },
      { status: 500 }
    )
  }
}
