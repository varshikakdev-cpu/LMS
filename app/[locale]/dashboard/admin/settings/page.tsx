import { getUserRole } from '@/lib/supabase/get-user-role'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { getAllSettingsByCategory, getSolanaWallet, getBinancePersonalStatus } from '@/app/actions/admin/settings'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import GeneralSettingsForm from '@/components/admin/general-settings-form'
import EmailSettingsForm from '@/components/admin/email-settings-form'
import PaymentSettingsForm from '@/components/admin/payment-settings-form'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { syncConnectAccountStatus } from '@/lib/stripe-connect'
import EnrollmentSettingsForm from '@/components/admin/enrollment-settings-form'
import { ToursToggle } from '@/components/shared/tours-toggle'
import { DeleteAccountCard } from '@/components/shared/delete-account-card'
import { getUiState } from '@/lib/supabase/ui-state'
import { areToursEnabled } from '@/lib/ui-state-keys'
import { getMailerStatus } from '@/lib/email/status'
import { MailerStatusRow } from '@/components/admin/mailer-status-row'
import { countPreviewLessons } from '@/lib/settings/free-preview'
import { normalizeCountry } from '@/lib/countries'
import { ChallengeSettingsForm } from '@/components/challenges/challenge-settings-form'
import { ChallengeLinksList } from '@/components/challenges/challenge-links-list'
import { getTenantDomains } from '@/lib/domains/domain-service'
import { buildDnsInstructions } from '@/lib/domains/dns-instructions'
import { CustomDomainManager } from '@/components/domains/custom-domain-manager'
import { getTenantSsoProviders, getSpMetadata } from '@/lib/sso/sso-service'
import { SsoSettingsTab } from '@/components/sso/sso-settings-tab'
import { getTenantAuditEvents } from '@/lib/audit/audit-service'
import { AuditLogViewer } from '@/components/audit/audit-log-viewer'

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const t = await getTranslations('dashboard.admin.settings')
  const tBreadcrumbs = await getTranslations('dashboard.admin.breadcrumbs')
  const tChallenges = await getTranslations('challenges.admin')
  // Verify admin role & resolve context in parallel with deep-link tab
  const [{ tab }, role, tenantId, userId] = await Promise.all([
    searchParams,
    getUserRole(),
    getCurrentTenantId(),
    getCurrentUserId(),
  ])
  if (role !== 'admin') {
    redirect('/dashboard/admin')
  }

  const validTabs = ['general', 'email', 'payment', 'enrollment', 'domain', 'sso', 'audit']
  const defaultTab = tab && validTabs.includes(tab) ? tab : 'general'

  const adminClient = createAdminClient()

  // Run every independent settings, payment, domain, SSO, audit, and UI query in 1 parallel round
  const [
    result,
    solanaWallet,
    binancePersonal,
    { data: tenant },
    previewLessonCount,
    rawDomains,
    ssoProviders,
    auditEventsData,
    uiState,
  ] = await Promise.all([
    getAllSettingsByCategory(),
    getSolanaWallet().catch(() => null),
    getBinancePersonalStatus().catch(() => null),
    adminClient
      .from('tenants')
      .select('slug, name, stripe_account_id, stripe_charges_enabled, stripe_payouts_enabled, stripe_details_submitted, country')
      .eq('id', tenantId)
      .single(),
    countPreviewLessons(tenantId),
    getTenantDomains(tenantId),
    getTenantSsoProviders(tenantId),
    getTenantAuditEvents(tenantId, { limit: 25 }).catch(() => ({ events: [], total: 0, hasMore: false })),
    userId ? getUiState(userId) : Promise.resolve({}),
  ])

  if (!result.success || !result.data) {
    return (
      <div className="p-8">
        <Card>
          <CardHeader>
            <CardTitle>{t('errorTitle')}</CardTitle>
            <CardDescription>
              {result.error || t('errorDesc')}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  const settings = result.data
  const solanaWalletAddress = solanaWallet?.data?.wallet_address || ''
  const stripeAccountId = tenant?.stripe_account_id ?? null
  const tenantName = tenant?.name ?? null
  let connectStatus = {
    chargesEnabled: tenant?.stripe_charges_enabled ?? false,
    payoutsEnabled: tenant?.stripe_payouts_enabled ?? false,
    detailsSubmitted: tenant?.stripe_details_submitted ?? false,
  }
  // Live Stripe Connect sync only blocks when the Payment tab is active & onboarding is incomplete
  if (defaultTab === 'payment' && stripeAccountId && !connectStatus.chargesEnabled) {
    connectStatus = (await syncConnectAccountStatus(tenantId, stripeAccountId)) ?? connectStatus
  }

  const mailer = getMailerStatus()
  const configuredDomains = rawDomains.map((d) => ({
    ...d,
    dnsInstructions: buildDnsInstructions(d.hostname, d.verificationMetadata),
  }))
  const schoolSlug = tenant?.slug || 'academy'
  const spMetadata = getSpMetadata()

  return (
    <div className="min-h-screen bg-background" data-testid="settings-page">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="mx-auto container px-4 py-5 sm:px-6 lg:px-8">
          <div className="mb-4">
            <AdminBreadcrumb
              items={[
                { label: tBreadcrumbs('admin'), href: '/dashboard/admin' },
                { label: tBreadcrumbs('settings') },
              ]}
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('description')}</p>
        </div>
      </header>

      <main className="mx-auto container px-4 py-6 sm:px-6 lg:px-8">
        <div className="space-y-6">
          {/* Tabbed Settings Interface */}
          <Tabs defaultValue={defaultTab} className="space-y-6">
            <TabsList className="flex w-full overflow-x-auto lg:w-auto">
              <TabsTrigger value="general">{t('tabs.general')}</TabsTrigger>
              <TabsTrigger value="email">{t('tabs.email')}</TabsTrigger>
              <TabsTrigger value="payment">{t('tabs.payment')}</TabsTrigger>
              <TabsTrigger value="enrollment">{t('tabs.enrollment')}</TabsTrigger>
              <TabsTrigger value="domain">Custom Domain</TabsTrigger>
              <TabsTrigger value="sso">Single Sign-On (SSO)</TabsTrigger>
              <TabsTrigger value="audit">Audit & Compliance</TabsTrigger>
            </TabsList>

            {/* General Settings */}
            <TabsContent value="general">
              <Card>
                <CardHeader>
                  <CardTitle>{t('sections.general.title')}</CardTitle>
                  <CardDescription>
                    {t('sections.general.description')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <GeneralSettingsForm
                    settings={settings.general || {}}
                    tenantName={tenantName}
                    country={normalizeCountry(tenant?.country)}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Email Settings */}
            <TabsContent value="email">
              <Card>
                <CardHeader>
                  <CardTitle>{t('sections.email.title')}</CardTitle>
                  <CardDescription>
                    {t('sections.email.description')}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <MailerStatusRow status={mailer} />
                  <EmailSettingsForm settings={settings.email || {}} />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Payment Settings */}
            <TabsContent value="payment">
              {/*
                Connect status, the Solana wallet and the Binance credentials
                used to be a page-level banner plus two trailing cards, each
                with its own save button. The banner alarmed about Stripe even
                when the school had Stripe switched off, and the credential
                cards sat below the form's own Save, far from the toggles that
                required them. All three now live in their provider's own row.
              */}
              <Card>
                <CardHeader>
                  <CardTitle>{t('sections.payment.title')}</CardTitle>
                  <CardDescription>
                    {t('sections.payment.description')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <PaymentSettingsForm
                    settings={settings.payment || {}}
                    connect={{
                      accountId: stripeAccountId,
                      chargesEnabled: connectStatus.chargesEnabled,
                      payoutsEnabled: connectStatus.payoutsEnabled,
                      detailsSubmitted: connectStatus.detailsSubmitted,
                    }}
                    solanaWalletAddress={solanaWalletAddress}
                    binancePersonal={{
                      payId: binancePersonal?.payId ?? null,
                      hasCredentials: binancePersonal?.hasCredentials ?? false,
                    }}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            {/* Enrollment Settings */}
            <TabsContent value="enrollment">
              <Card>
                <CardHeader>
                  <CardTitle>{t('sections.enrollment.title')}</CardTitle>
                  <CardDescription>
                    {t('sections.enrollment.description')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <EnrollmentSettingsForm settings={settings.enrollment || {}} previewLessonCount={previewLessonCount} />
                </CardContent>
              </Card>

              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>{tChallenges('settings.title')}</CardTitle>
                  <CardDescription>{tChallenges('settings.description')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <ChallengeSettingsForm settings={settings.challenges || {}} />
                  <div className="space-y-2">
                    <h3 className="text-sm font-medium">{tChallenges('links.title')}</h3>
                    <ChallengeLinksList />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* Custom Domain Settings */}
            <TabsContent value="domain">
              <CustomDomainManager
                tenantSlug={schoolSlug}
                initialDomains={configuredDomains}
              />
            </TabsContent>

            {/* Single Sign-On (SSO) Settings */}
            <TabsContent value="sso">
              <SsoSettingsTab
                initialProviders={ssoProviders}
                spMetadata={spMetadata}
              />
            </TabsContent>

            {/* Audit & Compliance Settings */}
            <TabsContent value="audit">
              <AuditLogViewer
                initialEvents={auditEventsData.events}
                initialTotal={auditEventsData.total}
                tenantId={tenantId}
              />
            </TabsContent>
          </Tabs>

          {/* Personal preferences — per-user, kept visually separate from the
              tenant-wide settings tabs above (#452). */}
          <Card>
            <CardHeader>
              <CardTitle>{t('sections.personalPreferences.title')}</CardTitle>
              <CardDescription>
                {t('sections.personalPreferences.description')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ToursToggle initialEnabled={areToursEnabled(uiState)} />
            </CardContent>
          </Card>

          <DeleteAccountCard />
        </div>
      </main>
    </div>
  )
}
