import { Suspense } from "react"
import { NextIntlClientProvider } from "next-intl"
import { getMessages } from "next-intl/server"
import { unstable_cache } from "next/cache"
import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { getUserRole } from "@/lib/supabase/get-user-role"
import { getCurrentTenantId, getCurrentUserId, getSessionUser } from "@/lib/supabase/tenant"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { loadChallengesEnabled } from "@/lib/challenges/links"
import { ModeToggle } from "@/components/mode-toggle"
import { UserNav } from "@/components/user-nav"
import { LanguageSwitcher } from "@/components/language-switcher"
import { GamificationHeaderCard } from "@/components/gamification/gamification-header-card"
import { VerifyEmailBanner } from "@/components/shared/verify-email-banner"
import { REQUIRE_EMAIL_CONFIRMATION } from "@/lib/auth/require-verified-email"
import { AccessCutoffBanner } from "@/components/shared/access-cutoff-banner"
import { CompedOfferBanner } from "@/components/shared/comped-offer-banner"
import { FeeStandingBanner } from "@/components/admin/platform-fees/fee-standing-banner"
import { NotificationBell } from "@/components/notification-bell"
import { NotificationCountsProvider } from "@/components/notifications/notification-counts"
import { StudentQuickSearch } from "@/components/student/student-quick-search"
import type { Metadata } from "next"

export const metadata: Metadata = {
    robots: { index: false, follow: false },
}

const getCachedChallengesEnabled = unstable_cache(
    async (tenantId: string) => loadChallengesEnabled(createAdminClient(), tenantId),
    ['tenant-challenges-enabled'],
    { revalidate: 60 },
)

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode
}) {
    const userId = await getCurrentUserId()

    // Per-school switch for the Retos nav item (F2). Unknown = hidden.
    const [role, user, challengesEnabled, displayName, allMessages] = await Promise.all([
        getUserRole(),
        getSessionUser(),
        getCurrentTenantId()
            .then((tenantId) => getCachedChallengesEnabled(tenantId))
            .catch(() => false),
        userId
            ? createClient()
                .then((supabase) =>
                    supabase
                        .from('profiles')
                        .select('full_name')
                        .eq('id', userId)
                        .maybeSingle()
                )
                .then(({ data }) => data?.full_name ?? null)
                .catch(() => null)
            : Promise.resolve(null),
        getMessages(),
    ])
    const dashboardNamespaces = [
        'dashboard',
        'landingPageBuilder',
        'puck',
        'aiSettings',
        'platformFees',
        'courseArchitect',
        'pageArchitect',
        'webhooks',
        'themeKit',
    ] as const
    const dashboardMessages = Object.fromEntries(
        dashboardNamespaces
            .filter((ns) => ns in (allMessages as Record<string, unknown>))
            .map((ns) => [ns, (allMessages as Record<string, unknown>)[ns]])
    )

    return (
        <NextIntlClientProvider messages={dashboardMessages}>
        {/* One unread-count poll for the sidebar Community badge and the
            header bell (#870). */}
        <NotificationCountsProvider userId={user?.id ?? null}>
            <SidebarProvider>
                <AppSidebar userRole={role} challengesEnabled={challengesEnabled} />
                <SidebarInset>
                    <header className="flex h-16 min-w-0 shrink-0 items-center gap-2 border-b px-4">
                        <SidebarTrigger className="-ml-1" />
                        <Separator orientation="vertical" className="mr-2 h-4" />
                        <div className="ml-auto flex min-w-0 items-center gap-4">
                            {role === 'student' && <StudentQuickSearch />}
                            {/* #586: gated at `lg`, not `md`. The desktop sidebar
                                arrives at `md` and takes 256px, which leaves the
                                inset too narrow for these chips — the page ended up
                                scrolling sideways between 768px and ~890px. Below
                                `lg` the same card is reachable in the avatar
                                dropdown (see components/user-nav.tsx), so the two
                                breakpoints must stay in lockstep. */}
                            {role === 'student' && (
                                <div className="hidden lg:block">
                                    <GamificationHeaderCard />
                                </div>
                            )}
                            <NotificationBell role={role} />
                            <LanguageSwitcher />
                            <ModeToggle />
                            <UserNav user={user} role={role} displayName={displayName} />
                        </div>
                    </header>
                    {REQUIRE_EMAIL_CONFIRMATION && user?.email && !user.email_confirmed_at && (
                        <VerifyEmailBanner email={user.email} />
                    )}
                    {/* #517: admins are the only ones who can act on a plan-limit
                        cutoff, and before this they only saw it if they happened to
                        open the billing page. */}
                    {role === 'admin' && (
                        <Suspense fallback={null}>
                            <AccessCutoffBanner />
                        </Suspense>
                    )}
                    {/* #929: platform fee reminder / overdue / sales paused. Admins only;
                        students never see the school's fee debt. */}
                    {role === 'admin' && (
                        <Suspense fallback={null}>
                            <FeeStandingBanner />
                        </Suspense>
                    )}
                    {role === 'admin' && (
                        <Suspense fallback={null}>
                            <CompedOfferBanner />
                        </Suspense>
                    )}
                    <div className="flex flex-1 flex-col">
                        {children}
                    </div>
                </SidebarInset>
            </SidebarProvider>
        </NotificationCountsProvider>
        </NextIntlClientProvider>
    )
}
