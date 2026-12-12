'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getUserRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { sendEmail } from '@/lib/email/send'

const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000001'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function notifySuperAdminsOfTicketEvent(params: {
  admin: ReturnType<typeof createAdminClient>
  actorId: string
  tenantId: string
  subject: string
  body: string
  category?: string
  priority?: string
  isReply?: boolean
}) {
  try {
    const [{ data: superAdmins }, { data: tenantRow }] = await Promise.all([
      params.admin.from('super_admins').select('user_id'),
      params.admin.from('tenants').select('name, slug').eq('id', params.tenantId).maybeSingle(),
    ])

    const superAdminIds = [...new Set((superAdmins ?? []).map((s) => s.user_id).filter(Boolean))]
    const orgLabel = tenantRow?.name
      ? `${tenantRow.name} (${tenantRow.slug})`
      : 'An organization'

    const title = params.isReply
      ? `Ticket reply from ${orgLabel}: ${params.subject}`
      : `New request from ${orgLabel}: ${params.subject}`

    // 1. In-app notification for all super admins (under platform tenant so /platform bell sees it)
    if (superAdminIds.length > 0) {
      const { data: notification } = await params.admin
        .from('notifications')
        .insert({
          title: title.slice(0, 200),
          content: params.body.slice(0, 1000),
          notification_type: 'info',
          priority: params.priority === 'urgent' || params.priority === 'high' ? 'high' : 'normal',
          target_type: 'user',
          target_user_ids: superAdminIds,
          status: 'sent',
          sent_at: new Date().toISOString(),
          created_by: params.actorId,
          tenant_id: PLATFORM_TENANT_ID,
        })
        .select('id')
        .single()

      if (notification) {
        await params.admin
          .from('user_notifications')
          .insert(superAdminIds.map((uid) => ({ notification_id: notification.id, user_id: uid })))
      }
    }

    // 2. Email notification to every super admin (+ optional SUPER_ADMIN_EMAIL / ADMIN_EMAIL fallback)
    const emailSet = new Set<string>()
    await Promise.all(
      superAdminIds.map(async (uid) => {
        const { data } = await params.admin.auth.admin.getUserById(uid)
        const email = data?.user?.email?.trim()
        if (email) emailSet.add(email)
      }),
    )
    if (process.env.SUPER_ADMIN_EMAIL?.includes('@')) {
      emailSet.add(process.env.SUPER_ADMIN_EMAIL.trim())
    }
    if (process.env.ADMIN_EMAIL?.includes('@')) {
      emailSet.add(process.env.ADMIN_EMAIL.trim())
    }

    const platformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || 'hottn.com'
    const proto = platformDomain.includes('localhost') || platformDomain.includes('lvh.me') ? 'http' : 'https'
    const supportUrl = `${proto}://${platformDomain}/en/platform/support`

    const html = `
      <div style="font-family: sans-serif; line-height: 1.6; max-width: 600px;">
        <h2 style="margin-bottom: 8px;">${escapeHtml(title)}</h2>
        ${
          params.category || params.priority
            ? `<p style="color: #666; font-size: 13px; margin-top: 0;">Category: <strong>${escapeHtml(params.category || 'support')}</strong> &middot; Priority: <strong>${escapeHtml(params.priority || 'normal')}</strong></p>`
            : ''
        }
        <div style="background: #f6f7f9; border-radius: 8px; padding: 14px 16px; white-space: pre-wrap;">${escapeHtml(params.body)}</div>
        <p style="margin-top: 16px;">
          <a href="${supportUrl}" style="display: inline-block; background: #111827; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600;">View & Reply in Super Admin</a>
        </p>
      </div>
    `

    await Promise.all(
      [...emailSet].map((to) =>
        sendEmail({
          to,
          subject: title,
          html,
        }),
      ),
    )
  } catch (err) {
    console.error('[platform-tickets] failed to notify super admins:', err)
  }
}

