import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Guard: every `process.env.NAME` read in app code must be documented in
// .env.sample — an assignment line (`NAME=`) or a commented mention of the
// name counts — or be listed in ALLOWED below with a reason. Bracket reads
// (`process.env['X']`) are out of scope: this guard covers the dot form only,
// which is what a contributor grepping the repo sees.

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SCAN_DIRS = [
  'app',
  'components',
  'lib',
  'hooks',
  'services',
  'cloudflare',
]

const ALLOWED: Record<string, string> = {
  NODE_ENV: 'set by Node itself',
  NEXT_PHASE: 'set by Next.js during the build',
  NEXT_PUBLIC_BUILD_TIME:
    'stamped by next.config.mjs at build time, never from .env',
  REELY_BUILD_WORKERS:
    'the export build worker count published by next.config.mjs, never from .env',
}

function stripComments(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function walk(dir: string, out: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|mjs|js)$/.test(entry)) out.push(full)
  }
  return out
}

function readEnvNames() {
  const names = new Set<string>()
  for (const dir of SCAN_DIRS) {
    for (const file of walk(path.join(ROOT, dir))) {
      const source = stripComments(readFileSync(file, 'utf8'))
      for (const match of source.matchAll(
        /process\.env\.([A-Z_][A-Z0-9_]*)/g
      )) {
        names.add(match[1])
      }
    }
  }
  return names
}

function documentedNames() {
  const sample = readFileSync(path.join(ROOT, '.env.sample'), 'utf8')
  const names = new Set<string>()
  for (const rawLine of sample.split('\n')) {
    const line = rawLine.replace(/^\s*#\s*/, '')
    const match = /^([A-Z_][A-Z0-9_]*)(?=\s|=)/.exec(line)
    if (match) names.add(match[1])
  }
  return names
}

describe('every process.env read is documented in .env.sample', () => {
  const documented = documentedNames()
  const names = readEnvNames()

  it('documents all dot-access env reads (or allowlists them)', () => {
    const undocumented = [...names]
      .filter((name) => !documented.has(name) && !(name in ALLOWED))
      .sort()
    expect(undocumented).toEqual([])
  })

  it('documents each allowlisted name with a reason', () => {
    for (const [name, reason] of Object.entries(ALLOWED)) {
      expect(
        reason.trim().length,
        `missing reason for ${name}`
      ).toBeGreaterThan(0)
    }
  })
})
