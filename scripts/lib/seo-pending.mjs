// Logic half of `pnpm seo:pending`: which sitemap URLs to inspect today, which inspected ones
// are worth a Request Indexing, and the ledger that stops either repeating. social-media-downloader
// has the version from before 2026-12-31; the calls to Google and Bing are in scripts/seo-pending.mjs.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

/** A URL logged as requested is not offered again for this many days. */
export const REQUEST_COOLDOWN_DAYS = 14
/** An indexed URL is not inspected again for this many days. */
export const INDEXED_RECHECK_DAYS = 30
/** A not-indexed URL is re-inspected after this many days (Google may have got to it). */
export const PENDING_RECHECK_DAYS = 3
/** Request Indexing picks per day: Search Console's own daily allowance is about 10. */
export const DAILY_PICKS = 10

/**
 * Coverage states a Request Indexing can move. Everything else is a decision Google made from
 * the page itself (a redirect, a canonical elsewhere, noindex, a 404), and requesting it again
 * changes nothing. A 5xx is the exception: the page was crawlable and an outage (TMDB down, a
 * deploy) dropped it, so once it serves 200 again a request is its fastest way back.
 */
const SERVER_ERROR = /server error/i
const REQUESTABLE = [
  /discovered.*not indexed/i,
  /crawled.*not indexed/i,
  /unknown to google/i,
  SERVER_ERROR,
]

/**
 * A verdict Google made from the page (canonical elsewhere, noindex, duplicate) describes the
 * page as it was at the crawl. Past this age the page has likely changed under it, so a request
 * is how Google sees the current one. Reely, 2026-12-07: Dune: Part Three and War for the Planet
 * of the Apes sat at "noindex", and Rocky at "canonical /", from August crawls of the pre-export
 * shell; the pages have served index and a self-canonical since.
 */
export const STALE_CRAWL_DAYS = 30

const DAY_MS = 86_400_000

/** Whole days from `from` to `to`, both YYYY-MM-DD. */
export function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
}

/**
 * @typedef {{ date: string, indexed: boolean, state: string, crawled?: string }} Inspection
 * @typedef {{ requested: Record<string, string>, inspected: Record<string, Inspection> }} Ledger
 * @returns {Ledger}
 */
export function emptyLedger() {
  return { requested: {}, inspected: {} }
}

/** Only a missing file is an empty ledger: one that cannot be read must not be replaced. */
export function readLedger(file) {
  try {
    return { ...emptyLedger(), ...JSON.parse(readFileSync(file, 'utf8')) }
  } catch (err) {
    if (err.code === 'ENOENT') return emptyLedger()
    throw new Error(`${file} cannot be read: ${err.message}`, { cause: err })
  }
}

// Sorted keys, so a day's run diffs as the URLs it touched and nothing else.
const sortKeys = (o) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))