async function notifyTenantAdminOfReply(params: {
  admin: ReturnType<typeof createAdminClient>
  actorId: string
  ticket: { tenant_id: string; created_by: string; subject: string }
  status: string
  replyBody?: string
}) {
  try {
    const title = `Super Admin updated your request: ${params.ticket.subject}`
    const content = params.replyBody
      ? `${params.replyBody}\n\nStatus: ${params.status.replace('_', ' ')}`
      : `Status updated to: ${params.status.replace('_', ' ')}`

    const { data: notification } = await params.admin
      .from('notifications')
      .insert({
        title: title.slice(0, 200),
        content: content.slice(0, 1000),
        notification_type: 'info',
        priority: 'normal',
        target_type: 'user',
        target_user_ids: [params.ticket.created_by],
        status: 'sent',
        sent_at: new Date().toISOString(),
        created_by: params.actorId,
        tenant_id: params.ticket.tenant_id,
      })
      .select('id')
      .single()

    if (notification) {
      await params.admin
        .from('user_notifications')
        .insert({ notification_id: notification.id, user_id: params.ticket.created_by })
    }

    const { data: userRes } = await params.admin.auth.admin.getUserById(params.ticket.created_by)
    const recipient = userRes?.user?.email?.trim()
    if (recipient) {
      await sendEmail({
        to: recipient,
        subject: title,
        html: `
          <div style="font-family: sans-serif; line-height: 1.6; max-width: 600px;">
            <h2 style="margin-bottom: 8px;">${escapeHtml(title)}</h2>
            <p style="color: #666; font-size: 13px; margin-top: 0;">Status: <strong>${escapeHtml(params.status.replace('_', ' '))}</strong></p>
            ${
              params.replyBody
                ? `<div style="background: #f6f7f9; border-radius: 8px; padding: 14px 16px; white-space: pre-wrap;">${escapeHtml(params.replyBody)}</div>`
                : ''
            }
          </div>
        `,
      })
    }
  } catch (err) {
    console.error('[platform-tickets] failed to notify tenant admin:', err)
  }
}

export type SupportTicketCategory =
  | 'plan_upgrade'
  | 'comped_request'
  | 'custom_domain'
  | 'billing'
  | 'technical'
  | 'feature_request'
  | 'support'

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent'
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'

export interface SupportTicketMessage {
  message_id: string
  ticket_id: string
  sender_id: string
  sender_role: 'tenant_admin' | 'super_admin'
  body: string
  created_at: string
  sender_name?: string | null
}

export interface PlatformSupportTicket {
  ticket_id: string
  tenant_id: string
  created_by: string
  category: SupportTicketCategory
  priority: SupportTicketPriority
  subject: string
  description: string
  status: SupportTicketStatus
  created_at: string
  updated_at: string
  tenant_name?: string | null
  tenant_slug?: string | null
  tenant_plan?: string | null
  creator_name?: string | null
  messages: SupportTicketMessage[]
}

async function requireTenantAdmin() {
  const userId = await getCurrentUserId()
  if (!userId) throw new Error('Not authenticated')
  const role = await getUserRole()
  if (role !== 'admin') throw new Error('Organization admin access required')
  const tenantId = await getCurrentTenantId()
  return { userId, tenantId }
}

async function requirePlatformSuperAdmin() {
  const userId = await getCurrentUserId()
  if (!userId) throw new Error('Not authenticated')
  if (!(await isSuperAdmin())) throw new Error('Super admin access required')
  return { userId }
}

