import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const execFileAsync = promisify(execFile)
const SCRIPT_PATH = path.resolve(process.cwd(), 'scripts/run-onboarding-cron.sh')

describe('OPS-04 — Onboarding Cron Runtime Wrapper', () => {
  it('fails cleanly without leaking secrets when CRON_SECRET is missing', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ops04-missing-'))
    const envFile = path.join(dir, '.env.local')
    writeFileSync(envFile, 'NEXT_PUBLIC_APP_NAME=HOTTN\n', 'utf8')

    try {
      await expect(
        execFileAsync('bash', [SCRIPT_PATH], {
          env: {
            ...process.env,
            ENV_FILE: envFile,
            LOCK_DIR: path.join(dir, 'lock'),
          },
        }),
      ).rejects.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads CRON_SECRET at runtime, sends Bearer header, and logs non-PII status', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ops04-ok-'))
    const envFile = path.join(dir, '.env.local')
    const secret = 'synthetic_test_cron_secret_123456'
    writeFileSync(envFile, `CRON_SECRET=${secret}\n`, 'utf8')

    let receivedAuth: string | undefined
    const server = http.createServer((req, res) => {
      receivedAuth = req.headers.authorization
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, sent: 0, skipped: 0 }))
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address() as { port: number }

    try {
      const { stdout } = await execFileAsync('bash', [SCRIPT_PATH], {
        env: {
          ...process.env,
          ENV_FILE: envFile,
          CRON_URL: `http://127.0.0.1:${addr.port}/api/cron/onboarding-drip`,
          LOCK_DIR: path.join(dir, 'lock'),
        },
      })

      expect(receivedAuth).toBe(`Bearer ${secret}`)
      expect(stdout).toContain('[onboarding-cron] OK status=200')
      expect(stdout).not.toContain(secret)
    } finally {
      server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
