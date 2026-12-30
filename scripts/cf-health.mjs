// Production health check for the Cloudflare deployment. Read-only.
//
//   pnpm cf:health            last 24h
//   pnpm cf:health 3          last 3h
//
// This exists because the Cloudflare dashboard cannot answer "is the site
// healthy" for this architecture, and reading it wrong has cost real debugging
// time twice. Two traps it encodes:
//
// 1. MOST 5xx IN THE ZONE ARE NOT REAL. Requests carry a `requestSource`, and
//    only `eyeball` is a browser. The rest are Cloudflare's own internal
//    machinery, which logs synthetic statuses:
//      - `edgeWorkerCacheAPI` — the Worker's `caches.default` bookkeeping
//        (cloudflare/worker.js `cached()`): a match MISS logs 504 and the put
//        logs 204, paired on the same path. Permanent and harmless.
//      - `earlyHintsCache` — was ~23k phantom 504s/day until Early Hints was
//        turned off (see scripts/cf-waf-setup.mjs).
//    A 2026-08-03 audit spent 20 minutes proving the 25%-failure dashboard was
//    entirely this. Hence: 5xx is reported eyeball-only.
//
// 2. CPU IS AN ACCOUNT-LEVEL DATASET. Page views are static assets and never
//    invoke the Worker, so zone traffic says nothing about the 10ms CPU budget.
//    `workersInvocationsAdaptive` is the only place kills are visible. NOTE the
//    token in .env.local is zone-scoped for most things: `viewer{accounts{...}}`
//    is rejected unless it is filtered by `accountTag`, which is why an
//    unfiltered query looks like an empty result rather than an auth error.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { AI_CRAWLER_UAS } from './lib/ai-crawlers.mjs'
import {
  CHECKS_PER_DAY,
  LATE_AFTER_MS,
  SENDS_PER_TICK,
  SWEEP_SQL,
  sweepGrade,
} from './lib/alert-sweep.mjs'
import { bucketFor } from './lib/cf-buckets.mjs'
import { isCrawlerFire } from './lib/crawler-403.mjs'
import { eyeball5xxGrade } from './lib/eyeball-5xx.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = process.env.CLOUDFLARE_API_TOKEN
const ZONE_NAME = process.env.CF_ZONE_NAME || 'reely.space'
const HOURS = Number(process.argv[2]) || 24

if (!TOKEN) {
  console.error('Set CLOUDFLARE_API_TOKEN (or put it in .env.local).')
  process.exit(1)
}

// Account id and script name come from wrangler.jsonc so this can never drift
// from what is actually deployed. Regex rather than a JSONC parser: two fields.
const wrangler = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8')
const field = (name) =>
  wrangler.match(new RegExp(`"${name}":\\s*"([^"]+)"`))?.[1]
const ACCOUNT_ID = field('account_id')
const SCRIPT_NAME = field('name')

// Free-plan ceilings. Exceeding these is what takes the site down, so they are
// the thresholds the check grades against.
const LIMITS = {
  invocationsPerDay: 100_000,
  subrequestsPerInvocation: 50,
  cpuMsPerInvocation: 10,
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const now = Date.now()
const SINCE = iso(now - HOURS * 3600e3)
const UNTIL = iso(now)

async function gql(query) {
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  })
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(body.errors.map((e) => e.message).join(' | '))
  }
  return body.data.viewer
}

