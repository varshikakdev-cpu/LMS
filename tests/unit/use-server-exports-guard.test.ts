import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function walkTsFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) results.push(...walkTsFiles(full))
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) results.push(full)
  }
  return results
}

describe('"use server" module export guard (REL-111-01)', () => {
  it('ensures no "use server" file exports non-async-function values', () => {
    const appDir = path.resolve(process.cwd(), 'app')
    const violations: string[] = []

    for (const file of walkTsFiles(appDir)) {
      const content = fs.readFileSync(file, 'utf8')
      if (!/^\s*['"]use server['"]/m.test(content)) continue

      const lines = content.split('\n')
      lines.forEach((line, idx) => {
        if (
          /^export\s+(const|let|var|class|enum|function\s)/.test(line) &&
          !/^export\s+async\s+function/.test(line)
        ) {
          violations.push(`${path.relative(process.cwd(), file)}:${idx + 1}: ${line.trim()}`)
        }
      })
    }

    expect(violations).toEqual([])
  })
})
