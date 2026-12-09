import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getUiState } from '@/lib/supabase/ui-state'
import { areToursEnabled } from '@/lib/ui-state-keys'
import { PlatformPageHeader } from '@/components/platform/page-header'
import { ProfileForm } from '@/components/student/profile-form'
import { ToursToggle } from '@/components/shared/tours-toggle'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export default async function PlatformProfilePage() {
  const [userId, isSA] = await Promise.all([getCurrentUserId(), isSuperAdmin()])
  if (!userId || !isSA) redirect('/auth/login')

  const supabase = await createClient()
  const [{ data: profile }, { data: authData }, uiState, t] = await Promise.all([
    supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle(),
    supabase.auth.getUser(),
    getUiState(userId),
    getTranslations('dashboard.accountSettings'),
  ])

  const resolvedProfile = profile
    ? {
        ...profile,
        avatar_url: profile.avatar_url ?? (authData.user?.user_metadata?.avatar_url as string | undefined) ?? null,
        banner_url:
          (profile as { banner_url?: string | null }).banner_url ??
          (authData.user?.user_metadata?.banner_url as string | undefined) ??
          null,
      }
    : null

  return (
    <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8" data-testid="platform-profile">
      <PlatformPageHeader
        title={t('profileTitle')}
        description={t('profileSubtitle')}
      />

      <div className="max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t('accountTitle')}</CardTitle>
            <CardDescription>{t('accountSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm profile={resolvedProfile} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t('preferencesTitle')}</CardTitle>
            <CardDescription>{t('preferencesSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ToursToggle initialEnabled={areToursEnabled(uiState)} />
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