async function zoneId() {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(ZONE_NAME)}`,
    { headers: { Authorization: `Bearer ${TOKEN}` } }
  )
  const body = await res.json()
  if (!body.result?.length) throw new Error(`Zone not found: ${ZONE_NAME}`)
  return body.result[0].id
}

const pct = (part, whole) => (whole ? (100 * part) / whole : 0)
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0)

/**
 * `true` passes, `false` fails the run, `'warn'` prints but does not fail.
 *
 * The warn state exists because the useful signal for a resource budget arrives
 * before the budget is spent: a check that only fires at 100% tells you about an
 * outage you already had. Anything on a free-plan ceiling gets a margin band.
 */
const results = []
const MARK = { true: '✓', false: '✗', warn: '!' }
function grade(status, label, detail) {
  results.push({ status, label, detail })
  console.log(`${MARK[status]} ${label}\n    ${detail}`)
}

/** Pass under `warnAt`, warn between `warnAt` and `limit`, fail at `limit`. */
const band = (value, warnAt, limit) => {
  if (value >= limit) return false
  if (value >= warnAt) return 'warn'
  return true
}

/**
 * `pnpm cf:health 3 --quota`: the hourly quota alarm (.github/workflows/
 * quota-watch.yml). Account-wide, every Worker together, because that is what
 * Cloudflare counts against the 100k/day cap. Fails at QUOTA_ALARM of the cap
 * projected from the window, so a scrape is caught hours before Cloudflare's own
 * email: on 2026-11-19 a cloud-hosted fleet took the account to 93% before
 * anyone looked.
 */
const QUOTA_ALARM = 0.5

async function checkQuota() {
  const filter = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}"`
  const { accounts } =
    await gql(`query{viewer{accounts(filter:{accountTag:"${ACCOUNT_ID}"}){
    w: workersInvocationsAdaptive(limit:100,filter:{${filter}}){
      dimensions{scriptName} sum{requests}}}}}`)
  const rows = accounts[0].w
  const perDay = (sum(rows, (r) => r.sum.requests) / HOURS) * 24
  const cap = LIMITS.invocationsPerDay
  grade(
    perDay < cap * QUOTA_ALARM,
    `Account invocations: ${Math.round(perDay).toLocaleString()}/day projected from ${HOURS}h (${pct(perDay, cap).toFixed(0)}% of cap, alarm at ${QUOTA_ALARM * 100}%)`,
    rows.map((r) => `${r.dimensions.scriptName} ${r.sum.requests}`).join(', ') +
      ' — run `pnpm cf:cpu 3` for the route, then check the WAF (scripts/cf-waf-setup.mjs)'
  )
  await checkLogEvents()
}

/**
 * Workers Logs events, account-wide: every Worker's logs count against one
 * daily allowance, separate from the request cap. On 2026-12-03 Cloudflare
 * mailed "Observability usage at 90% of the daily limit" after 118,694 events,
 * and nothing here had looked. Same projection and same 50% alarm as the
 * invocations line above, so the quota issue opens hours before that email.
 * wrangler.jsonc samples the site Worker at 0.5; this catches anything else —
 * an unsampled Worker, or a code path that logs many lines per request.
 */
const LOG_EVENTS_PER_DAY = 200_000

async function checkLogEvents() {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/workers/observability/telemetry/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        queryId: 'cf-health-log-events',
        timeframe: { from: Date.parse(SINCE), to: Date.parse(UNTIL) },
        view: 'calculations',
        parameters: {
          calculations: [{ operator: 'count' }],
          groupBys: [{ type: 'string', value: '$metadata.service' }],
          limit: 50,
        },
      }),
    }
  )
  const body = await res.json().catch(() => null)
  const aggregates = body?.result?.calculations?.[0]?.aggregates
  if (!res.ok || !aggregates) {
    // A token without Workers Observability read must not pass silently:
    // the whole point of this line is that nobody was watching.
    grade(
      false,
      `Account log events: query failed (${res.status})`,
      JSON.stringify(body?.errors ?? body).slice(0, 200)
    )
    return
  }
  const perDay = (sum(aggregates, (a) => a.value) / HOURS) * 24
  grade(
    perDay < LOG_EVENTS_PER_DAY * QUOTA_ALARM,
    `Account log events: ${Math.round(perDay).toLocaleString()}/day projected from ${HOURS}h (${pct(perDay, LOG_EVENTS_PER_DAY).toFixed(0)}% of the Workers Logs allowance, alarm at ${QUOTA_ALARM * 100}%)`,
    aggregates.map((a) => `${a.groups?.[0]?.value} ${a.value}`).join(', ') +
      ' — sample the loud Worker (observability.head_sampling_rate) and find who calls it'
  )
}