async function hydrateMessages(
  admin: ReturnType<typeof createAdminClient>,
  ticketIds: string[],
): Promise<Map<string, SupportTicketMessage[]>> {
  const byTicket = new Map<string, SupportTicketMessage[]>()
  if (ticketIds.length === 0) return byTicket

  const { data: msgRows } = await admin
    .from('platform_support_messages')
    .select('message_id, ticket_id, sender_id, sender_role, body, created_at')
    .in('ticket_id', ticketIds)
    .order('created_at', { ascending: true })

  const senderIds = [...new Set((msgRows ?? []).map((m) => m.sender_id))]
  const names = new Map<string, string>()
  if (senderIds.length > 0) {
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, full_name, username')
      .in('id', senderIds)
    for (const p of profiles ?? []) {
      names.set(p.id, p.full_name || p.username || '')
    }
  }

  for (const row of msgRows ?? []) {
    const list = byTicket.get(row.ticket_id) ?? []
    list.push({
      message_id: row.message_id,
      ticket_id: row.ticket_id,
      sender_id: row.sender_id,
      sender_role: row.sender_role as 'tenant_admin' | 'super_admin',
      body: row.body,
      created_at: row.created_at,
      sender_name: names.get(row.sender_id) || null,
    })
    byTicket.set(row.ticket_id, list)
  }

  return byTicket
}

export async function getTenantSupportTickets(): Promise<PlatformSupportTicket[]> {
  const { tenantId } = await requireTenantAdmin()
  const admin = createAdminClient()

  const { data: tickets, error } = await admin
    .from('platform_support_tickets')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    console.error('[platform-tickets] getTenantSupportTickets failed:', error)
    return []
  }

  const msgMap = await hydrateMessages(
    admin,
    (tickets ?? []).map((t) => t.ticket_id),
  )

  return (tickets ?? []).map((t) => ({
    ...(t as Omit<PlatformSupportTicket, 'messages'>),
    messages: msgMap.get(t.ticket_id) ?? [],
  }))
}

export async function createTenantSupportTicket(input: {
  category: SupportTicketCategory
  priority: SupportTicketPriority
  subject: string
  description: string
}): Promise<{ success: true; ticketId: string } | { success: false; error: string }> {
  try {
    const { userId, tenantId } = await requireTenantAdmin()
    const subject = input.subject.trim().slice(0, 160)
    const description = input.description.trim().slice(0, 4000)

    if (!subject || !description) {
      return { success: false, error: 'Subject and details are required' }
    }

    const admin = createAdminClient()
    const { data: ticket, error } = await admin
      .from('platform_support_tickets')
      .insert({
        tenant_id: tenantId,
        created_by: userId,
        category: input.category,
        priority: input.priority,
        subject,
        description,
        status: 'open',
      })
      .select('ticket_id')
      .single()

    if (error || !ticket) {
      return { success: false, error: error?.message || 'Failed to submit request' }
    }

    await admin.from('platform_support_messages').insert([
      {
        ticket_id: ticket.ticket_id,
        sender_id: userId,
        sender_role: 'tenant_admin',
        body: description,
      },
      {
        ticket_id: ticket.ticket_id,
        sender_id: userId,
        sender_role: 'super_admin',
        body: 'Request received — thank you for reaching out. Our Super Admin team has been notified and will review this shortly.',
      },
    ])

    await notifySuperAdminsOfTicketEvent({
      admin,
      actorId: userId,
      tenantId,
      subject,
      body: description,
      category: input.category,
      priority: input.priority,
    })

    revalidatePath('/dashboard/admin/support')
    revalidatePath('/platform/support')
    return { success: true, ticketId: ticket.ticket_id }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to create ticket' }
  }
}

export async function replyToTenantSupportTicket(input: {
  ticketId: string
  message: string
}): Promise<{ success: true } | { success: false; error: string }> {
  try {
    const { userId, tenantId } = await requireTenantAdmin()
    const body = input.message.trim().slice(0, 4000)
    if (!body) return { success: false, error: 'Message cannot be empty' }

    const admin = createAdminClient()
    const { data: ticket } = await admin
      .from('platform_support_tickets')
      .select('ticket_id, tenant_id, status, subject')
      .eq('ticket_id', input.ticketId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!ticket) {
      return { success: false, error: 'Ticket not found' }
    }

    const { error: msgError } = await admin.from('platform_support_messages').insert({
      ticket_id: input.ticketId,
      sender_id: userId,
      sender_role: 'tenant_admin',
      body,
    })
    if (msgError) return { success: false, error: msgError.message }

    await admin
      .from('platform_support_tickets')
      .update({
        status: ticket.status === 'resolved' || ticket.status === 'closed' ? 'open' : ticket.status,
        updated_at: new Date().toISOString(),
      })
      .eq('ticket_id', input.ticketId)

    await notifySuperAdminsOfTicketEvent({
      admin,
      actorId: userId,
      tenantId,
      subject: ticket.subject,
      body,
      isReply: true,
    })

    revalidatePath('/dashboard/admin/support')
    revalidatePath('/platform/support')
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to send reply' }
  }
}

