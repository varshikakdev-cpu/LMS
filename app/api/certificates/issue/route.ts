/**
 * Certificate Issuance API
 * POST /api/certificates/issue - Issue certificate (teacher-initiated or student self-serve)
 * GET /api/certificates/issue?courseId=X - Check eligibility
 */

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { resolveCourseAccessState } from '@/lib/services/course-access'
import { sendEmail } from '@/lib/email/send'
import { certificateIssuedTemplate } from '@/lib/email/templates/certificate-issued'
import { getSchoolBrand } from '@/lib/themes/school-brand'
import { track } from '@/lib/analytics/server'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'

export const dynamic = 'force-dynamic'

/** Shape of `check_and_issue_certificate`'s jsonb return (it is typed `Json`). */
type CertificateCompletion = {
  totalLessons?: number | null
  completedLessons?: number | null
  completionPercentage?: number | null
}
type CertificateEligibility = {
  success?: boolean
  eligible?: boolean
  certificateId?: string
  reason?: string
  completion?: CertificateCompletion
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const tenantId = await getCurrentTenantId()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const { courseId, userId: targetUserId } = body

    if (!courseId) {
      return NextResponse.json({ error: 'Missing courseId' }, { status: 400 })
    }

    // Validate course belongs to tenant
    const { data: course } = await supabase
      .from('courses')
      .select('course_id, author_id')
      .eq('course_id', courseId)
      .eq('tenant_id', tenantId)
      .single()

    if (!course) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 })
    }

    // If userId is provided, this is a teacher-initiated issuance
    const isTeacherIssue = !!targetUserId && targetUserId !== user.id
    const studentId = targetUserId || user.id

    if (isTeacherIssue) {
      // Verify teacher/admin role via tenant_users (authoritative)
      const { data: tenantUser } = await supabase
        .from('tenant_users')
        .select('role')
        .eq('user_id', user.id)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .maybeSingle()

      const isTeacherOrAdmin = tenantUser?.role === 'teacher' || tenantUser?.role === 'admin'
      if (!isTeacherOrAdmin) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }

      // Verify teacher owns this course (unless admin)
      if (tenantUser?.role !== 'admin' && course.author_id !== user.id) {
        return NextResponse.json({ error: 'Not authorized for this course' }, { status: 403 })
      }
    } else {
      // Self-serve issuance (#543). Eligibility below falls through to a raw
      // `lesson_completions` count, so without this the school's credential is
      // mintable by anyone who can write completions — and until this change
      // that was any authenticated user, for any lesson id. `entitlements` is
      // the source of truth; an `enrollments` row is not an access grant.
      const accessState = await resolveCourseAccessState(supabase, user.id, Number(courseId))
      if (accessState !== 'granted') {
        return NextResponse.json(
          {
            error:
              accessState === 'suspended'
                ? "Your school's access is currently suspended"
                : 'You do not have access to this course',
            accessDenied: true,
            accessSuspended: accessState === 'suspended',
          },
          { status: 403 }
        )
      }
    }

    // Check if certificate already exists
    const { data: existingCert } = await supabase
      .from('certificates')
      .select('certificate_id')
      .eq('user_id', studentId)
      .eq('course_id', courseId)
      .is('revoked_at', null)
      .maybeSingle()

    if (existingCert) {
      return NextResponse.json({
        success: false,
        reason: 'Certificate already issued',
        certificateId: existingCert.certificate_id,
      })
    }

    // Try the full issuance pipeline first (with crypto signing)
    // Falls back to simplified issuance if keys/packages aren't configured
    try {
      const { issueCertificate } = await import('@/lib/certificates/issue-certificate')
      const result = await issueCertificate(studentId, courseId)

      if (result.success) {
        // Attributed to the STUDENT even on a teacher-initiated issuance —
        // the credential is theirs, and `issued_by` carries who pressed it.
        await track(
          ANALYTICS_EVENTS.CERTIFICATE_ISSUED,
          {
            certificate_id: result.certificateId,
            course_id: Number(courseId),
            issued_by: isTeacherIssue ? 'teacher' : 'self',
            issuance_path: 'signed',
          },
          { userId: studentId, tenantId }
        )

        // Send certificate issued email (non-blocking). The response carries
        // whether it actually went out so the teacher can share the verify
        // link instead when the platform mailer is not configured (#676).
        let emailSent = false
        const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://app.example.com'
        const verifyUrl = `${appUrl}/verify/${result.certificateId}`
        try {
          const adminClient = createAdminClient()
          const [{ data: authUser }, { data: courseRow }, brand] = await Promise.all([
            adminClient.auth.admin.getUserById(studentId),
            supabase.from('courses').select('title').eq('course_id', courseId).single(),
            getSchoolBrand(tenantId),
          ])

          if (authUser?.user?.email && result.certificateId) {
            const template = certificateIssuedTemplate({
              studentName: authUser.user.user_metadata?.full_name || authUser.user.email,
              courseTitle: courseRow?.title || 'the course',
              schoolName: brand.name || 'LMS Platform',
              verifyUrl,
              downloadUrl: `${appUrl}/api/certificates/${result.certificateId}?format=pdf`,
              brand,
            })
            emailSent = await sendEmail({ to: authUser.user.email, ...template })
          }
        } catch (emailErr) {
          console.error('Failed to send certificate email:', emailErr)
        }

        return NextResponse.json({
          success: true,
          certificateId: result.certificateId,
          emailSent,
          verifyUrl,
        })
      }

      return NextResponse.json({
        success: false,
        error: result.error,
        reason: result.reason,
      }, { status: 400 })
    } catch (pipelineError) {
      console.error('Full verifiable issuance pipeline error:', pipelineError)
      return NextResponse.json({
        success: false,
        error: pipelineError instanceof Error ? pipelineError.message : 'Issuance failed',
      }, { status: 500 })
    }
  } catch (error) {
    console.error('Certificate issuance error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const tenantId = await getCurrentTenantId()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const courseId = searchParams.get('courseId')

    if (!courseId) {
      return NextResponse.json({ error: 'Missing courseId' }, { status: 400 })
    }

    // Validate course belongs to tenant
    const { data: course } = await supabase
      .from('courses')
      .select('course_id')
      .eq('course_id', parseInt(courseId))
      .eq('tenant_id', tenantId)
      .single()

    if (!course) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 })
    }

    // Check eligibility via RPC
    try {
      const { data, error } = await supabase.rpc('check_and_issue_certificate', {
        p_user_id: user.id,
        p_course_id: parseInt(courseId),
      })

      if (error) throw error

      const eligibility = data as CertificateEligibility | null
      return NextResponse.json({
        eligible: eligibility?.eligible || false,
        completion: eligibility?.completion,
        reason: eligibility?.reason,
      })
    } catch {
      // Fallback: simple completion check
      const { count: totalLessons } = await supabase
        .from('lessons')
        .select('*', { count: 'exact', head: true })
        .eq('course_id', parseInt(courseId))

      const { count: completedLessons } = await supabase
        .from('lesson_completions')
        .select('*, lessons!inner(course_id)', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('lessons.course_id', parseInt(courseId))

      const eligible = totalLessons != null && totalLessons > 0 && (completedLessons ?? 0) >= totalLessons

      return NextResponse.json({
        eligible,
        completion: { totalLessons, completedLessons, completionPercentage: eligible ? 100 : Math.round(((completedLessons ?? 0) / (totalLessons || 1)) * 100) },
      })
    }
  } catch (error) {
    console.error('Eligibility check error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