/** Worker CPU, invocation count and kills — the free-plan budget. */
async function checkWorker() {
  const filter = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}",scriptName:"${SCRIPT_NAME}"`
  const { accounts } =
    await gql(`query{viewer{accounts(filter:{accountTag:"${ACCOUNT_ID}"}){
    byStatus: workersInvocationsAdaptive(limit:1000,filter:{${filter}}){
      dimensions{status} sum{requests errors subrequests}}
    ok: workersInvocationsAdaptive(limit:100,filter:{${filter},status:"success"}){
      sum{requests subrequests} quantiles{cpuTimeP50 cpuTimeP99 cpuTimeP999 wallTimeP99}}}}}`)

  const byStatus = accounts[0].byStatus
  const invocations = sum(byStatus, (r) => r.sum.requests)
  if (!invocations) {
    grade(true, 'Worker: no invocations in window', 'nothing to grade')
    return
  }

  const counts = {}
  for (const row of byStatus) {
    counts[row.dimensions.status] =
      (counts[row.dimensions.status] ?? 0) + row.sum.requests
  }
  // clientDisconnected is the eyeball leaving mid-flight — not our failure.
  const killed =
    (counts.exceededResources ?? 0) +
    (counts.exceededMemory ?? 0) +
    (counts.exceededCpu ?? 0) +
    (counts.scriptThrewException ?? 0)

  const perDay = (invocations / HOURS) * 24
  const ok = accounts[0].ok[0]
  const cpu = (key) => (ok ? ok.quantiles[key] / 1000 : 0)
  const subPer = ok?.sum.requests ? ok.sum.subrequests / ok.sum.requests : 0

  grade(
    killed === 0,
    `Worker kills: ${killed} of ${invocations} invocations (${pct(killed, invocations).toFixed(3)}%)`,
    JSON.stringify(counts)
  )
  // CPU warns but never fails, and the reason is worth writing down: the free
  // plan's nominal budget is 10ms per invocation, yet p999 sat at 10-12ms for
  // hours with exactly zero kills — Cloudflare is evidently not enforcing it as
  // a hard per-invocation cap here. Failing on the nominal number would report an
  // outage the site is not having, while the kill count above is direct evidence
  // either way. So this is a margin gauge: watch it move, do not gate on it.
  const budget = LIMITS.cpuMsPerInvocation
  grade(
    cpu('cpuTimeP99') < budget * 0.8 ? true : 'warn',
    `Worker CPU: p50 ${cpu('cpuTimeP50').toFixed(2)}ms, p99 ${cpu('cpuTimeP99').toFixed(2)}ms, p999 ${cpu('cpuTimeP999').toFixed(2)}ms`,
    `nominal budget ${budget}ms — a gauge, not a gate (kills are the gate); warns over ${budget * 0.8}ms p99`
  )
  grade(
    // Warns at 60%, not 70%. At 70% this read ✓ on 67,644/day (2026-08-31) —
    // the run that prompted the audit which found 12% of the budget going to
    // one spoofed Firefox 121 user-agent and another 12% to Amzn-SearchBot. A
    // gauge that stays green until the last third leaves no room to find and
    // fix what is eating it; 60% is roughly two months of this site's growth.
    band(perDay, LIMITS.invocationsPerDay * 0.6, LIMITS.invocationsPerDay),
    `Invocations: ${Math.round(perDay).toLocaleString()}/day projected (${pct(perDay, LIMITS.invocationsPerDay).toFixed(0)}% of cap)`,
    'static assets are exempt, so this counts only /api/* + tail-id fallbacks'
  )
  grade(
    band(
      subPer,
      LIMITS.subrequestsPerInvocation * 0.4,
      LIMITS.subrequestsPerInvocation
    ),
    `Subrequests: ${subPer.toFixed(2)} per invocation`,
    `cap ${LIMITS.subrequestsPerInvocation} — the cap that broke the homepage when IMDb enrichment was on`
  )
}

/** What browsers actually got. The only 5xx number that means anything. */
async function checkEyeball(zone) {
  const filter = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}",requestSource:"eyeball"`
  const { zones } = await gql(`query{viewer{zones(filter:{zoneTag:"${zone}"}){
    httpRequestsAdaptiveGroups(limit:60,filter:{${filter}},orderBy:[count_DESC]){
      count dimensions{edgeResponseStatus}}}}}`)
  const rows = zones[0].httpRequestsAdaptiveGroups
  const total = sum(rows, (r) => r.count)
  const server = rows.filter((r) => r.dimensions.edgeResponseStatus >= 500)
  const failures = sum(server, (r) => r.count)

  grade(
    eyeball5xxGrade(failures, total),
    `Eyeball 5xx: ${failures} of ${total.toLocaleString()} real requests (${pct(failures, total).toFixed(3)}%)`,
    server.length
      ? server
          .map((r) => `${r.dimensions.edgeResponseStatus}×${r.count}`)
          .join(' ')
      : 'internal requestSources (edgeWorkerCacheAPI / earlyHintsCache) excluded — see header comment'
  )
  return total
}

/**
 * Search crawlers that actually drive organic traffic, plus the AI crawlers
 * that put the site in front of people asking an assistant (config/
 * ai-crawlers.json — since 2026-11-12 they are wanted, so a 403 to one is a
 * fire too). Anything else calling itself a bot (SERanking, scrapers) is
 * SUPPOSED to be challenged, so it is not graded.
 *
 * YandexBot and PetalBot were here until 2026-09-01 and were removed the day
 * they were added to config/blocked-crawlers.json. A check that fails on a
 * refusal the operator chose is a check that gets ignored, and an ignored check
 * is worse than no check: the whole value of this line is that a 403 to
 * Googlebot is a five-alarm fire. Grade only what the site still wants.
 */
