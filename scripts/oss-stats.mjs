// pnpm oss:stats — where the repo stands against the Claude for Open Source
// criteria: 20+ unique external contributors with merged PRs, 100+ external PRs.
// Uses the `gh` CLI (must be logged in). Exits non-zero, naming the status, on failure.
import { execFileSync } from 'node:child_process'

const OWNER = 'Vette1123'
const REPO = `${OWNER}/movies-streaming-platform`
const THRESHOLD_CONTRIBUTORS = 20
const THRESHOLD_PRS = 100

const fail = (what, err) => {
  const detail = String(err?.stderr || err?.message || err)
    .trim()
    .split('\n')[0]
  console.error(`oss:stats FAILED (${what}): ${detail}`)
  process.exit(err?.status || 1)
}

const gh = (args, what) => {
  try {
    return execFileSync('gh', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (err) {
    return fail(what, err)
  }
}
const api = (path, what, extra = []) =>
  JSON.parse(gh(['api', path, ...extra], what))

const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10)
const isBot = (u) => !u || u.type === 'Bot' || /\[bot\]$/.test(u.login ?? '')

const repo = api(`repos/${REPO}`, 'repo')
let clones = { uniques: 'n/a' }
let views = { uniques: 'n/a' }
try {
  clones = JSON.parse(
    execFileSync('gh', ['api', `repos/${REPO}/traffic/clones`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  )
  views = JSON.parse(
    execFileSync('gh', ['api', `repos/${REPO}/traffic/views`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  )
} catch {
  // traffic needs push access; leave n/a
}

// Merged PRs in the last 12 months, authors other than the owner and bots.
const merged = JSON.parse(
  gh(
    [
      'pr',
      'list',
      '-R',
      REPO,
      '--state',
      'merged',
      '--search',
      `merged:>=${since}`,
      '--limit',
      '1000',
      '--json',
      'author,number',
    ],
    'merged PRs'
  )
)
const external = merged.filter(
  (p) =>
    p.author &&
    !p.author.is_bot &&
    p.author.login !== OWNER &&
    !/\[bot\]$|^app\//.test(p.author.login)
)
const people = new Set(external.map((p) => p.author.login))

// The owner's merged PRs into other people's PUBLIC repos.
const mine = JSON.parse(
  gh(
    [
      'search',
      'prs',
      '--author',
      OWNER,
      '--merged',
      `--merged-at=>=${since}`,
      '--limit',
      '1000',
      '--json',
      'repository,number',
    ],
    'owner PRs'
  )
)
const outbound = mine.filter(
  (p) => !p.repository.nameWithOwner.startsWith(`${OWNER}/`)
)
const publicRepos = new Map()
for (const name of new Set(outbound.map((p) => p.repository.nameWithOwner))) {
  try {
    publicRepos.set(
      name,
      api(`repos/${name}`, `repo ${name}`).private === false
    )
  } catch {
    publicRepos.set(name, false)
  }
}
const outboundPublic = outbound.filter((p) =>
  publicRepos.get(p.repository.nameWithOwner)
)

const row = (label, value, threshold) =>
  `${label.padEnd(46)} ${String(value).padStart(5)}${threshold ? `  / ${threshold}  ${value >= threshold ? 'MET' : 'NOT MET'}` : ''}`

console.log(`oss:stats for ${REPO}, window since ${since}`)
console.log(row('stars', repo.stargazers_count))
console.log(row('forks', repo.forks_count))
console.log(row('clones, 14d (unique)', clones.uniques))
console.log(row('views, 14d (unique)', views.uniques))
console.log(row('external merged PRs (repo, 12 mo)', external.length))
console.log(
  row(
    'unique external contributors (merged PRs)',
    people.size,
    THRESHOLD_CONTRIBUTORS
  )
)
console.log(
  row(
    `${OWNER} merged PRs into others' public repos`,
    outboundPublic.length,
    THRESHOLD_PRS
  )
)
