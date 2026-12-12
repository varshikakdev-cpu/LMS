import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import type { PlatformBellItem } from '@/components/platform/platform-notification-bell'

export async function GET() {
  if (!(await isSuperAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const adminClient = createAdminClient()
  const [{ data: tickets }, { data: billingReqs }] = await Promise.all([
    adminClient
      .from('platform_support_tickets')
      .select('ticket_id, subject, status, priority, updated_at, tenants(name, slug)')
      .in('status', ['open', 'in_progress'])
      .order('updated_at', { ascending: false })
      .limit(12),
    adminClient
      .from('platform_payment_requests')
      .select('request_id, status, created_at, tenants(name)')
      .in('status', ['pending', 'instructions_sent', 'payment_received'])
      .order('created_at', { ascending: false })
      .limit(8),
  ])

  const priorityRank: Record<string, number> = {
    urgent: 0,
    high: 1,
    payment_received: 1,
    normal: 2,
    pending: 2,
    instructions_sent: 3,
    low: 4,
  }

  const items: PlatformBellItem[] = [
    ...(tickets ?? []).map((t) => {
      const tenant = (Array.isArray(t.tenants) ? t.tenants[0] : t.tenants) as { name?: string; slug?: string } | null
      return {
        id: `ticket-${t.ticket_id}`,
        kind: 'ticket' as const,
        title: t.subject,
        subtitle: tenant?.name ? `${tenant.name} (${tenant.slug})` : 'Organization request',
        href: '/platform/support',
        status: t.status,
        priority: t.priority,
        createdAt: t.updated_at,
      }
    }),
    ...(billingReqs ?? []).map((r) => {
      const tenant = (Array.isArray(r.tenants) ? r.tenants[0] : r.tenants) as { name?: string } | null
      return {
        id: `billing-${r.request_id}`,
        kind: 'billing' as const,
        title: `Payment request (${r.status.replace('_', ' ')})`,
        subtitle: tenant?.name || 'Organization billing',
        href: '/platform/billing',
        status: r.status,
        priority: r.status === 'payment_received' ? 'high' : 'normal',
        createdAt: r.created_at,
      }
    }),
  ].sort((a, b) => {
    const rankDiff = (priorityRank[a.priority ?? 'normal'] ?? 2) - (priorityRank[b.priority ?? 'normal'] ?? 2)
    if (rankDiff !== 0) return rankDiff
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })

  return NextResponse.json({ items })
}
