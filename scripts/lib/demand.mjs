// Titles people ask for that the sitemap never learned, for the ledger.
//
// It learns a title from today's lists and from the last 60 days' releases, so
// anything that was new before 2026-12-23 and never trended was in no sitemap:
// Wolf Man (2025), The Naked Director. On 2026-12-31 that was about 3,900 films
// and 26,500 series of popularity 3 and up, plus titles Google or Bing already
// showed people. In December the listed series of popularity 2-10 brought 10 to
// 14 Bing clicks per 1,000 titles.

import { mapLimit } from './indexnow.mjs'
import { isListable } from './new-releases.mjs'

const DAY = 86_400_000

/**
 * The popular titles are asked about over a week, a slice a day by id. About
 * 23,000 of them have a page worth listing: some 3,000 new pages a day for the
 * Worker's 100,000 daily invocations to absorb, and no progress to store.
 */
export const SLICES = 7

/** TMDB requests in flight: more than this meets its rate limit. */
const CONCURRENCY = 8

/**
 * The ids to ask TMDB about today: all of `seen` (search engines already show
 * them) and today's slice of `popular`, minus what the ledger lists or has buried.
 *
 * @param {{ seen: Iterable<number>, popular: number[], listed: number[], gone?: number[], now: number }} input
 */
export function demandIds({ seen, popular, listed, gone = [], now }) {
  const held = new Set([...listed, ...gone])
  const slice = Math.floor(now / DAY) % SLICES
  const due = popular.filter((id) => id % SLICES === slice)
  return [...new Set([...seen, ...due])].filter((id) => !held.has(id))
}

/** A franchise page writes its own intro, so it needs no synopsis, only films. */
export const isListableFranchise = (row) =>
  Boolean(row?.parts?.length && !row.parts.some(({ adult }) => adult))

/**
 * The ids whose page would have something on it. `get(id)` resolves to TMDB's
 * detail row, or null for a title it does not hold, and throws on anything else.
 * A failed id is counted and left for its next turn.
 *
 * @param {number[]} ids
 * @param {(id: number) => Promise<object | null>} get
 * @param {(row: any) => boolean} [keep]
 */
export async function listableIds(ids, get, keep = isListable) {
  let failed = 0
  const rows = await mapLimit(ids, CONCURRENCY, (id) =>
    get(id).catch(() => {
      failed++
      return null
    })
  )
  return { ids: ids.filter((_, i) => keep(rows[i])), failed }
}
