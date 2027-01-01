// `pnpm seo:pending`: what Google has not indexed, and today's Request Indexing picks.
// Began as social-media-downloader's script. Since 2026-12-31 this one also ranks by Bing's
// impressions, re-checks the oldest verdicts and skips a page Google answers 5xx for.
//
//   pnpm seo:pending                      inspect the next 200 sitemap URLs, list not-indexed + picks
//   pnpm seo:pending --inspect 500        spend more of the URL Inspection quota this run
//   pnpm seo:pending --requested <url>…   log URLs you requested in Search Console
//   pnpm seo:pending --urls               only today's pick URLs on stdout (the daily GSC task reads this)
//
// Request Indexing itself has no API: work the picks in Search Console > URL inspection, then
// log them with --requested so they are not offered again for 14 days. Commit the ledger.
//
// LIMITS. The URL Inspection API allows 2,000 calls a day per property; each URL is one call,
// and the ledger skips URLs inspected recently (30 days if indexed, 3 if not). URLs are ranked
// by rankUrls: the pages Bing showed people in the last 30 days, most shown first (with
// BING_API_KEY; without it they rank like the rest), then top-level pages, title pages, others.
import { readFileSync, writeFileSync } from 'node:fs'

import { BASE_URL as baseUrl } from './lib/indexnow.mjs'
import {
  googleAccessToken,
  pageTotals,
  readBingPages,
  sitemapFeeds,
} from './lib/search-engines.mjs'
import {
  emptyLedger,
  inspectAll,
  notIndexed,
  picks,
  rankUrls,
  readInspection,
  toInspect,
} from './lib/seo-pending.mjs'
import { BING_SITE, GSC_SITE } from './lib/submit-sitemaps.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const LEDGER = 'scripts/seo-pending-ledger.json'
const today = new Date().toISOString().slice(0, 10)
const args = process.argv.slice(2)
// --urls: stdout is the pick list and nothing else; status goes to stderr.
const urlsOnly = args.includes('--urls')
const say = urlsOnly ? console.error : console.log

const readLedger = () => {
  try {
    return { ...emptyLedger(), ...JSON.parse(readFileSync(LEDGER, 'utf8')) }
  } catch {
    return emptyLedger()
  }
}
// Sorted keys, so a day's run diffs as the URLs it touched and nothing else.
const sortKeys = (o) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
const writeLedger = (l) =>
  writeFileSync(
    LEDGER,
    `${JSON.stringify({ requested: sortKeys(l.requested), inspected: sortKeys(l.inspected) }, null, 2)}\n`
  )

const ledger = readLedger()

if (args[0] === '--requested') {
  const urls = args.slice(1)
  const bad = urls.filter((u) => !u.startsWith(`${baseUrl}/`) && u !== baseUrl)
  if (!urls.length || bad.length) {
    console.error(
      `seo:pending --requested: ${urls.length} URLs given, ${bad.length} not under ${baseUrl}: ${bad.join(' ')}`
    )
    process.exit(1)
  }
  for (const url of urls) ledger.requested[url] = today
  writeLedger(ledger)
  console.log(
    `seo:pending: logged ${urls.length} requested on ${today}; commit ${LEDGER}`
  )
  process.exit(0)
}

const inspectAt = args.indexOf('--inspect')
const limit = inspectAt >= 0 ? Number(args[inspectAt + 1]) : 200
if (!Number.isInteger(limit) || limit < 0 || limit > 2000) {
  console.error(
    `seo:pending: --inspect takes 0-2000, got ${args[inspectAt + 1]}`
  )
  process.exit(1)
}

async function sitemapUrls() {
  const root = `${baseUrl}/sitemap.xml`
  const rootXml = await (await fetch(root)).text()
  const feeds = sitemapFeeds(root, rootXml)
  const xmls =
    feeds.length === 1
      ? [rootXml]
      : await Promise.all(
          feeds.slice(1).map(async (f) => (await fetch(f)).text())
        )
  const urls = xmls.flatMap((xml) =>
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
  )
  return [...new Set(urls)].filter((u) => !u.endsWith('.xml'))
}

/** Bing's impressions per page. Only the order depends on it, so a refusal is not an error. */
async function shownInBing() {
  try {
    const rows = await readBingPages(process.env.BING_API_KEY, BING_SITE)
    return pageTotals(rows, 'Impressions')
  } catch (err) {
    console.error(`seo:pending: ranked without Bing's numbers (${err.message})`)
    return new Map()
  }
}

// Title pages are what people search for; collection, person and genre pages wait.
const [sitemap, shown] = await Promise.all([sitemapUrls(), shownInBing()])
const urls = rankUrls(sitemap, ['/movies/', '/tv-shows/'], shown)
if (!urls.length)
  throw new Error(`seo:pending: 0 URLs read from ${baseUrl}/sitemap.xml`)

if (!process.env.GSC_SERVICE_ACCOUNT_JSON)
  throw new Error('GSC_SERVICE_ACCOUNT_JSON is not set (.env.local or env)')
const token = await googleAccessToken(
  JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON)
)

/** null when the quota is spent, undefined when Google or the network failed twice. */
const inspectOne = async (url, tries = 2) => {
  const res = await fetch(
    'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ inspectionUrl: url, siteUrl: GSC_SITE }),
      signal: AbortSignal.timeout(60_000),
    }
  ).catch(() => null)
  if (res?.status === 429) return null
  const body = await res?.text().catch(() => null)
  if (!body || res.status >= 500)
    return tries > 1 ? inspectOne(url, tries - 1) : undefined
  if (!res.ok)
    throw new Error(
      `seo:pending: inspect ${url} -> ${res.status} ${body.slice(0, 200)}`
    )
  return readInspection(JSON.parse(body))
}

// Every answer cost a call from the day's quota, so a run that is killed keeps what it read.
const SAVE_EVERY = 25
let saved = 0
const inspectAndKeep = async (url) => {
  const answer = await inspectOne(url)
  if (!answer) return answer
  ledger.inspected[url] = { date: today, ...answer }
  if (++saved % SAVE_EVERY === 0) writeLedger(ledger)
  return answer
}

const due = toInspect(urls, ledger, today, limit)
const { results, quotaReached, error } = await inspectAll(due, inspectAndKeep)
const spent = results.length
writeLedger(ledger)
if (error) throw error
if (!quotaReached && spent < due.length / 2)
  throw new Error(
    `seo:pending: Google failed on ${due.length - spent} of ${due.length} inspections`
  )
if (quotaReached)
  say(
    `seo:pending: inspection quota reached after ${spent} calls; the rest waits for tomorrow`
  )

const known = urls.filter((u) => ledger.inspected[u])
const pending = notIndexed(urls, ledger)
const todays = picks(urls, ledger, today)
if (urlsOnly) {
  for (const { url } of todays) console.log(url)
  process.exit(0)
}
console.log(
  `seo:pending: ${urls.length} sitemap URLs, ${known.length} inspected (${spent} today), ${known.length - pending.length} indexed, ${pending.length} not`
)
const byState = Object.groupBy(pending, (p) => p.state)
for (const [state, rows] of Object.entries(byState))
  console.log(`  ${rows.length}  ${state}`)
console.log(
  `\nRequest Indexing today (${todays.length}), Search Console > URL inspection:`
)
for (const { url, state } of todays) console.log(`  ${url}  (${state})`)
if (todays.length)
  console.log(
    `\nthen: pnpm seo:pending --requested ${todays.map((t) => t.url).join(' ')}`
  )
