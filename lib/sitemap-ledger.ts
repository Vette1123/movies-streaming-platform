import type { MetadataRoute } from 'next'

import { isTitleBlocked } from '@/lib/blocked-titles'

export interface SitemapLedger {
  movie?: number[]
  tv?: number[]
  collection?: number[]
  /** Ids TMDB has deleted (scripts/lib/sitemap-ledger.mjs): never listed. */
  gone?: { movie?: number[]; tv?: number[]; collection?: number[] }
}

const PATHS = {
  movie: '/movies',
  tv: '/tv-shows',
  collection: '/collection',
} as const

type LedgerType = keyof typeof PATHS

/**
 * The day every film and person page last changed in a way a reader or a
 * crawler can see (series and franchises have their own, below). A date typed by hand, NEVER the build time:
 * bump it when their visible text, links or structured data change, and leave
 * it alone otherwise.
 *
 * 2026-12-22: these pages carried no lastmod, so Google had no sign that the
 * cast (12-19) and the other names (12-22) had been added. 40 of 40 pages it
 * had started showing were still ranked on copies from 2-5 December.
 * 2026-12-23: the country is spelled out and links to its hub.
 * Same day (UTC): a running series names its next and latest episode with the date.
 * 2026-12-26: country, release date, network and episode count, in words.
 * 2026-12-27: the pictures moved to a host Google may fetch.
 */
export const DETAIL_PAGES_CHANGED_AT = '2026-12-27'

/**
 * The same, for series alone: a change films did not get must not re-date them.
 * 2026-12-28: the page carries its episode list, which Google could not fetch.
 * Same day (UTC): and names the episodes in text, for Bing, which runs no scripts.
 */
export const SERIES_PAGES_CHANGED_AT = '2026-12-28'

/**
 * Franchise pages alone. 2027-01-02: each links to the /collections index, and
 * the words above the films no longer promise a cast the page does not show.
 */
export const COLLECTION_PAGES_CHANGED_AT = '2027-01-02'

const CHANGED_AT = {
  movie: DETAIL_PAGES_CHANGED_AT,
  tv: SERIES_PAGES_CHANGED_AT,
  collection: COLLECTION_PAGES_CHANGED_AT,
}

/** The date a page of this type last really changed. */
export const titleChangedAt = (type: LedgerType) => CHANGED_AT[type]

/** The ids of `type` still worth a link: not deleted by TMDB, not taken down. */
export function ledgerIds(ledger: SitemapLedger, type: LedgerType): number[] {
  const gone = new Set(ledger.gone?.[type] ?? [])
  return (ledger[type] ?? []).filter(
    (id) =>
      !gone.has(id) && (type === 'collection' || !isTitleBlocked(type, id))
  )
}

/**
 * The titles a past sitemap advertised that this build's lists no longer
 * reach. They stay listed (scripts/lib/sitemap-ledger.mjs says why), at the
 * tail ring's priority, minus anything taken down since or deleted by TMDB.
 */
export function ledgerSitemapEntries(
  ledger: SitemapLedger,
  listed: ReadonlySet<string>,
  baseUrl: string
): MetadataRoute.Sitemap {
  return (['movie', 'tv', 'collection'] as const).flatMap((type) =>
    ledgerIds(ledger, type)
      .map((id) => `${baseUrl}${PATHS[type]}/${id}`)
      .filter((url) => !listed.has(url))
      .map((url) => ({
        url,
        lastModified: titleChangedAt(type),
        changeFrequency: 'monthly' as const,
        priority: 0.5,
      }))
  )
}

/**
 * One sitemap file may hold 50,000 URLs and Google rejects the whole file over
 * that. A shard of 20,000 also keeps each file a few MB, quick to fetch.
 */
export const LEDGER_SHARD_SIZE = 20_000

/**
 * `ids` sorted ascending and cut into consecutive shards of `size`. Cut by
 * position in the sorted list, so a shard's file stays nearly the same file
 * between deploys.
 */
export function ledgerShards(
  ids: readonly number[],
  size = LEDGER_SHARD_SIZE
): number[][] {
  const sorted = [...ids].sort((a, b) => a - b)
  return Array.from({ length: Math.ceil(sorted.length / size) }, (_, i) =>
    sorted.slice(i * size, (i + 1) * size)
  )
}