const SEO_CRAWLERS = new RegExp(
  ['Googlebot', 'bingbot', 'DuckDuckBot', 'Applebot', ...AI_CRAWLER_UAS].join(
    '|'
  ),
  'i'
)

/**
 * What the search crawlers got — the one error class whose cost is invisible in
 * the app itself.
 *
 * A 404 here is fine and expected: crawlers replay dead URLs for months and 404
 * is the correct answer. A 403 is not — Search Console files it as "Blocked due
 * to access forbidden", which is a worse signal than the truth, and a 5xx makes
 * Google slow its crawl rate. Both are invisible to every other check in this
 * script, because the pages a human visits are fine.
 *
 * This exists because on 2026-08-03 a hand-written query found Googlebot-Image
 * and bingbot each taking ~14 403s/day from the dead-extension WAF rule, which
 * had been added the same day and matched before the verified-bot allowlist.
 *
 * Not EVERY 403 to a crawler is that. Two are the site working: a path the
 * WAF refuses by design (a scanner asking for /.env), and a scraper wearing
 * Googlebot's name. Both used to count, and the check was permanently red —
 * which is the failure this script's own header warns about: a check that
 * fails on a refusal the operator chose is a check that gets ignored. The
 * verdict lives in scripts/lib/crawler-403.mjs, where it is tested.
 */
async function checkCrawlers(zone) {
  const filter = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}",requestSource:"eyeball",edgeResponseStatus_geq:400`
  const { zones } = await gql(`query{viewer{zones(filter:{zoneTag:"${zone}"}){
    httpRequestsAdaptiveGroups(limit:2000,filter:{${filter}},orderBy:[count_DESC]){
      count dimensions{userAgent edgeResponseStatus clientRequestPath}}}}}`)

  const offenders = new Map()
  for (const row of zones[0].httpRequestsAdaptiveGroups) {
    const {
      userAgent,
      edgeResponseStatus: status,
      clientRequestPath: path,
    } = row.dimensions
    if (!SEO_CRAWLERS.test(userAgent ?? '')) continue
    // 404 is the correct answer to a request for something that isn't there.
    if (status !== 403 && status < 500) continue
    if (!isCrawlerFire({ userAgent, path, status })) {
      continue
    }
    const name = SEO_CRAWLERS.exec(userAgent)[0]
    const key = `${name} ${status}`
    offenders.set(key, (offenders.get(key) ?? 0) + row.count)
  }

  const total = sum(
    [...offenders.values()].map((n) => ({ n })),
    (r) => r.n
  )
  grade(
    total === 0,
    `Search crawlers: ${total} blocked/failed requests to Googlebot &c.`,
    offenders.size
      ? [...offenders].map(([key, count]) => `${key}×${count}`).join(' ')
      : '403s and 5xx only — 404 is the correct answer to a dead URL, and a 403 the WAF chose is not counted'
  )
}

/** Are the "new episode" alerts keeping up with what people saved? */
async function checkAlertSweep() {
  const lateBefore = now - LATE_AFTER_MS
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${field('database_id')}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sql: SWEEP_SQL,
        params: [lateBefore, lateBefore],
      }),
    }
  )
  const body = await res.json()
  if (!body.success) {
    throw new Error(`D1: ${body.errors.map((e) => e.message).join(' | ')}`)
  }
  const sweep = body.result[0].results[0]
  grade(
    sweepGrade(sweep),
    `Alert sweep: ${sweep.late} of ${sweep.titles} saved titles not checked for over a day`,
    `it checks ${CHECKS_PER_DAY} titles a day and rings ${SENDS_PER_TICK} of ${sweep.devices} devices an hour — lib/push/sweep.ts`
  )
}

