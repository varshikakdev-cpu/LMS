import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { PageShell } from '@/components/dashboard/page-shell'
import { Button } from '@/components/ui/button'
import { InstructorPublishingDesk } from '@/components/marketplace/instructor-publishing-desk'
import { validateCourseMarketplaceQuality } from '@/lib/marketplace/quality-validator'
import {
  getCourseMarketplaceListing,
  getMarketplaceSnapshots,
  getMarketplaceAuditLogs,
} from '@/lib/marketplace/listing-management'
import type { MarketplaceReviewSnapshot, MarketplaceModerationAuditLog } from '@/lib/marketplace/types'

export const dynamic = 'force-dynamic'

interface MarketplacePublishingPageProps {
  params: Promise<{ courseId: string; locale: string }>
}

export default async function MarketplacePublishingPage({ params }: MarketplacePublishingPageProps) {
  const { courseId, locale } = await params
  const parsedCourseId = parseInt(courseId, 10)
  if (isNaN(parsedCourseId)) notFound()

  const [supabase, tenantId, userId] = await Promise.all([
    createClient(),
    getCurrentTenantId(),
    getCurrentUserId(),
  ])

  if (!userId) {
    redirect(`/${locale}/auth/login`)
  }

  // 1. Fetch course details to verify ownership and access
  const { data: course, error } = await supabase
    .from('courses')
    .select('course_id, title, author_id, tenant_id, status')
    .eq('course_id', parsedCourseId)
    .eq('tenant_id', tenantId)
    .single()

  if (error || !course) {
    notFound()
  }

  // 2. Fetch quality checklist, existing listing, snapshots, and audit logs
  const [checklist, existingListing] = await Promise.all([
    validateCourseMarketplaceQuality(parsedCourseId, tenantId),
    getCourseMarketplaceListing(parsedCourseId, tenantId),
  ])

  let snapshots: MarketplaceReviewSnapshot[] = []
  let auditLogs: MarketplaceModerationAuditLog[] = []
  if (existingListing) {
    const [snapRes, auditRes] = await Promise.all([
      getMarketplaceSnapshots(existingListing.listing_id),
      getMarketplaceAuditLogs(existingListing.listing_id),
    ])
    snapshots = snapRes
    auditLogs = auditRes
  }

  return (
    <PageShell variant="wide">
      <div className="mb-4">
        <Button
          nativeButton={false}
          variant="ghost"
          size="sm"
          className="gap-1 text-xs"
          render={<Link href={`/dashboard/teacher/courses/${parsedCourseId}`} />}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Back to Course Editor
        </Button>
      </div>

      <InstructorPublishingDesk
        courseId={parsedCourseId}
        tenantId={tenantId}
        userId={userId}
        courseTitle={course.title}
        initialListing={existingListing}
        checklist={checklist}
        initialSnapshots={snapshots}
        initialAuditLogs={auditLogs}
      />
    </PageShell>
  )
}
