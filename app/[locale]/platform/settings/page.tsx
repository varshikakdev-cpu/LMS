import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getUiState } from '@/lib/supabase/ui-state'
import { areToursEnabled } from '@/lib/ui-state-keys'
import { PlatformPageHeader } from '@/components/platform/page-header'
import { ToursToggle } from '@/components/shared/tours-toggle'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

export default async function PlatformSettingsPage() {
  const [userId, isSA] = await Promise.all([getCurrentUserId(), isSuperAdmin()])
  if (!userId || !isSA) redirect('/auth/login')

  const [uiState, tAccount, tNav] = await Promise.all([
    getUiState(userId),
    getTranslations('dashboard.accountSettings'),
    getTranslations('userNav'),
  ])

  return (
    <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8" data-testid="platform-settings">
      <PlatformPageHeader
        title={tNav('settings')}
        description={tAccount('preferencesSubtitle')}
      />

      <div className="max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{tAccount('preferencesTitle')}</CardTitle>
            <CardDescription>{tAccount('preferencesSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ToursToggle initialEnabled={areToursEnabled(uiState)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{tAccount('accountTitle')}</CardTitle>
            <CardDescription>{tAccount('accountSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/platform/profile">
              <Button variant="outline">{tNav('profile')}</Button>
            </Link>
            <Link href="/auth/update-password">
              <Button variant="outline">Change password</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
