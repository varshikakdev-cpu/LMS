/**
 * Public Open Badges 3.0 Issuer Profile Endpoint
 * GET /api/issuers/[tenantId]
 *
 * Emits standards-compliant Open Badges 3.0 Issuer Profile (JSON-LD).
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getSchoolBrand } from '@/lib/themes/school-brand'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  try {
    const { tenantId } = await params
    const supabase = createAdminClient()
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://lms.example.com'

    // Fetch school branding
    const brand = await getSchoolBrand(tenantId)

    // Fetch active issuer key for this school
    const { data: key } = await supabase
      .from('issuer_keys')
      .select('key_url, public_key_multibase, public_key_jwk')
      .eq('is_active', true)
      .is('revoked_at', null)
      .or(`tenant_id.eq.${tenantId},tenant_id.is.null`)
      .order('tenant_id', { ascending: false })
      .limit(1)
      .maybeSingle()

    const issuerProfile = {
      '@context': [
        'https://www.w3.org/ns/did/v1',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      id: `${appUrl}/api/issuers/${tenantId}`,
      type: 'Profile',
      name: brand?.name || 'MAKT Learning Academy',
      url: appUrl,
      email: process.env.CERTIFICATE_ISSUER_EMAIL || undefined,
      description: 'Authorized LMS Educational Institution',
      publicKey: key?.key_url || undefined,
    }

    return NextResponse.json(issuerProfile, {
      headers: {
        'Content-Type': 'application/ld+json',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      },
    })
  } catch (error) {
    console.error('Error fetching issuer profile:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
