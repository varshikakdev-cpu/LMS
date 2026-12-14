#!/usr/bin/env node
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const metaPath = resolve(root, 'lib/build/build-meta.json')

let existingMeta = {}
if (existsSync(metaPath)) {
  try {
    existingMeta = JSON.parse(readFileSync(metaPath, 'utf8'))
  } catch {
    existingMeta = {}
  }
}

let commitSha = null
try {
  commitSha = execSync('git rev-parse --short HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim()
} catch {
  commitSha = typeof existingMeta.commitSha === 'string' && existingMeta.commitSha ? existingMeta.commitSha : null
}

const builtAt = new Date().toISOString()
const deploymentId =
  process.env.NEXT_DEPLOYMENT_ID?.trim() ||
  process.env.SENTRY_RELEASE?.trim() ||
  (commitSha ? `${commitSha}-${builtAt.slice(0, 10).replace(/-/g, '')}` : null)

const meta = {
  commitSha,
  deploymentId,
  builtAt,
  version: pkg.version ?? null,
}

writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8')
console.log('[build-meta] Wrote lib/build/build-meta.json:', JSON.stringify(meta))
