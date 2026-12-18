import { Suspense } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'
import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"
import { PlatformSidebar } from "@/components/platform-sidebar"
import { PlatformHeaderTitle } from "@/components/platform/header-title"
import { ModeToggle } from "@/components/mode-toggle"
import { UserNav } from "@/components/user-nav"
import { PlatformNotificationBell, type PlatformBellItem } from "@/components/platform/platform-notification-bell"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { isSuperAdmin } from "@/lib/supabase/get-user-role"
import { getCurrentUserId, getSessionUser } from "@/lib/supabase/tenant"
import { redirect } from "next/navigation"
import type { Metadata } from "next"

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

async function PlatformSidebarWithCount({ userId }: { userId: string }) {
  const adminClient = createAdminClient()
  const [{ count: pendingCount }, { count: atRiskCount }, { count: openTicketsCount }, { count: orgCount }] = await Promise.all([
    adminClient
      .from('platform_payment_requests')
      .select('*', { count: 'exact', head: true })
      .in('status', ['pending', 'instructions_sent', 'payment_received']),
    adminClient
      .from('tenants')
      .select('*', { count: 'exact', head: true })
      .eq('billing_status', 'past_due'),
    adminClient
      .from('platform_support_tickets')
      .select('*', { count: 'exact', head: true })
      .in('status', ['open', 'in_progress']),
    adminClient
      .from('tenant_users')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'active'),
  ])

  return (
    <PlatformSidebar
      pendingBillingCount={pendingCount ?? 0}
      atRiskCount={atRiskCount ?? 0}
      openTicketsCount={openTicketsCount ?? 0}
      hasOrganization={(orgCount ?? 0) > 0}
    />
  )
}

async function PlatformHeaderBell({ userId }: { userId: string }) {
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
    normal: 2,
    low: 3,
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

  return <PlatformNotificationBell items={items} userId={userId} />
}

export default async function PlatformLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const userId = await getCurrentUserId()
  const supabase = await createClient()
  const [user, isSA, { data: profile }, allMessages] = await Promise.all([
    getSessionUser(),
    isSuperAdmin(),
    userId
      ? supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle()
      : Promise.resolve({ data: null }),
    getMessages(),
  ])

  if (!user || !isSA) {
    redirect(`/${locale}/auth/login`)
  }

  const platformNamespaces = ['platform', 'platformFees', 'webhooks', 'dashboard'] as const
  const platformMessages = Object.fromEntries(
    platformNamespaces
      .filter((ns) => ns in (allMessages as Record<string, unknown>))
      .map((ns) => [ns, (allMessages as Record<string, unknown>)[ns]])
  )

  return (
    <NextIntlClientProvider messages={platformMessages}>
    <SidebarProvider>
      <Suspense fallback={<PlatformSidebar pendingBillingCount={0} />}>
        <PlatformSidebarWithCount userId={user.id} />
      </Suspense>
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <PlatformHeaderTitle />
          <div className="ml-auto flex items-center gap-3">
            <Suspense fallback={<PlatformNotificationBell items={[]} userId={user.id} />}>
              <PlatformHeaderBell userId={user.id} />
            </Suspense>
            <ModeToggle />
            <UserNav
              user={user}
              displayName={profile?.full_name}
              profileHref="/platform/profile"
              settingsHref="/platform/settings"
            />
          </div>
        </header>
        <div className="flex min-w-0 flex-1 flex-col">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
    </NextIntlClientProvider>
  )
}
