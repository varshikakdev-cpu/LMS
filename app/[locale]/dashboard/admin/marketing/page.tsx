import { createAdminClient } from '@/lib/supabase/admin'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenant, getCurrentTenantId } from '@/lib/supabase/tenant'
import { redirect } from 'next/navigation'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { MarketingClient, type MarketingSettingsValues } from './marketing-client'
import { CampaignStudio } from '@/components/admin/marketing/campaign-studio'

export const dynamic = 'force-dynamic'

const MARKETING_KEYS = [
  'marketing_instagram',
  'marketing_facebook',
  'marketing_whatsapp',
  'marketing_whatsapp_message',
  'marketing_whatsapp_fab',
  'marketing_youtube',
  'marketing_linkedin',
  'marketing_twitter',
  'marketing_telegram',
  'marketing_meta_pixel_id',
  'marketing_ga_measurement_id',
  'marketing_promo_enabled',
  'marketing_promo_text',
  'marketing_promo_link',
] as const

export default async function AdminMarketingPage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard')
  }

  const [tenantId, tenant] = await Promise.all([getCurrentTenantId(), getCurrentTenant()])
  const admin = createAdminClient()

  const { data: rows } = await admin
    .from('tenant_settings')
    .select('setting_key, setting_value')
    .eq('tenant_id', tenantId)
    .in('setting_key', [...MARKETING_KEYS])

  const map = new Map<string, { value?: string | number | null; enabled?: boolean }>()
  for (const row of rows ?? []) {
    map.set(row.setting_key, (row.setting_value ?? {}) as { value?: string | number | null; enabled?: boolean })
  }

  const initialValues: MarketingSettingsValues = {
    instagram: String(map.get('marketing_instagram')?.value ?? ''),
    facebook: String(map.get('marketing_facebook')?.value ?? ''),
    whatsapp: String(map.get('marketing_whatsapp')?.value ?? ''),
    whatsappMessage: String(
      map.get('marketing_whatsapp_message')?.value ?? 'Hi! I would like to know more about your courses.'
    ),
    whatsappFab: Boolean(map.get('marketing_whatsapp_fab')?.enabled ?? false),
    youtube: String(map.get('marketing_youtube')?.value ?? ''),
    linkedin: String(map.get('marketing_linkedin')?.value ?? ''),
    twitter: String(map.get('marketing_twitter')?.value ?? ''),
    telegram: String(map.get('marketing_telegram')?.value ?? ''),
    metaPixelId: String(map.get('marketing_meta_pixel_id')?.value ?? ''),
    gaMeasurementId: String(map.get('marketing_ga_measurement_id')?.value ?? ''),
    promoEnabled: Boolean(map.get('marketing_promo_enabled')?.enabled ?? false),
    promoText: String(map.get('marketing_promo_text')?.value ?? ''),
    promoLink: String(map.get('marketing_promo_link')?.value ?? ''),
  }

  const platformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || 'hottn.com'
  const orgOrigin = tenant?.domain
    ? `https://${tenant.domain}`
    : tenant?.slug
      ? `https://${tenant.slug}.${platformDomain}`
      : `https://${platformDomain}`

  return (
    <PageShell variant="wide">
      <AdminBreadcrumb
        items={[
          { label: 'Admin', href: '/dashboard/admin' },
          { label: 'Marketing' },
        ]}
      />
      <PageHeader
        title="Marketing & Social Channels"
        description="Connect Instagram, Facebook, WhatsApp, YouTube, ad pixels, and generate tracked campaign links for your academy."
      />
      <MarketingClient initialValues={initialValues} orgOrigin={orgOrigin} />
      <CampaignStudio schoolName={tenant?.name || 'Our Academy'} />
    </PageShell>
  )
}
