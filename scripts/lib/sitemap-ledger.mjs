// Every movie, series and franchise id the sitemap has ever advertised, so it never stops.
//
// The sitemap is built from TMDB lists that move: today's trending, and the
// similar/recommended rails of whatever is popular this week. Each deploy
// dropped hundreds of title URLs it had advertised six hours earlier (the
// total swung 14,890 → 15,557 between consecutive deploys). A crawler fetched
// them while they were listed, kept them, and Bing then reported them as
// "important pages missing in sitemaps" (/tv-shows/321231, /movies/1229031,
// /tv-shows/330613 on 2026-11-06). Same trap data/people.json fixes for people:
// never advertise a set taken from a list that moves. Union, never replace.
//
// Franchises joined on 2027-01-02: the build finds them through the same films,
// and Google had shown people 160 the sitemap no longer listed.

/** Sitemap path segment → ledger key. */
const SECTIONS = { movies: 'movie', 'tv-shows': 'tv', collection: 'collection' }

const DETAIL = /^https?:\/\/[^/]+\/(movies|tv-shows|collection)\/(\d+)$/

/** The ids of the detail URLs in `urls`, a set for each ledger key. */
export function detailIds(urls) {
  const ids = { movie: new Set(), tv: new Set(), collection: new Set() }
  for (const url of urls) {
    const match = DETAIL.exec(url)
    if (match) ids[SECTIONS[match[1]]].add(Number(match[2]))
  }
  return ids
}

// The one exception to "never drop": a title TMDB itself has deleted. Its page
// answers 404, so advertising it only feeds GSC's "Not found (404)" bucket
// (/movies/1821659, 2026-11-16). Such ids move to `gone`, and a sitemap built
// before the check cannot bring them back. Only TMDB holding the title again can.

/**
 * @typedef {{ movie: number[], tv: number[], collection: number[] }} Ids
 * @typedef {Ids & { gone: Ids }} Ledger
 */

export const LEDGER_KEYS = /** @type {const} */ (['movie', 'tv', 'collection'])

/** TMDB popularity from which a title is worth listing (see demand.mjs). */
export const MIN_POPULARITY = 3

const goneSet = (ledger, key) => new Set(ledger?.gone?.[key] ?? [])

/**
 * The ledger with every detail id in `urls` added, minus gone ids. Sorted, so diffs stay small.
 * @returns {Ledger}
 */
export function mergeLedger(ledger, urls) {
  const found = detailIds(urls)
  const merged = { movie: [], tv: [], collection: [] }
  const gone = { movie: [], tv: [], collection: [] }
  for (const key of LEDGER_KEYS) {
    const dead = goneSet(ledger, key)
    const all = new Set([...(ledger?.[key] ?? []), ...found[key]])
    merged[key] = [...all].filter((id) => !dead.has(id)).sort((a, b) => a - b)
    gone[key] = [...dead].sort((a, b) => a - b)
  }
  return { ...merged, gone }
}

/**
 * One of TMDB's daily id exports, a JSON object per line: every id in it, and
 * its popular ones. Only the film export marks adult titles and loose videos.
 * @returns {{ ids: Set<number>, popular: number[] }}
 */
export function readExport(text) {
  const rows = text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  return {
    ids: new Set(rows.map((row) => row.id)),
    popular: rows
      .filter((r) => r.popularity >= MIN_POPULARITY && !r.adult && !r.video)
      .map((row) => row.id),
  }
}

// More of the ledger absent than this means a broken export, not deleted
// titles: 47 days of deletions were 0.05% of it. The floor is for franchises:
// 1% of 352 is 3, and `statusOf` still decides each one.
const MAX_MISSING_SHARE = 0.01
const MIN_MISSING = 10

const sorted = (ids) => [...ids].sort((a, b) => a - b)

/**
 * The ledger after holding every id of `key` against `known`, the ids in
 * TMDB's daily export. The export is hours old and leaves some live titles out,
 * so where the two disagree it only names suspects. `statusOf(id)` decides:
 * a 404 drops a listed id, a 200 returns a gone one, and anything else (a
 * timeout, a 401, a 5xx) changes nothing, so an outage cannot empty the sitemap.
 * @returns {Promise<{ ledger: Ledger, deleted: number[], returned: number[] }>}
 */
export async function dropDeleted(ledger, key, known, statusOf) {
  const missing = ledger[key].filter((id) => !known.has(id))
  const allowed = Math.max(
    MIN_MISSING,
    Math.floor(ledger[key].length * MAX_MISSING_SHARE)
  )
  if (missing.length > allowed)
    throw new Error(
      `${missing.length} of ${ledger[key].length} ${key} ids are not in the export, past the ${allowed} allowed, so the export is suspect`
    )
  const suspects = [...goneSet(ledger, key)].filter((id) => known.has(id))
  const answering = async (ids, status) => {
    const hits = []
    for (let i = 0; i < ids.length; i += 8) {
      const batch = ids.slice(i, i + 8)
      const found = await Promise.all(batch.map(statusOf))
      hits.push(...batch.filter((_, j) => found[j] === status))
    }
    return hits
  }
  const deleted = await answering(missing, 404)
  const returned = await answering(suspects, 200)

  const gone = new Set([...goneSet(ledger, key), ...deleted])
  for (const id of returned) gone.delete(id)
  const listed = [...ledger[key], ...returned].filter((id) => !gone.has(id))
  return {
    ledger: {
      ...ledger,
      [key]: sorted(listed),
      gone: { ...ledger.gone, [key]: sorted(gone) },
    },
    deleted,
    returned,
  }
}
