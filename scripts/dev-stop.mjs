#!/usr/bin/env node
/**
 * Stop every local server this checkout started: `pnpm dev`, `pnpm preview`
 * (wrangler/workerd), on any of the dev ports — and prove the ports are free.
 *
 *   pnpm dev:stop
 *
 * Exists because stopping the `pnpm dev` task is not enough: Next's
 * start-server.js child keeps listening after its parent is gone, and a server
 * left running on :3000 is what pushed the next session onto :3001. Only
 * servers THIS checkout started are killed (scripts/lib/dev-servers.mjs), so
 * another worktree's or project's on the same port is left alone and reported.
 *
 * Windows-only (netstat + taskkill + CIM), which is where this repo is run.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { serverOwner } from './lib/dev-servers.mjs'

const PORTS = [3000, 3001, 3002, 8787, 8788]
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

if (process.platform !== 'win32') {
  console.error(
    'dev:stop is Windows-only; use `lsof -i :3000` and kill elsewhere.'
  )
  process.exit(1)
}

const listeners = () => {
  const out = execFileSync('netstat', ['-ano'], { encoding: 'utf8' })
  const found = new Map()
  for (const line of out.split('\n')) {
    if (!line.includes('LISTENING')) continue
    const cols = line.trim().split(/\s+/)
    const port = Number(cols[1]?.split(':').pop())
    if (PORTS.includes(port)) found.set(Number(cols[4]), port)
  }
  return found
}

const processTable = () => {
  const out = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      // Without UTF-8 a curly quote in anyone's command line arrives as a plain
      // one, unescaped, and the JSON does not parse.
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  return new Map(
    JSON.parse(out).map((row) => [
      row.ProcessId,
      { parent: row.ParentProcessId, command: row.CommandLine ?? '' },
    ])
  )
}

const worktrees = () =>
  execFileSync('git', ['worktree', 'list', '--porcelain'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => path.resolve(line.slice('worktree '.length).trim()))

/** The pid in a checkout's `next dev` lock, which goes when the server does. */
const lockPid = (checkout) => {
  try {
    const lock = path.join(checkout, '.next', 'dev', 'lock')
    return JSON.parse(readFileSync(lock, 'utf8')).pid
  } catch {
    return undefined
  }
}

const before = listeners()
let killed = 0
const foreign = []
const processes = before.size ? processTable() : new Map()
const checkouts = before.size ? worktrees() : []
const locks = new Map(checkouts.map((dir) => [lockPid(dir), dir]))
for (const [pid, port] of before) {
  const owner = serverOwner(pid, { processes, checkouts, locks })
  if (owner?.toLowerCase() !== root.toLowerCase()) {
    const whose = owner ?? processes.get(pid)?.command.slice(0, 90)
    foreign.push(`:${port} pid ${pid} (${whose || 'unknown'})`)
    continue
  }
  execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
    stdio: 'ignore',
  })
  console.log(`killed :${port} pid ${pid}`)
  killed += 1
}

const still = [...listeners()].filter(
  ([pid]) => before.has(pid) && !foreign.some((f) => f.includes(`pid ${pid} `))
)
if (still.length) {
  console.error(
    `::error::still listening: ${still.map(([pid, port]) => `:${port} pid ${pid}`).join(', ')}`
  )
  process.exit(1)
}
if (foreign.length)
  console.log(`left alone (not this checkout): ${foreign.join('; ')}`)
console.log(
  killed
    ? `dev:stop — ${killed} server(s) stopped, ports free`
    : 'dev:stop — nothing of ours was running'
)