async function checkClientErrors(zone) {
  const filter = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}",requestSource:"eyeball",edgeResponseStatus_geq:400,edgeResponseStatus_lt:500`
  const { zones } = await gql(`query{viewer{zones(filter:{zoneTag:"${zone}"}){
    httpRequestsAdaptiveGroups(limit:2000,filter:{${filter}},orderBy:[count_DESC]){
      count dimensions{clientRequestPath clientRequestHTTPHost edgeResponseStatus}}}}}`)

  const tally = new Map()
  const unknown = []
  for (const row of zones[0].httpRequestsAdaptiveGroups) {
    const key = bucketFor(row.dimensions)
    if (!key) {
      unknown.push(row)
      continue
    }
    tally.set(key, (tally.get(key) ?? 0) + row.count)
  }

  console.log('\n  eyeball 4xx, known-benign:')
  for (const [label, count] of [...tally].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${String(count).padStart(6)}  ${label}`)
  }
  const unknownTotal = sum(unknown, (r) => r.count)
  console.log(
    `\n  eyeball 4xx, unclassified: ${unknownTotal} — the only column worth reading closely`
  )
  for (const row of unknown.slice(0, 12)) {
    console.log(
      `    ${String(row.count).padStart(6)}  ${row.dimensions.edgeResponseStatus} ${row.dimensions.clientRequestHTTPHost === 'www.reely.space' ? '' : row.dimensions.clientRequestHTTPHost}${row.dimensions.clientRequestPath.slice(0, 80)}`
    )
  }
}

/**
 * Hour-by-hour kills and eyeball 5xx, printed only when something failed.
 *
 * "Is this a live regression, or does my window just span a fix?" is always the
 * next question, and a 24h aggregate cannot answer it — the run right after the
 * static-export deploy failed on 7,670 real 503s that had all stopped hours
 * earlier. One glance at the timeline settles it.
 */
async function showTimeline(zone) {
  const window = `datetime_geq:"${SINCE}",datetime_leq:"${UNTIL}"`
  const [{ accounts }, { zones }] = await Promise.all([
    gql(`query{viewer{accounts(filter:{accountTag:"${ACCOUNT_ID}"}){
      workersInvocationsAdaptive(limit:1000,filter:{${window},scriptName:"${SCRIPT_NAME}"},orderBy:[datetimeHour_ASC]){
        dimensions{datetimeHour status} sum{requests}}}}}`),
    gql(`query{viewer{zones(filter:{zoneTag:"${zone}"}){
      httpRequestsAdaptiveGroups(limit:1000,filter:{${window},requestSource:"eyeball",edgeResponseStatus_geq:500},orderBy:[datetimeHour_ASC]){
        count dimensions{datetimeHour}}}}}`),
  ])

  const hours = new Map()
  const at = (hour) => {
    if (!hours.has(hour))
      hours.set(hour, { invocations: 0, killed: 0, http5xx: 0 })
    return hours.get(hour)
  }
  const KILL_STATUSES = new Set([
    'exceededResources',
    'exceededMemory',
    'exceededCpu',
    'scriptThrewException',
  ])
  for (const row of accounts[0].workersInvocationsAdaptive) {
    const hour = at(row.dimensions.datetimeHour)
    hour.invocations += row.sum.requests
    if (KILL_STATUSES.has(row.dimensions.status))
      hour.killed += row.sum.requests
  }
  for (const row of zones[0].httpRequestsAdaptiveGroups) {
    at(row.dimensions.datetimeHour).http5xx += row.count
  }

  console.log('\n  hour (UTC)         invocations  killed   eyeball 5xx')
  for (const [hour, v] of [...hours].sort()) {
    const flag = v.killed || v.http5xx ? ' ←' : ''
    console.log(
      `    ${hour.slice(0, 16)}  ${String(v.invocations).padStart(9)}  ${String(v.killed).padStart(6)}  ${String(v.http5xx).padStart(11)}${flag}`
    )
  }
}

if (process.argv.includes('--quota')) {
  console.log(`Account Worker quota — last ${HOURS}h (${SINCE} → ${UNTIL})\n`)
  await checkQuota()
  process.exit(results.some((r) => r.status === false) ? 1 : 0)
}

const zone = await zoneId()
console.log(
  `${ZONE_NAME} / ${SCRIPT_NAME} — last ${HOURS}h (${SINCE} → ${UNTIL})\n`
)
await checkWorker()
await checkEyeball(zone)
await checkCrawlers(zone)
await checkAlertSweep()
await checkClientErrors(zone)

const failed = results.filter((r) => r.status === false)
const warned = results.filter((r) => r.status === 'warn')
if (failed.length) await showTimeline(zone)

const names = (rows) => rows.map((r) => r.label.split(':')[0]).join(', ')
if (failed.length) {
  console.log(`\n✗ ${failed.length} check(s) failed: ${names(failed)}`)
} else if (warned.length) {
  console.log(
    `\n! ${results.length - warned.length}/${results.length} clear, approaching a ceiling: ${names(warned)}`
  )
} else {
  console.log(`\n✓ all ${results.length} checks passed`)
}
process.exit(failed.length ? 1 : 0)
