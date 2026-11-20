/**
 * Certificate Issuance Orchestration
 * Main function to issue certificates when students complete courses
 */

import { createClient } from '@/lib/supabase/server';
import type { Json } from '@/lib/database.types';
import { generateAchievementCredential } from './open-badges';
import { getSchoolBrand } from '@/lib/themes/school-brand';
import { resolveCertificateDesign } from './default-design';
import { evaluateCourseEligibility } from './eligibility-service';
import { getOrCreateActiveIssuerKey, signCredentialWithKey } from './key-management';

// =====================================================
// Types
// =====================================================

/** `check_and_issue_certificate` RPC completion payload (stored as `completion_data`). */
type CertificateCompletion = {
    completedAt: string;
    averageExamScore?: number | null;
    [key: string]: Json | undefined;
};

export interface IssueCertificateResult {
    success: boolean;
    certificateId?: string;
    error?: string;
    reason?: string;
}

// =====================================================
// Main Issuance Function
// =====================================================

/**
 * Issue certificate for a student who completed a course
 */
export async function issueCertificate(
    userId: string,
    courseId: number
): Promise<IssueCertificateResult> {
    try {
        const supabase = await createClient();

        // 1. Check if already has a valid certificate (strictly idempotent)
        const { data: existingCert } = await supabase
            .from('certificates')
            .select('certificate_id')
            .eq('user_id', userId)
            .eq('course_id', courseId)
            .is('revoked_at', null)
            .maybeSingle();

        if (existingCert) {
            return {
                success: true,
                certificateId: existingCert.certificate_id,
                reason: 'Certificate already issued',
            };
        }

        // 2. Get template and course info
        const { data: template, error: templateError } = await supabase
            .from('certificate_templates')
            .select('*, course:courses(*)')
            .eq('course_id', courseId)
            .eq('is_active', true)
            .single();

        if (templateError || !template) {
            return {
                success: false,
                error: 'No active certificate template found for this course',
            };
        }

        // 3. Authoritative server-side eligibility check
        const eligibility = await evaluateCourseEligibility(
            supabase,
            userId,
            courseId,
            template.course.tenant_id
        );

        if (!eligibility.eligible) {
            return {
                success: false,
                reason: eligibility.reason || 'Student is not yet eligible for certificate',
            };
        }

        // 4. Get user profile
        const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .single();

        if (profileError || !profile) {
            return {
                success: false,
                error: 'User profile not found',
            };
        }

        // 5. Get enrollment info
        const { data: enrollment } = await supabase
            .from('enrollments')
            .select('*')
            .eq('user_id', userId)
            .eq('course_id', courseId)
            .single();

        // 6. Generate verification code
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let verificationCode = '';
        for (let i = 0; i < 20; i++) {
            verificationCode += chars.charAt(Math.floor(Math.random() * chars.length));
        }

        // 7. Get app configuration
        const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://lms.example.com';
        const issuerName = template.issuer_name || process.env.CERTIFICATE_ISSUER_NAME || 'LMS Academy';

        // 8. Generate Open Badges 3.0 credential
        const issuedAt = new Date();
        const expiresAt = template.expiration_days
            ? new Date(Date.now() + template.expiration_days * 24 * 60 * 60 * 1000)
            : null;

        const credential = generateAchievementCredential(
            {
                certificateId: '', // Will be updated after insert
                userId,
                userEmail: profile.email || '',
                userName: profile.full_name || profile.username || 'Student',
                courseId,
                courseTitle: template.course.title,
                courseDescription: template.course.description || '',
                completionData: {
                    totalLessons: eligibility.completionSnapshot.totalLessons,
                    completedLessons: eligibility.completionSnapshot.completedLessons,
                    completionPercentage: eligibility.completionSnapshot.lessonCompletionPct,
                    totalExams: eligibility.completionSnapshot.totalExams,
                    submittedExams: eligibility.completionSnapshot.submittedExams,
                    averageExamScore: eligibility.completionSnapshot.averageExamScore,
                    allExamsPassed: eligibility.completionSnapshot.allExamsPassed,
                    completedAt: eligibility.completionSnapshot.completedAt,
                },
                verificationCode,
                issuedAt,
                expiresAt,
                template,
            },
            appUrl,
            issuerName
        );

        // 9. Get or provision active issuer key for tenant
        const issuerKey = await getOrCreateActiveIssuerKey(
            supabase,
            template.course.tenant_id,
            appUrl
        );

        // 10. Sign credential using Ed25519
        const signedCredential = await signCredentialWithKey(credential, issuerKey);

        // 11. Insert certificate record
        const { data: certificate, error: insertError } = await supabase
            .from('certificates')
            .insert({
                user_id: userId,
                course_id: courseId,
                template_id: template.template_id,
                enrollment_id: enrollment?.enrollment_id,
                verification_code: verificationCode,
                credential_json: signedCredential,
                completion_data: eligibility.completionSnapshot as unknown as Json,
                issued_at: issuedAt.toISOString(),
                expires_at: expiresAt?.toISOString(),
                tenant_id: template.course.tenant_id,
                signing_key_id: issuerKey.key_id,
            })
            .select()
            .single();

        if (insertError || !certificate) {
            throw insertError || new Error('Failed to insert certificate');
        }

        // 12. Create credential status entry
        await supabase
            .from('credential_status_entries')
            .upsert({
                certificate_id: certificate.certificate_id,
                tenant_id: template.course.tenant_id,
                status: 'valid',
            }, { onConflict: 'certificate_id' });

        // 13. Create credential audit event
        await supabase.from('credential_audit_events').insert({
            certificate_id: certificate.certificate_id,
            tenant_id: template.course.tenant_id,
            actor_id: userId,
            event_type: 'issued',
            metadata: {
                verification_code: verificationCode,
                signing_key_id: issuerKey.key_id,
                completion_snapshot: eligibility.completionSnapshot,
            },
        });

        // 11. Resolve the school brand — the default design's ink, never a
        // custom template's own colours (#765).
        const brand = await getSchoolBrand(template.course.tenant_id);
        const design = resolveCertificateDesign(template.design_settings, brand.outputs);

        // 12. Generate PDF certificate
        const verificationUrl = `${appUrl}/verify/${verificationCode}`;

        const { generateAndUploadPDF } = await import('./pdf-generator');
        const pdfUrl = await generateAndUploadPDF(
            {
                studentName: profile.full_name || profile.username || 'Student',
                courseTitle: template.course.title,
                completionDate: new Date(eligibility.completionSnapshot.completedAt),
                issuedDate: issuedAt,
                verificationCode,
                verificationUrl,
                issuerName,
                issuerLogo: template.logo_url,
                signatureName: template.signature_name,
                signatureTitle: template.signature_title,
                signatureImage: template.signature_image_url,
                score: eligibility.completionSnapshot.averageExamScore,
                design,
                showQrCode: template.design_settings?.show_qr_code,
            },
            certificate.certificate_id,
            supabase
        );

        // 13. Generate badge image
        const { generateAndUploadBadge } = await import('./badge-generator');
        const badgeUrl = await generateAndUploadBadge(
            {
                courseTitle: template.course.title,
                studentName: profile.full_name || profile.username || 'Student',
                issuedDate: issuedAt,
                issuerName,
                issuerLogo: template.logo_url,
                design,
                credential: signedCredential,
            },
            certificate.certificate_id,
            supabase
        );

        // 14. Update certificate with file URLs
        const { error: updateError } = await supabase
            .from('certificates')
            .update({
                pdf_url: pdfUrl,
                badge_image_url: badgeUrl,
            })
            .eq('certificate_id', certificate.certificate_id);

        if (updateError) {
            console.error('Failed to update certificate URLs:', updateError);
        }

        // 15. Update issuer key usage
        await supabase
            .from('issuer_keys')
            .update({
                last_used_at: new Date().toISOString(),
                usage_count: (issuerKey.usage_count || 0) + 1,
            })
            .eq('key_id', issuerKey.key_id);

        // 16. Send notification to student
        await supabase.from('notifications').insert({
            user_id: userId,
            tenant_id: template.course.tenant_id,
            notification_type: 'certificate_issued',
            message: `Congratulations! You've earned a certificate for completing ${template.course.title}`,
            metadata: {
                certificate_id: certificate.certificate_id,
                course_id: courseId,
                verification_url: verificationUrl,
            },
        });

        return {
            success: true,
            certificateId: certificate.certificate_id,
        };
    } catch (error) {
        console.error('Certificate issuance error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
        };
    }
}