/** Written beside the ledger, then moved over it: a run killed in a save leaves the old one whole. */
export function writeLedger(file, { requested, inspected }) {
  const sorted = {
    requested: sortKeys(requested),
    inspected: sortKeys(inspected),
  }
  writeFileSync(`${file}.tmp`, `${JSON.stringify(sorted, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}

/** Whether an inspection result is still fresh enough to skip spending quota on. */
function inspectedRecently(entry, today) {
  if (!entry) return false
  const age = daysBetween(entry.date, today)
  return age < (entry.indexed ? INDEXED_RECHECK_DAYS : PENDING_RECHECK_DAYS)
}

function requestedRecently(ledger, url, today) {
  const date = ledger.requested[url]
  return !!date && daysBetween(date, today) < REQUEST_COOLDOWN_DAYS
}

/**
 * The next `limit` URLs to inspect: the ones requested within the cooldown first, then sitemap
 * order (the priority order). Requested URLs used to be skipped here, which kept pages Google had
 * indexed since on the not-indexed list for two weeks; in sitemap order alone a low-ranked one
 * waits behind hundreds of re-checks and is never reached.
 * Half of what is left goes to re-checks, oldest first. In rank order alone the top pages come due
 * again before the bottom ones are reached: 24 franchise pages Reely rewrote on 2026-12-22 still
 * showed their verdict of 2026-11-23 on the 31st. Pages never inspected come next, by rank.
 * ponytail: no share cap. At DAILY_PICKS requests a day the cooldown holds 140 URLs, about 47
 * inspections a day; raise --inspect if requests ever run that high.
 */
export function toInspect(urls, ledger, today, limit) {
  const due = urls.filter(
    (url) => !inspectedRecently(ledger.inspected[url], today)
  )
  const requested = due.filter((url) => requestedRecently(ledger, url, today))
  const rest = due.filter((url) => !requestedRecently(ledger, url, today))
  const checkedOn = (url) => ledger.inspected[url]?.date
  const overdue = rest
    .filter(checkedOn)
    .sort((a, b) => checkedOn(a).localeCompare(checkedOn(b)))
    .slice(0, Math.ceil(Math.max(0, limit - requested.length) / 2))
  const unseen = rest.filter((url) => !checkedOn(url))
  return [...new Set([...requested, ...overdue, ...unseen, ...rest])].slice(
    0,
    limit
  )
}

/** One URL Inspection API answer, reduced to what the ledger keeps. */
export function readInspection(json) {
  const status = json?.inspectionResult?.indexStatusResult ?? {}
  return {
    indexed: status.verdict === 'PASS',
    state: status.coverageState ?? 'unknown',
    crawled: status.lastCrawlTime?.slice(0, 10),
  }
}

const movableState = (state) =>
  REQUESTABLE.some((pattern) => pattern.test(state))

const isStaleCrawl = (crawled, today) =>
  !!crawled && !!today && daysBetween(crawled, today) > STALE_CRAWL_DAYS

/** `crawled` and `today` are YYYY-MM-DD; without both, only the state decides. */
export function isRequestable(state, crawled, today) {
  return movableState(state) || isStaleCrawl(crawled, today)
}

export const INSPECT_CONCURRENCY = 28

/**
 * `inspectOne(url)` over every URL, a few at a time. One call takes about seven
 * seconds, so 60 in a row ran past every command timeout; the API allows 600 a
 * minute, and 28 at once make about 240. A null answer means the quota is spent and an error means the setup is
 * wrong: both stop new calls, and the answers already paid for are returned.
 * An undefined one is a URL Google could not answer for today: it is skipped.
 *
 * @param {string[]} urls
 * @param {(url: string) => Promise<object | null | undefined>} inspectOne
 * @returns {Promise<{ results: [string, object][], quotaReached: boolean, error: unknown }>}
 */
export async function inspectAll(
  urls,
  inspectOne,
  concurrency = INSPECT_CONCURRENCY
) {
  /** @type {[string, object][]} */
  const results = []
  let next = 0
  let quotaReached = false
  let error = null
  const worker = async () => {
    while (next < urls.length && !quotaReached && !error) {
      const url = urls[next++]
      try {
        const answer = await inspectOne(url)
        if (answer) results.push([url, answer])
        else if (answer === null) quotaReached = true
      } catch (err) {
        error ??= err
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return { results, quotaReached, error }
}

/** Every known not-indexed URL, with its state, in sitemap order. */
export function notIndexed(urls, ledger) {
  return urls
    .filter((url) => ledger.inspected[url] && !ledger.inspected[url].indexed)
    .map((url) => ({
      url,
      state: ledger.inspected[url].state,
      crawled: ledger.inspected[url].crawled,
    }))
}

/**
 * Today's picks: requestable, not requested in the cooldown, at most DAILY_PICKS. Server
 * errors go first, then stale page-level verdicts, which are the pages people already link
 * (stable sort, so sitemap order holds within each group).
 */
const pickRank = ({ state }) => {
  if (SERVER_ERROR.test(state)) return 0
  return movableState(state) ? 2 : 1
}

export function picks(urls, ledger, today) {
  return notIndexed(urls, ledger)
    .filter(({ state, crawled }) => isRequestable(state, crawled, today))
    .filter(({ url }) => !requestedRecently(ledger, url, today))
    .sort((a, b) => pickRank(a) - pickRank(b))
    .slice(0, DAILY_PICKS)
}

/**
 * Sitemap URLs in the order worth spending a request on: shallow pages (home, sections), a few
 * dozen at most and the way in to all the others; then the pages people are shown in another
 * search engine (`shown`, URL to impressions), most shown first, since that is demand Google is
 * missing; then paths under a `preferred` prefix (Reely's title pages), then the rest. Impressions
 * order the shallow pages among themselves too; ties keep sitemap order. Alphabetical sitemap order alone put 156 collection pages ahead of every
 * title, and `shown` ahead of sections put the new /collections 146th in line for a request, at 2 a day.
 */
export function rankUrls(urls, preferred = [], shown = new Map()) {
  const score = (url) => {
    const path = new URL(url).pathname.replace(/\/+$/, '')
    const depth = path.split('/').filter(Boolean).length
    if (depth <= 1) return 0
    return preferred.some((p) => path.startsWith(p)) ? 1 : 2
  }
  return urls
    .map((url, i) => ({ url, i, s: score(url), n: shown.get(url) ?? 0 }))
    .sort(
      (a, b) =>
        Math.min(a.s, 1) - Math.min(b.s, 1) ||
        b.n - a.n ||
        a.s - b.s ||
        a.i - b.i
    )
    .map((r) => r.url)
}
