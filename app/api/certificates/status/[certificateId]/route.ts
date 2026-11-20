/**
 * Public Credential Status Endpoint
 * GET /api/certificates/status/[certificateId]
 *
 * Provides dereferenceable W3C / 1EdTech Open Badges 3.0 credential status.
 * Reflects whether a credential is valid, suspended, or revoked.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ certificateId: string }> }
) {
  try {
    const { certificateId } = await params
    const supabase = createAdminClient()

    // Query status entry or certificate directly
    const { data: statusEntry } = await supabase
      .from('credential_status_entries')
      .select('status, revocation_reason, revoked_at, updated_at')
      .eq('certificate_id', certificateId)
      .maybeSingle()

    if (statusEntry) {
      return NextResponse.json({
        '@context': [
          'https://www.w3.org/ns/credentials/v2',
          'https://w3id.org/vc/status-list/v1',
          'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
        ],
        id: `${process.env.NEXT_PUBLIC_APP_URL || ''}/api/certificates/status/${certificateId}#0`,
        type: ['BitstringStatusListEntry', '1EdTechStatusListEntry'],
        statusPurpose: 'revocation',
        statusListIndex: '0',
        status: statusEntry.status,
        revoked: statusEntry.status === 'revoked',
        revocationReason: statusEntry.revocation_reason,
        revokedAt: statusEntry.revoked_at,
        updatedAt: statusEntry.updated_at,
      })
    }

    // Fallback query on certificates table
    const { data: cert, error: certError } = await supabase
      .from('certificates')
      .select('certificate_id, revoked_at, revoke_reason, expires_at')
      .eq('certificate_id', certificateId)
      .maybeSingle()

    if (certError || !cert) {
      return NextResponse.json({ error: 'Credential status not found' }, { status: 404 })
    }

    const isRevoked = !!cert.revoked_at
    const isExpired = cert.expires_at ? new Date(cert.expires_at) < new Date() : false

    let status = 'valid'
    if (isRevoked) status = 'revoked'
    else if (isExpired) status = 'expired'

    return NextResponse.json({
      '@context': [
        'https://www.w3.org/ns/credentials/v2',
        'https://w3id.org/vc/status-list/v1',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      id: `${process.env.NEXT_PUBLIC_APP_URL || ''}/api/certificates/status/${certificateId}#0`,
      type: ['BitstringStatusListEntry', '1EdTechStatusListEntry'],
      statusPurpose: 'revocation',
      statusListIndex: '0',
      status,
      revoked: isRevoked,
      revocationReason: cert.revoke_reason,
      revokedAt: cert.revoked_at,
    })
  } catch (error) {
    console.error('Error fetching credential status:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