/**
 * Check if student is eligible for certificate
 */
export async function checkCertificateEligibility(
    userId: string,
    courseId: number
): Promise<{
    eligible: boolean;
    completion?: CertificateCompletion;
    reason?: string;
}> {
    try {
        const supabase = await createClient();

        const { data, error } = await supabase.rpc('check_and_issue_certificate', {
            p_user_id: userId,
            p_course_id: courseId,
        });

        if (error) {
            throw error;
        }

        return {
            eligible: data.eligible || false,
            completion: data.completion,
            reason: data.reason,
        };
    } catch (error) {
        console.error('Eligibility check error:', error);
        return {
            eligible: false,
            reason: 'Error checking eligibility',
        };
    }
}

/**
 * Revoke a certificate
 */
export async function revokeCertificate(
    certificateId: string,
    revokedBy: string,
    reason: string
): Promise<{ success: boolean; error?: string }> {
    try {
        if (!reason?.trim()) {
            return { success: false, error: 'Revocation reason is required' };
        }

        const supabase = await createClient();

        // 1. Fetch certificate
        const { data: cert } = await supabase
            .from('certificates')
            .select('certificate_id, tenant_id, revoked_at')
            .eq('certificate_id', certificateId)
            .maybeSingle();

        if (!cert) {
            return { success: false, error: 'Certificate not found' };
        }

        if (cert.revoked_at) {
            return { success: false, error: 'Certificate is already revoked' };
        }

        const now = new Date().toISOString();

        // 2. Update certificate record
        const { error } = await supabase
            .from('certificates')
            .update({
                revoked_at: now,
                revoked_by: revokedBy,
                revoke_reason: reason.trim(),
            })
            .eq('certificate_id', certificateId);

        if (error) {
            throw error;
        }

        // 3. Update credential_status_entries
        await supabase
            .from('credential_status_entries')
            .upsert({
                certificate_id: certificateId,
                tenant_id: cert.tenant_id,
                status: 'revoked',
                revocation_reason: reason.trim(),
                revoked_at: now,
                revoked_by: revokedBy,
                updated_at: now,
            }, { onConflict: 'certificate_id' });

        // 4. Record audit event
        await supabase.from('credential_audit_events').insert({
            certificate_id: certificateId,
            tenant_id: cert.tenant_id,
            actor_id: revokedBy,
            event_type: 'revoked',
            metadata: {
                reason: reason.trim(),
                revoked_at: now,
            },
        });

        return { success: true };
    } catch (error) {
        console.error('Certificate revocation error:', error);
        return {
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
        };
    }
}