export async function getAllPlatformSupportTickets(
  statusFilter?: string,
): Promise<PlatformSupportTicket[]> {
  await requirePlatformSuperAdmin()
  const admin = createAdminClient()

  let query = admin
    .from('platform_support_tickets')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(200)

  if (statusFilter && statusFilter !== 'all') {
    query = query.eq('status', statusFilter)
  }

  const { data: tickets, error } = await query
  if (error) {
    console.error('[platform-tickets] getAllPlatformSupportTickets failed:', error)
    return []
  }

  const rows = tickets ?? []
  const tenantIds = [...new Set(rows.map((t) => t.tenant_id))]
  const creatorIds = [...new Set(rows.map((t) => t.created_by))]

  const [{ data: tenantRows }, { data: creatorProfiles }, msgMap] = await Promise.all([
    tenantIds.length > 0
      ? admin.from('tenants').select('id, name, slug, plan').in('id', tenantIds).limit(500)
      : Promise.resolve({ data: [] }),
    creatorIds.length > 0
      ? admin.from('profiles').select('id, full_name, username').in('id', creatorIds)
      : Promise.resolve({ data: [] }),
    hydrateMessages(
      admin,
      rows.map((t) => t.ticket_id),
    ),
  ])

  const tenantMap = new Map(
    (tenantRows ?? []).map((t) => [t.id, { name: t.name, slug: t.slug, plan: t.plan }]),
  )
  const creatorMap = new Map(
    (creatorProfiles ?? []).map((p) => [p.id, p.full_name || p.username || '']),
  )

  return rows.map((t) => {
    const tenant = tenantMap.get(t.tenant_id)
    return {
      ...(t as Omit<PlatformSupportTicket, 'messages'>),
      tenant_name: tenant?.name ?? null,
      tenant_slug: tenant?.slug ?? null,
      tenant_plan: tenant?.plan ?? null,
      creator_name: creatorMap.get(t.created_by) ?? null,
      messages: msgMap.get(t.ticket_id) ?? [],
    }
  })
}

export async function replyAndUpdatePlatformTicket(input: {
  ticketId: string
  status?: SupportTicketStatus
  reply?: string
}): Promise<{ success: true } | { success: false; error: string }> {
  try {
    const { userId } = await requirePlatformSuperAdmin()
    const admin = createAdminClient()

    const { data: existing } = await admin
      .from('platform_support_tickets')
      .select('ticket_id, tenant_id, created_by, subject, status')
      .eq('ticket_id', input.ticketId)
      .maybeSingle()

    if (!existing) return { success: false, error: 'Ticket not found' }

    const replyBody = input.reply?.trim().slice(0, 4000)
    if (replyBody) {
      const { error: msgError } = await admin.from('platform_support_messages').insert({
        ticket_id: input.ticketId,
        sender_id: userId,
        sender_role: 'super_admin',
        body: replyBody,
      })
      if (msgError) return { success: false, error: msgError.message }
    }

    const nextStatus = input.status ?? (replyBody && existing.status === 'open' ? 'in_progress' : existing.status)
    const { error: updateErr } = await admin
      .from('platform_support_tickets')
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('ticket_id', input.ticketId)

    if (updateErr) return { success: false, error: updateErr.message }

    await notifyTenantAdminOfReply({
      admin,
      actorId: userId,
      ticket: existing,
      status: nextStatus,
      replyBody,
    })

    // Ensure session client imports stay valid if unused
    void createClient

    revalidatePath('/platform/support')
    revalidatePath('/dashboard/admin/support')
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update ticket' }
  }
}
