import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { getSessionUser } from '@/lib/supabase/tenant'
import { getSuperAdminModerationQueue } from '@/lib/marketplace/listing-management'
import { AdminModerationDesk } from '@/components/marketplace/admin-moderation-desk'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Marketplace Moderation Desk — Platform Admin',
  robots: { index: false, follow: false },
}

interface PlatformMarketplacePageProps {
  params: Promise<{ locale: string }>
}

export default async function PlatformMarketplacePage({ params }: PlatformMarketplacePageProps) {
  const { locale } = await params
  const [user, isSuper] = await Promise.all([
    getSessionUser(),
    isSuperAdmin(),
  ])

  if (!user || !isSuper) {
    redirect(`/${locale}/auth/login`)
  }

  const { listings, counts } = await getSuperAdminModerationQueue({ status: 'all' })

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <AdminModerationDesk
        initialListings={listings}
        initialCounts={counts}
        currentUserId={user.id}
      />
    </div>
  )
}
