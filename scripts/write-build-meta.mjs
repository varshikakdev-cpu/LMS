#!/usr/bin/env node
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const FULL_SHA_RE = /^[0-9a-f]{40}$/i

export function buildDeploymentMetadata(options = {}) {
  const root = options.root ?? process.cwd()
  const env = options.env ?? process.env
  const strict = Boolean(options.strict || env.STRICT_BUILD_META === '1')
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

  let commitSha = null
  const sentrySha = env.SENTRY_RELEASE?.trim()
  const explicitSha =
    env.DEPLOY_COMMIT_SHA?.trim() || (sentrySha && FULL_SHA_RE.test(sentrySha) ? sentrySha : undefined)
  if (explicitSha) {
    if (!FULL_SHA_RE.test(explicitSha)) {
      throw new Error(`Invalid DEPLOY_COMMIT_SHA "${explicitSha}": expected 40-char hex Git SHA.`)
    }
    commitSha = explicitSha.toLowerCase()
  } else if (!options.disableGit) {
    try {
      const gitSha = execSync('git rev-parse HEAD', {
        cwd: root,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim()
      if (FULL_SHA_RE.test(gitSha)) {
        commitSha = gitSha.toLowerCase()
      }
      if (strict && env.ALLOW_DIRTY_BUILD !== '1') {
        const dirty = execSync('git status --porcelain', {
          cwd: root,
          stdio: ['ignore', 'pipe', 'ignore'],
        })
          .toString()
          .trim()
        if (dirty) {
          throw new Error('Refusing strict production build from a dirty Git working tree.')
        }
      }
    } catch (err) {
      if (strict && err instanceof Error && err.message.includes('dirty')) {
        throw err
      }
      commitSha = null
    }
  }

  if (strict && !commitSha) {
    throw new Error(
      'Unidentified production build rejected: set DEPLOY_COMMIT_SHA (40-char SHA) or build from a clean Git checkout.',
    )
  }

  const now = options.now ?? new Date()
  const builtAt = now.toISOString()
  const stamp = builtAt.replace(/[-:T]/g, '').slice(0, 14) // YYYYMMDDHHmmss
  const deploymentId =
    env.NEXT_DEPLOYMENT_ID?.trim() ||
    env.SENTRY_RELEASE?.trim() ||
    (commitSha ? `${commitSha.slice(0, 8)}-${stamp}` : null)

  return {
    commitSha,
    deploymentId,
    builtAt,
    version: pkg.version ?? null,
  }
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('write-build-meta.mjs')

if (isCli) {
  const strict = process.argv.includes('--strict') || process.env.STRICT_BUILD_META === '1'
  const meta = buildDeploymentMetadata({ strict })
  const metaPath = resolve(process.cwd(), 'lib/build/build-meta.json')
  writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8')
  console.log('[build-meta] Wrote lib/build/build-meta.json:', JSON.stringify(meta))
}
