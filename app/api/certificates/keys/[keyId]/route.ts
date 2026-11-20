/**
 * Public Verification Key Endpoint
 * GET /api/certificates/keys/[keyId]
 *
 * Exposes the public verification key (JWK and Multibase formats)
 * for independent Open Badges 3.0 / W3C Verifiable Credentials verification.
 * NEVER exposes private keys or secret material.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ keyId: string }> }
) {
  try {
    const { keyId } = await params
    const supabase = createAdminClient()

    const { data: key, error } = await supabase
      .from('issuer_keys')
      .select('key_id, key_name, key_type, key_url, public_key, public_key_jwk, public_key_multibase, status, revoked_at, created_at')
      .eq('key_id', keyId)
      .maybeSingle()

    if (error || !key) {
      return NextResponse.json({ error: 'Issuer key not found' }, { status: 404 })
    }

    return NextResponse.json({
      '@context': [
        'https://www.w3.org/ns/did/v1',
        'https://w3id.org/security/suites/ed25519-2020/v1',
      ],
      id: key.key_url,
      type: 'Ed25519VerificationKey2020',
      controller: key.key_url.split('/api/certificates/keys/')[0],
      publicKeyMultibase: key.public_key_multibase,
      publicKeyJwk: key.public_key_jwk,
      status: key.status || (key.revoked_at ? 'revoked' : 'active'),
      revoked: !!key.revoked_at,
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      },
    })
  } catch (error) {
    console.error('Error fetching issuer key:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
