import { NextResponse } from 'next/server'
import { resolveBuildMeta, resolveDeploymentId } from '@/lib/build/deployment-id'

export const dynamic = 'force-dynamic'

/**
 * Lightweight read-only health & build-identity endpoint for deployment verification.
 * Exposes no secrets, tenant data, or internal configuration.
 */
export async function GET() {
  const meta = resolveBuildMeta()
  return NextResponse.json(
    {
      ok: true,
      service: 'hottn-lms',
      deploymentId: resolveDeploymentId() ?? meta.deploymentId ?? null,
      commitSha: meta.commitSha ?? null,
      builtAt: meta.builtAt ?? null,
      version: meta.version ?? null,
    },
    { status: 200 },
  )
}
