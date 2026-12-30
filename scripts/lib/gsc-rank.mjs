// The pure half of scripts/seo-gsc.mjs (same module as social-media-downloader and masareef): turns Search Console rows into the two lists that
// decide the next SEO move. Kept apart so the test can feed it rows without a network.

/** @typedef {{ key: string, clicks: number, impressions: number, position: number }} GscRow */

/**
 * Rows Google ranks on page 1-2 but nobody clicks: one push (a page, a better title) from traffic.
 * @param {GscRow[]} rows
 * @param {{ minImpressions?: number, from?: number, to?: number }} [opts]
 * @returns {GscRow[]}
 */
export function strikingDistance(
  rows,
  { minImpressions = 5, from = 4, to = 20 } = {}
) {
  return rows
    .filter(
      (r) =>
        r.impressions >= minImpressions &&
        r.position >= from &&
        r.position <= to
    )
    .sort((a, b) => b.impressions - a.impressions)
}

/**
 * Rows that are seen often and never clicked: the title or description is not answering the query.
 * @param {GscRow[]} rows
 * @param {{ minImpressions?: number }} [opts]
 * @returns {GscRow[]}
 */
export function seenNotClicked(rows, { minImpressions = 20 } = {}) {
  return rows
    .filter((r) => r.clicks === 0 && r.impressions >= minImpressions)
    .sort((a, b) => b.impressions - a.impressions)
}

/** Google's per-request maximum for a Search Analytics query. */
export const PAGE_SIZE = 25_000

/**
 * Every row, page by page. The API sorts by CLICKS, so one short page holds the
 * clicked rows and hides the most-seen unclicked ones, which are the rows this
 * report exists to find (2026-12-22: a 1,000-row page missed the site's most
 * shown query, 366 impressions, and reported "striking distance: 0").
 * @template T
 * @param {(startRow: number) => Promise<T[]>} fetchPage
 * @param {number} [pageSize]
 * @returns {Promise<T[]>}
 */
export async function allRows(fetchPage, pageSize = PAGE_SIZE) {
  const rows = []
  for (;;) {
    const page = await fetchPage(rows.length)
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

/** Fewer impressions than this from many countries is just a rare query. */
const BOT_MIN_IMPRESSIONS = 50
const BOT_MIN_COUNTRIES = 15
/** People search on phones too. A tracker's stray phone impression is under 1%. */
const BOT_MIN_DESKTOP_SHARE = 0.99

/**
 * Queries a rank tracker makes, not people: seen often, from many countries,
 * (almost) only on desktop, never clicked there. Rewriting a title for one is wasted work.
 * @param {{ keys: string[], clicks: number, impressions: number }[]} rows
 *   Search Analytics rows by [query, country, device].
 * @returns {Set<string>}
 */
export function rankTrackerQueries(rows) {
  /** @type {Map<string, { clicks: number, impressions: number, desktop: number, countries: Set<string> }>} */
  const byQuery = new Map()
  for (const {
    keys: [query, country, device],
    clicks,
    impressions,
  } of rows) {
    const seen = byQuery.get(query) ?? {
      clicks: 0,
      impressions: 0,
      desktop: 0,
      countries: new Set(),
    }
    seen.impressions += impressions
    seen.countries.add(country)
    if (device === 'DESKTOP') {
      seen.desktop += impressions
      seen.clicks += clicks
    }
    byQuery.set(query, seen)
  }
  return new Set(
    [...byQuery]
      .filter(
        ([, q]) =>
          q.clicks === 0 &&
          q.impressions >= BOT_MIN_IMPRESSIONS &&
          q.countries.size >= BOT_MIN_COUNTRIES &&
          q.desktop / q.impressions >= BOT_MIN_DESKTOP_SHARE
      )
      .map(([query]) => query)
  )
}

/**
 * Google's operator-stuffed queries (`-site:facebook.com …`) are scrapers, not people.
 * @param {string} q
 */
export const isScraper = (q) => /(^|\s)-?(site|intitle|inurl):/i.test(q)

/**
 * API rows ({keys:[x], clicks, impressions, ctr, position}) to flat rows, scrapers dropped.
 * @param {{ keys: string[], clicks: number, impressions: number, position: number }[]} [apiRows]
 * @returns {GscRow[]}
 */
export function flatten(apiRows = []) {
  return apiRows
    .map((r) => ({
      key: r.keys[0],
      clicks: r.clicks,
      impressions: r.impressions,
      position: Math.round(r.position * 10) / 10,
    }))
    .filter((r) => !isScraper(r.key))
}
