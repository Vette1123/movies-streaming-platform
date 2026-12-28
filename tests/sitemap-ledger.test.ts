import SITEMAP_LEDGER from '@/data/sitemap-ledger.json'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  DETAIL_PAGES_CHANGED_AT,
  SERIES_PAGES_CHANGED_AT,
  ledgerShards,
  ledgerSitemapEntries,
} from '@/lib/sitemap-ledger'
import {
  LEDGER_SHARDS,
  staticRoutes,
  YEAR_PAGES_CHANGED_AT,
} from '@/lib/sitemap-sections'

import {
  detailIds,
  markGone,
  mergeLedger,
  newestProbe,
  nextProbe,
} from '../scripts/lib/sitemap-ledger.mjs'

const BASE = 'https://www.reely.space'

// Bing, 2026-11-06: /tv-shows/321231 and /movies/1229031 were advertised by an
// earlier sitemap, then dropped when the TMDB lists moved.
describe('sitemap ledger', () => {
  it('keeps advertising a title the current lists no longer reach', () => {
    const ledger = mergeLedger({}, [
      `${BASE}/tv-shows/321231`,
      `${BASE}/movies/1229031`,
    ])
    const urls = ledgerSitemapEntries(ledger, new Set(), BASE).map((e) => e.url)
    expect(urls).toEqual([`${BASE}/movies/1229031`, `${BASE}/tv-shows/321231`])
  })

  it('never lists a URL twice', () => {
    const ledger = { movie: [550] }
    expect(
      ledgerSitemapEntries(ledger, new Set([`${BASE}/movies/550`]), BASE)
    ).toEqual([])
  })

  it('unions, never replaces, and ignores non-title URLs', () => {
    const merged = mergeLedger({ movie: [9], tv: [1] }, [
      `${BASE}/movies/550`,
      `${BASE}/movies/genre/action`,
      `${BASE}/person/287`,
      `${BASE}/collection/10`,
      `${BASE}/tv-shows/year/2026`,
    ])
    expect(merged).toMatchObject({ movie: [9, 550], tv: [1] })
  })

  it('drops a title taken down since it was listed', () => {
    const urls = ledgerSitemapEntries({ movie: [969681] }, new Set(), BASE)
    expect(urls).toEqual([])
  })

  // 2026-12-25: 72 past-year pages and five policy pages said they had not
  // changed since January 2024, so Google left six year pages on copies from
  // before their intro named a single title.
  it('never says a page is unchanged since the site launched', () => {
    const routes = staticRoutes()
    const old = routes.filter(
      ({ lastModified }) =>
        lastModified && String(lastModified) < YEAR_PAGES_CHANGED_AT
    )
    expect(old.map(({ url }) => url)).toEqual([])
    expect(YEAR_PAGES_CHANGED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Date.parse(YEAR_PAGES_CHANGED_AT)).toBeLessThanOrEqual(Date.now())
    const year = (path: string) =>
      routes.find(({ url }) => url.endsWith(path))?.lastModified
    expect(year('/movies/year/2003')).toBe(YEAR_PAGES_CHANGED_AT)
    expect(year('/tv-shows/year/2008')).toBe(YEAR_PAGES_CHANGED_AT)
  })

  // 2026-12-22: ~92,800 title URLs carried no lastmod, so Google kept ranking
  // copies from before the cast and the other names were added. The date is
  // typed by hand: a build timestamp here says every page changed every deploy,
  // and Google stops believing the field.
  it('dates a title by the last real change, never by the build', () => {
    const [entry] = ledgerSitemapEntries({ movie: [550] }, new Set(), BASE)
    expect(entry.lastModified).toBe(DETAIL_PAGES_CHANGED_AT)
    expect(DETAIL_PAGES_CHANGED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Date.parse(DETAIL_PAGES_CHANGED_AT)).toBeLessThanOrEqual(Date.now())
    const source = readFileSync('lib/sitemap-ledger.ts', 'utf8')
    expect(source).toContain(
      `DETAIL_PAGES_CHANGED_AT = '${DETAIL_PAGES_CHANGED_AT}'`
    )
  })

  // 2026-12-28: only series pages gained their episode list. One shared date
  // would have told Google that ~60,000 film pages changed too.
  it('re-dates series without re-dating films', () => {
    const entries = ledgerSitemapEntries(
      { movie: [550], tv: [1396] },
      new Set(),
      BASE
    )
    expect(entries.map((entry) => entry.lastModified)).toEqual([
      DETAIL_PAGES_CHANGED_AT,
      SERIES_PAGES_CHANGED_AT,
    ])
    expect(SERIES_PAGES_CHANGED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Date.parse(SERIES_PAGES_CHANGED_AT)).toBeLessThanOrEqual(Date.now())
  })

  it('reads ids as numbers', () => {
    expect([...detailIds([`${BASE}/tv-shows/330613`]).tv]).toEqual([330613])
  })
})

