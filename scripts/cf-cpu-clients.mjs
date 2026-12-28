// What a tail page costs in Worker CPU, by who asks for it. About 90 seconds.
//
//   pnpm cf:cpu:clients              series
//   pnpm cf:cpu:clients movie        films
//
// A browser, Bing and Google get different pages from the Worker (see
// lib/inline-payload.ts), and `cf:cpu` cannot say what the difference costs:
// real traffic brings each of them different titles at different hours. Here
// 180 titles outside the export are dealt at random to the three clients and
// each is asked for once, as real tail traffic is. The gap between two rows is
// the price of what the second one gets.
//
// It makes 180 real requests to production. Compare rows of ONE run only: two
// runs 20 minutes apart gave a browser 2.10 and 1.16 ms on the same code
// (2026-12-29), while Google stayed at 2.2 to 2.6 times the browser.

import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { BROWSER_UA, siteHeaders } from './lib/site-headers.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const { CLOUDFLARE_API_TOKEN, TMDB_HEADER_KEY, CI_WAF_BYPASS } = process.env
if (!CLOUDFLARE_API_TOKEN || !TMDB_HEADER_KEY || !CI_WAF_BYPASS) {
  console.error(
    'Needs CLOUDFLARE_API_TOKEN, TMDB_HEADER_KEY and CI_WAF_BYPASS in .env.local.'
  )
  process.exit(1)
}

const TYPE = process.argv[2] === 'movie' ? 'movie' : 'tv'
const SEGMENT = TYPE === 'tv' ? 'tv-shows' : 'movies'
const TITLES = 180
const TOGETHER = 6
/** Below this many tail pages a client's average says nothing. */
const ENOUGH = 25
/** Marks this run's requests in the logs. */
const TAG = `reely-cpu-${Date.now()}`

const CLIENTS = {
  browser: BROWSER_UA,
  Bing: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  Google:
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
}
const names = Object.keys(CLIENTS)

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const ACCOUNT_ID = fs
  .readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8')
  .match(/"account_id":\s*"([^"]+)"/)?.[1]

/** Titles past the export, from a random depth so that a second run is cold too. */
async function pickTitles() {
  const first = 60 + Math.floor(Math.random() * 140)
  const pages = await Promise.all(
    Array.from({ length: 10 }, async (_, i) => {
      const res = await fetch(
        `https://api.themoviedb.org/3/discover/${TYPE}?sort_by=vote_count.desc&page=${first + i}`,
        {
          headers: { Authorization: `Bearer ${TMDB_HEADER_KEY}` },
          signal: AbortSignal.timeout(15_000),
        }
      )
      if (!res.ok) throw new Error(`TMDB answered ${res.status}`)
      return (await res.json()).results
    })
  )
  return pages
    .flat()
    .map(({ id }) => ({ id, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, TITLES)
}

const tail = Object.fromEntries(names.map((name) => [name, 0]))
const failed = []

async function visit(id, name) {
  const res = await fetch(`https://www.reely.space/${SEGMENT}/${id}`, {
    headers: { ...siteHeaders(), 'User-Agent': `${CLIENTS[name]} ${TAG}` },
    signal: AbortSignal.timeout(20_000),
  })
  const html = await res.text()
  if (res.status !== 200) failed.push(`${id} ${name} ${res.status}`)
  // A prerendered page is a file: it never reaches the Worker or its logs.
  else if (html.includes('data-fallback-seo')) tail[name] += 1
}

async function readCpu() {
  const agent = '$workers.event.request.headers.user-agent'
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/workers/observability/telemetry/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(40_000),
      body: JSON.stringify({
        queryId: 'cf-cpu-clients',
        timeframe: { from: Date.now() - 600_000, to: Date.now() },
        limit: 10,
        dry: false,
        parameters: {
          datasets: ['cloudflare-workers'],
          filters: [
            { key: agent, operation: 'includes', type: 'string', value: TAG },
          ],
          groupBys: [{ type: 'string', value: agent }],
          calculations: [
            { operator: 'count', alias: 'n' },
            ...['avg', 'stddev', 'p90'].map((operator) => ({
              operator,
              key: '$workers.cpuTimeMs',
              keyType: 'number',
              alias: operator,
            })),
          ],
        },
      }),
    }
  )
  const body = await res.json().catch(() => null)
  if (!body?.success) {
    throw new Error(
      `observability query failed (${res.status}): ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`
    )
  }
  const rows = {}
  for (const { alias, aggregates } of body.result.calculations) {
    for (const { groups, value } of aggregates) {
      const name = names.find((key) => groups[0].value.startsWith(CLIENTS[key]))
      rows[name] ??= {}
      rows[name][alias] = Number(value)
    }
  }
  return rows
}

const titles = await pickTitles()
for (let i = 0; i < titles.length; i += TOGETHER) {
  await Promise.all(
    titles
      .slice(i, i + TOGETHER)
      .map(({ id }, j) => visit(id, names[(i + j) % names.length]))
  )
  await sleep(900)
}
console.log(`${titles.length} ${SEGMENT} asked for once. Waiting for the logs.`)
await sleep(45_000)

const rows = await readCpu()
for (const name of names) {
  const { n = 0, avg = 0, stddev = 0, p90 = 0 } = rows[name] ?? {}
  const error = n ? stddev / Math.sqrt(n) : 0
  console.log(
    `${name.padEnd(8)} avg ${avg.toFixed(2)} ± ${error.toFixed(2)} ms   p90 ${p90.toFixed(2)} ms   ${tail[name]} tail pages`
  )
}

const thin = names.filter((name) => tail[name] < ENOUGH || !rows[name])
if (failed.length) console.error(`Not 200: ${failed.join(', ')}`)
if (thin.length) {
  console.error(
    `Fewer than ${ENOUGH} tail pages, or no logs: ${thin.join(', ')}`
  )
}
if (failed.length || thin.length) process.exit(1)
