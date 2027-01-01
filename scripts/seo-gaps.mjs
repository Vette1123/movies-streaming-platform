#!/usr/bin/env node
// seo:gaps: what do people search that the page they are shown never says?
// Reads Google's and Bing's queries per page, reads each live page the way a crawler that runs
// no scripts does, and lists the missing words: by word (what a template lacks), then by page.
//
//   pnpm seo:gaps                   the 90 most-seen pages of each engine
//   pnpm seo:gaps person/           only pages whose URL contains this
//   pnpm seo:gaps --pages 200       read more pages
//
// LIMITS. Matched by word and not by meaning, so read the query before writing anything, and
// answer it only when it is true and belongs on that page. Google hides rare queries, and its
// numbers are the last 90 days where Bing's are its last six months. Each page read may cost one
// Worker invocation, and one call to Bing: five runs in ten minutes got the key throttled
// ("ThrottleHost") for a while. Needs GSC_SERVICE_ACCOUNT_JSON and BING_API_KEY.
import process from 'node:process'

import { isScraper, rankTrackerQueries } from './lib/gsc-rank.mjs'
import { BASE_URL, mapLimit } from './lib/indexnow.mjs'
import { pageWords, queryGaps, wordGaps } from './lib/query-gaps.mjs'
import {
  googleAccessToken,
  readBingPageQueries,
  readBingPages,
  readGscRows,
} from './lib/search-engines.mjs'
import { siteHeaders } from './lib/site-headers.mjs'
import { BING_SITE, GSC_SITE } from './lib/submit-sitemaps.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const PARALLEL = 12
const SHOWN = 30
const DAYS = 90

const args = process.argv.slice(2).filter((a) => a !== '--')
const at = args.indexOf('--pages')
const maxPages = at >= 0 ? Number(args[at + 1]) : 90
const rest = at >= 0 ? args.toSpliced(at, 2) : args
const contains = rest[0] ?? ''
if (
  rest.length > 1 ||
  contains.startsWith('--') ||
  !Number.isInteger(maxPages) ||
  maxPages < 1
)
  throw new Error(
    `seo:gaps takes [urlContains] [--pages <n>], got "${args.join(' ')}"`
  )
for (const name of ['GSC_SERVICE_ACCOUNT_JSON', 'BING_API_KEY'])
  if (!process.env[name])
    throw new Error(`seo:gaps: ${name} is not set (.env.local or env)`)

/** Both engines still list apex URLs from before the www move: one page, one key. */
const canonical = (url) =>
  url.replace(/^https?:\/\/(www\.)?reely\.space/, BASE_URL)

const mostSeen = (rows) => {
  const seen = new Map()
  for (const { page, impressions } of rows)
    if (page.includes(contains))
      seen.set(page, (seen.get(page) ?? 0) + impressions)
  return [...seen]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxPages)
    .map(([page]) => page)
}

async function googleRows() {
  const token = await googleAccessToken(
    JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON)
  )
  const day = (ago) =>
    new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10)
  const range = { startDate: day(DAYS), endDate: day(1) }
  const [rows, origins] = await Promise.all([
    readGscRows(token, GSC_SITE, { ...range, dimensions: ['page', 'query'] }),
    readGscRows(token, GSC_SITE, {
      ...range,
      dimensions: ['query', 'country', 'device'],
    }),
  ])
  const trackers = rankTrackerQueries(origins)
  const all = rows
    .filter(({ keys: [, query] }) => !isScraper(query) && !trackers.has(query))
    .map(({ keys: [page, query], impressions, position }) => ({
      page: canonical(page),
      query,
      impressions,
      position,
    }))
  const busiest = new Set(mostSeen(all))
  return all.filter((r) => busiest.has(r.page))
}

async function bingRows() {
  const key = process.env.BING_API_KEY
  const pages = await readBingPages(key, BING_SITE)
  // Asked by the URL Bing files the page under, which may be the apex one.
  const filed = new Map(pages.map((r) => [canonical(r.Query), r.Query]))
  const busiest = mostSeen(
    pages.map((r) => ({ page: canonical(r.Query), impressions: r.Impressions }))
  )
  const perPage = await mapLimit(busiest, PARALLEL, async (page) => {
    const rows = await readBingPageQueries(key, BING_SITE, filed.get(page))
    return rows.map((r) => ({
      page,
      query: r.Query,
      impressions: r.Impressions,
      position: r.AvgImpressionPosition,
    }))
  })
  return perPage.flat()
}

const rows = (await Promise.all([googleRows(), bingRows()])).flat()
if (!rows.length)
  throw new Error(`seo:gaps: no searches for pages containing "${contains}"`)

const pages = [...new Set(rows.map((r) => r.page))]
const text = new Map()
const failed = []
await mapLimit(pages, PARALLEL, async (page) => {
  const res = await fetch(page, {
    headers: siteHeaders(),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null)
  const html = res?.ok ? await res.text().catch(() => null) : null
  if (html) text.set(page, pageWords(html))
  else failed.push(`${res?.status ?? 'no answer'} ${page}`)
})
if (text.size < pages.length / 2)
  throw new Error(
    `seo:gaps: read ${text.size} of ${pages.length} pages; first failure: ${failed[0]}`
  )

const gaps = queryGaps(rows, text)
console.log(
  `seo:gaps: ${rows.length} page+query rows, ${text.size} of ${pages.length} pages read, ${gaps.length} with words they never say`
)
for (const line of failed) console.log(`not read: ${line}`)
console.log('\nBY WORD: pages, impressions, word, one search')
for (const w of wordGaps(gaps).slice(0, SHOWN))
  console.log(
    `${String(w.pages).padStart(5)} ${String(w.impressions).padStart(6)}  ${w.word.padEnd(18)} ${w.example.slice(0, 80)}`
  )
console.log('\nBY PAGE')
for (const g of gaps.slice(0, SHOWN)) {
  console.log(`\n${g.impressions} seen  ${g.page.replace(BASE_URL, '')}`)
  for (const q of g.queries.slice(0, 4))
    console.log(
      `   ${q.impressions} at ${q.position.toFixed(0)}  ${q.query.slice(0, 90)}  -> ${q.missing.join(', ')}`
    )
}