// GSC, 2026-11-16: /movies/1821659 was in the sitemap and answered 404 — TMDB
// had deleted it, and a ledger that only ever adds kept advertising it.
describe('titles TMDB has deleted', () => {
  it('stops listing a gone title', () => {
    const urls = ledgerSitemapEntries(
      { movie: [550, 1821659], gone: { movie: [1821659] } },
      new Set(),
      BASE
    ).map((e) => e.url)
    expect(urls).toEqual([`${BASE}/movies/550`])
  })

  it('never re-adds a gone title the live sitemap still lists', () => {
    const merged = mergeLedger(
      { movie: [550, 1821659], gone: { movie: [1821659] } },
      [`${BASE}/movies/1821659`, `${BASE}/movies/603`]
    )
    expect(merged.movie).toEqual([550, 603])
    expect(merged.gone).toEqual({ movie: [1821659], tv: [] })
  })

  it('markGone moves ids out of the list and into gone', () => {
    const next = markGone({ movie: [1, 2, 3], tv: [7] }, 'movie', [2])
    expect(next.movie).toEqual([1, 3])
    expect(next.gone).toEqual({ movie: [2], tv: [] })
    expect(next.tv).toEqual([7])
  })

  it('probes the next slice after the cursor and wraps', () => {
    expect(nextProbe([1, 2, 3, 4, 5], 0, 2)).toEqual([1, 2])
    expect(nextProbe([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4])
    expect(nextProbe([1, 2, 3, 4, 5], 4, 3)).toEqual([5, 1, 2])
    expect(nextProbe([1, 2, 3], 0, 10)).toEqual([1, 2, 3])
    expect(nextProbe([], 0, 10)).toEqual([])
  })

  // /movies/1823449, 2026-11-30: deleted at #45,451 while the cursor was at
  // #19,500, so it would have stayed advertised for 17 more days.
  it('probes the newest ids whatever the cursor says, never one twice', () => {
    expect(newestProbe([1, 2, 3, 4, 5], [1, 2], 2)).toEqual([4, 5])
    expect(newestProbe([1, 2, 3, 4, 5], [5, 1], 2)).toEqual([4])
    expect(newestProbe([1, 2], [], 10)).toEqual([1, 2])
    expect(newestProbe([1, 2], [], 0)).toEqual([])
  })
})

// The movie ledger passed 80% of one 50,000-URL sitemap file on 2026-11-22 and
// the daily job that grows it failed two days running. Shards cap every file.
describe('ledger shards', () => {
  it('cuts sorted ids into consecutive shards no larger than the size', () => {
    expect(ledgerShards([5, 1, 4, 2, 3], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(ledgerShards([], 2)).toEqual([])
  })

  it('serves every ledger title from a shard under the 50,000-URL limit', () => {
    const shards = ledgerShards(SITEMAP_LEDGER.movie)
    expect(shards.flat()).toHaveLength(SITEMAP_LEDGER.movie.length)
    for (const shard of shards) expect(shard.length).toBeLessThanOrEqual(20_000)
    expect(Object.keys(LEDGER_SHARDS)).toContain('movies-ledger-1')
    expect(Object.keys(LEDGER_SHARDS)).toContain('tv-ledger-1')
  })
})
