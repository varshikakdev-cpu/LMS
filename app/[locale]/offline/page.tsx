import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { IconWifiOff } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { OfflineLibraryClient } from '@/components/student/offline-library-client'

export default async function OfflinePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: 'offline' })

  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-background p-4"
      data-testid="pwa-offline-page"
    >
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <IconWifiOff className="h-6 w-6 text-muted-foreground" aria-hidden />
          </div>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center gap-2">
          <Button variant="default" nativeButton={false} render={<Link href={`/${locale}`} />}>
            {t('backHome')}
          </Button>
        </CardContent>
      </Card>
      <OfflineLibraryClient />
    </main>
  )
}
