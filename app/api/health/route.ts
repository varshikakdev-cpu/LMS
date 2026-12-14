import { NextResponse } from 'next/server'
import { resolveDeploymentId } from '@/lib/build/deployment-id'

export const dynamic = 'force-dynamic'

/**
 * Lightweight read-only health & build-identity endpoint for deployment verification.
 * Exposes no secrets, tenant data, or internal configuration.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: 'hottn-lms',
      deploymentId: resolveDeploymentId() ?? null,
    },
    { status: 200 },
  )
}
