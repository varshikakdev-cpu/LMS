import { redirect } from 'next/navigation'
import { createAdminClient, verifyAdminAccess } from '@/lib/supabase/admin'
import { getCohorts } from '@/lib/onboarding/onboarding-service'
import { getOnboardingDripConfig } from '@/lib/onboarding/drip-service'
import { BulkOnboardingDesk } from '@/components/admin/onboarding/bulk-onboarding-desk'
import { OnboardingDripCard } from '@/components/admin/onboarding/onboarding-drip-card'
import type { ImportJobRecord } from '@/lib/onboarding/types'

export default async function AdminOnboardingPage() {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    redirect('/auth/login')
  }

  const admin = createAdminClient()

  // Fetch tenant info, seat utilization, cohorts, recent jobs, and courses in parallel
  const [tenantRes, activeCountRes, pendingCountRes, cohorts, jobsRes, coursesRes, dripConfig] =
    await Promise.all([
      admin.from('tenants').select('name, seat_quota').eq('id', tenantId).single(),
      admin.from('tenant_users').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'active'),
      admin.from('tenant_invitations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pending'),
      getCohorts(tenantId),
      admin
        .from('institutional_import_jobs')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(10),
      admin
        .from('courses')
        .select('course_id, title')
        .eq('tenant_id', tenantId)
        .order('course_id', { ascending: true }),
      getOnboardingDripConfig(admin, tenantId),
    ])

  const tenantName = tenantRes.data?.name || 'Institution'
  const seatQuota = Math.max(1, tenantRes.data?.seat_quota ?? 50)
  const activeSeats = activeCountRes.count ?? 0
  const invitedSeats = pendingCountRes.count ?? 0
  const availableSeats = Math.max(0, seatQuota - (activeSeats + invitedSeats))
  const utilizationPercent = Math.min(
    100,
    Math.round(((activeSeats + invitedSeats) / seatQuota) * 100)
  )

  const recentJobs: ImportJobRecord[] = (jobsRes.data || []).map((j: any) => ({
    id: j.id,
    tenantId: j.tenant_id,
    createdBy: j.created_by,
    importType: j.import_type,
    status: j.status,
    filename: j.filename,
    fileSizeBytes: j.file_size_bytes,
    rowCount: j.row_count,
    validRowCount: j.valid_row_count,
    invalidRowCount: j.invalid_row_count,
    processedRowCount: j.processed_row_count,
    successfulRowCount: j.successful_row_count,
    failedRowCount: j.failed_row_count,
    skippedRowCount: j.skipped_row_count,
    defaultRole: j.default_role,
    targetCohortId: j.target_cohort_id,
    errorSummary: j.error_summary,
    metadata: j.metadata || {},
    createdAt: j.created_at,
    updatedAt: j.updated_at,
    startedAt: j.started_at,
    completedAt: j.completed_at,
  }))

  const availableCourses = (coursesRes.data || []).map((c: any) => ({
    courseId: c.course_id,
    title: c.title,
  }))

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl">
      <BulkOnboardingDesk
        tenantName={tenantName}
        seatQuota={seatQuota}
        activeSeats={activeSeats}
        invitedSeats={invitedSeats}
        availableSeats={availableSeats}
        utilizationPercent={utilizationPercent}
        cohorts={cohorts}
        recentJobs={recentJobs}
        availableCourses={availableCourses}
      />
      <OnboardingDripCard initialConfig={dripConfig} />
    </div>
  )
}
