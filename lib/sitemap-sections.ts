import type { MetadataRoute } from 'next'
import SITEMAP_LEDGER from '@/data/sitemap-ledger.json'
import {
  getAllTimeTopRatedMovies,
  getLatestTrendingMovies,
  getMovieDetailsById,
  getPopularMovies,
} from '@/services/movies'
import { getPeopleWithPages } from '@/services/people'
import {
  getAllTimeTopRatedSeries,
  getLatestTrendingSeries,
  getPopularSeries,
  getSeriesDetailsById,
} from '@/services/series'

import { siteConfig } from '@/config/site'
import { COUNTRIES } from '@/lib/countries'
import { MOVIE_GENRES_WITH_SLUG, TV_GENRES_WITH_SLUG } from '@/lib/genres'
import {
  buildCollectionStaticParams,
  buildLinkedMediaIds,
  buildMediaSitemapEntries,
} from '@/lib/media-page'
import {
  COLLECTION_PAGES_CHANGED_AT,
  DETAIL_PAGES_CHANGED_AT,
  titleChangedAt,
  ledgerShards,
  ledgerSitemapEntries,
  type SitemapLedger,
} from '@/lib/sitemap-ledger'
import { apiConfig } from '@/lib/tmdbConfig'
import { yearRange } from '@/components/media/year-page'

// The site's URLs, in three sections, one sitemap file each.
//
// This was one app/sitemap.ts until the ledger (data/sitemap-ledger.json) took
// it to 45,121 URLs on 2026-11-15, past 80% of the 50,000 a single sitemap
// file may hold; Google rejects the whole file over the limit, not the excess.
// /sitemap.xml is now a <sitemapindex> (app/sitemap.xml/route.ts) pointing at
// /sitemaps/<section>.xml. Movies and TV list only what today's lists reach;
// the ledger's tail is cut into fixed-size shards below (LEDGER_SHARDS), so no
// file can grow past the cap.

const baseUrl = siteConfig.websiteURL

// TMDB origin, not wsrv: Google may not crawl wsrv.nl (apiConfig.crawlerImage).
const sitemapImage = (path: string) => apiConfig.crawlerImage(path)

// The sitemap is built from the SAME helper that decides what gets prerendered,
// not from its own hand-picked list of TMDB pages.
//
// It used to fetch 7 movie + 6 TV list pages of its own and advertise whatever
// came back — 240 URLs. Meanwhile LIST_DEPTH prerenders ~1,000 detail routes
// and buildCollectionStaticParams another ~230 franchise pages, so the sitemap
// was omitting three quarters of the site and listing some ids that were never
// baked. Sharing the helper means the two sets cannot drift again, and it is
// close to free at build time: the detail routes already issue these exact
// requests, so Next's build fetch cache serves the second read.
//
// `lastModified` is titleChangedAt(), a fixed date, never the build time.
//
// They used to carry the build timestamp, which told Google that all ~2,100
// detail pages changed every six hours — every deploy, forever. That is not
// true, and an untrustworthy lastmod is worse than none: Google stops believing
// the field across the whole sitemap and crawl budget goes to re-fetching pages
// that did not change. Then they carried nothing, which hid the changes that
// were real. The date in lib/sitemap-ledger.ts moves only when the pages do.
//
// The poster IS worth advertising. These pages are one large image each and
// Google Images is a discovery channel this site was not in; the URL comes free
// with the list request the prerender already makes.
const CHANGED_AT = {
  '/movies': titleChangedAt('movie'),
  '/tv-shows': titleChangedAt('tv'),
  '/collection': COLLECTION_PAGES_CHANGED_AT,
}

const mediaSitemapUrls = async (
  pathPrefix: keyof typeof CHANGED_AT,
  params: () => Promise<{ id: string; posterPath?: string }[]>
): Promise<MetadataRoute.Sitemap> => {
  try {
    return (await params()).map(({ id, posterPath }) => ({
      url: `${baseUrl}${pathPrefix}/${id}`,
      lastModified: CHANGED_AT[pathPrefix],
      changeFrequency: 'monthly' as const,
      priority: 0.7,
      ...(posterPath ? { images: [sitemapImage(posterPath)] } : {}),
    }))
  } catch (error) {
    console.error(`Error generating ${pathPrefix} URLs for sitemap:`, error)
    return []
  }
}

const movieEntries = () =>
  buildMediaSitemapEntries({
    popular: getPopularMovies,
    topRated: getAllTimeTopRatedMovies,
    trending: getLatestTrendingMovies,
  })

const generateMovieUrls = (): Promise<MetadataRoute.Sitemap> =>
  mediaSitemapUrls('/movies', movieEntries)

const seriesEntries = () =>
  buildMediaSitemapEntries({
    popular: getPopularSeries,
    topRated: getAllTimeTopRatedSeries,
    trending: getLatestTrendingSeries,
  })

const generateTVShowUrls = (): Promise<MetadataRoute.Sitemap> =>
  mediaSitemapUrls('/tv-shows', seriesEntries)

// The tail the prerendered pages link to: the similar/recommended rails on every
// detail page point at ids outside the prerendered set, and those pages are real
// — the Worker serves them with full metadata. They were in no sitemap and had
// never been submitted to IndexNow, which is exactly what Bing reported. Lower
// priority than a baked page because that is the truth: these are the second
// ring out. See buildLinkedMediaIds.
const linkedMediaUrls = (
  pathPrefix: keyof typeof CHANGED_AT,
  baseParams: () => Promise<{ id: string }[]>,
  getDetails: Parameters<typeof buildLinkedMediaIds>[1]
): Promise<MetadataRoute.Sitemap> =>
  mediaSitemapUrls(pathPrefix, () =>
    buildLinkedMediaIds(baseParams, getDetails)
  ).then((urls) => urls.map((entry) => ({ ...entry, priority: 0.5 })))

const generateLinkedMovieUrls = (): Promise<MetadataRoute.Sitemap> =>
  linkedMediaUrls(
    '/movies',
    () => movieEntries().then((entries) => entries.map(({ id }) => ({ id }))),
    getMovieDetailsById
  )

const generateLinkedTVShowUrls = (): Promise<MetadataRoute.Sitemap> =>
  linkedMediaUrls(
    '/tv-shows',
    () => seriesEntries().then((entries) => entries.map(({ id }) => ({ id }))),
    getSeriesDetailsById
  )

// Cast and crew pages. Same treatment as a title: the fixed date, and the portrait
// advertised as an image — a person page is one large photo and a grid.
const generatePersonUrls = async (): Promise<MetadataRoute.Sitemap> => {
  try {
    return getPeopleWithPages().map((person) => ({
      url: `${baseUrl}/person/${person.id}`,
      lastModified: DETAIL_PAGES_CHANGED_AT,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
      ...(person.profile_path
        ? { images: [sitemapImage(person.profile_path)] }
        : {}),
    }))
  } catch (error) {
    console.error('Error generating person URLs for sitemap:', error)
    return []
  }
}

// Franchise pages were in no sitemap at all, despite being prerendered and
// linked from every movie that belongs to one.
const generateCollectionUrls = (): Promise<MetadataRoute.Sitemap> =>
  mediaSitemapUrls('/collection', () =>
    buildCollectionStaticParams(
      () => movieEntries().then((entries) => entries.map(({ id }) => ({ id }))),
      getMovieDetailsById
    )
  )

/**
 * The day the past years' pages last changed in a way a reader can see: their
 * intro names the year's top titles. Typed by hand like
 * DETAIL_PAGES_CHANGED_AT, never the build time: a finished year holds still.
 */
export const YEAR_PAGES_CHANGED_AT = '2026-12-26'

// When the browse hubs last changed, which is this build.
//
// The hubs carried the site's launch date, and that is a false answer in the
// direction that costs the most: it told Google the homepage, /movies,
// /tv-shows and every genre hub had not changed since January 2024. They change
// on every deploy — their rows are trending and popular lists that turn over,
// which is the whole reason the site redeploys every six hours — and they are
// the pages a crawler walks to reach everything else. Search Console on
// 2026-08-28 had 43,781 pages sitting in states a recrawl would clear (15,989
// "Server error (5xx)" from the 3 Aug migration, 11,464 "Excluded by noindex"
// and 6,923 "Duplicate without canonical" from the shell bug, 9,405
// "Crawled - currently not indexed"), all of them fixed in the code and all of
// them waiting on a crawler that had been told not to bother.
//
// This is NOT the mistake the comment above warns about. That one put the build
// timestamp on ~2,100 DETAIL pages, claiming a film's page changed every six
// hours when it had not changed in years; Google stops trusting the field
// across the whole sitemap when it is used that way. A hub whose content
// genuinely turns over every deploy is the case lastmod exists for. Detail
// pages carry the fixed DETAIL_PAGES_CHANGED_AT instead.
//
// `dynamic = 'force-static'` means this evaluates once, at build.
const CONTENT_REFRESHED_AT = new Date().toISOString()

export function staticRoutes(): MetadataRoute.Sitemap {
  return [
    {
      url: baseUrl,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    // Two entry pages that exist to be found: one answers "what should I watch"
    // for somebody with no account, the other indexes what people published.
    // The press kit: the page a journalist, a newsletter or a podcaster lands
    // on from a link, and the one place the site's story is written down in
    // copy-pasteable blocks. It earns its place in the sitemap because it is
    // meant to be found, not because it is a page about the site.
    {
      url: `${baseUrl}/press`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    // No lastmod here or on the policy pages: a fixed launch date told Google
    // the page never changed, and the build time would claim it changed every
    // deploy. Omitted is honest.
    {
      url: `${baseUrl}/start`,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    // /lists is NOT here. The Worker serves it `noindex, follow` while no list
    // is published (the /lists directory branch in cloudflare/worker.js), and a sitemap URL
    // that answers noindex is a Search Console "Submitted URL marked noindex"
    // error. Published lists are reached through their owners' links.
    {
      url: `${baseUrl}/movies`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/tv-shows`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/disclaimer`,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    // Listed so it is findable by the people who need it. A takedown page that
    // only the footer knows about is a takedown page a rights holder's lawyer
    // never sees before writing to the host.
    {
      url: `${baseUrl}/dmca`,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    // Indexable on purpose, unlike /account and /watchlist: this one is the same
    // page for everybody, it is the only page that explains what supporting the
    // site buys, and it is what a search for "reely supporter" should find.
    {
      url: `${baseUrl}/support`,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    // Where a sponsor is sent, and what a search for "advertise on reely"
    // should find.
    {
      url: `${baseUrl}/advertise`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'monthly',
      priority: 0.3,
    },
    // The trailer feed: same content for every visitor, and a discovery
    // surface worth crawling.
    {
      url: `${baseUrl}/reels`,
      changeFrequency: 'daily',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/mood`,
      changeFrequency: 'weekly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/match-night`,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/watch-together`,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/tv`,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    // Google's OAuth brand review fetches both of these directly, and a page a
    // reviewer has to be able to read is a page worth being in the sitemap.
    {
      url: `${baseUrl}/privacy`,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/terms`,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    ...MOVIE_GENRES_WITH_SLUG.map((genre) => ({
      url: `${baseUrl}/movies/genre/${genre.slug}`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...TV_GENRES_WITH_SLUG.map((genre) => ({
      url: `${baseUrl}/tv-shows/genre/${genre.slug}`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    {
      url: `${baseUrl}/collections`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/people`,
      lastModified: CONTENT_REFRESHED_AT,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    },
    // Country hubs. Their first grid is the last four months of releases, so
    // they turn over with every deploy.
    ...COUNTRIES.flatMap(({ slug }) =>
      ['/movies', '/tv-shows'].map((basePath) => ({
        url: `${baseUrl}${basePath}/country/${slug}`,
        lastModified: CONTENT_REFRESHED_AT,
        changeFrequency: 'daily' as const,
        priority: 0.8,
      }))
    ),
    // Year hubs. Weekly for the current year (it keeps filling up), yearly for
    // the ones that are finished — the honest answer in both cases.
    ...yearRange().flatMap((year) => {
      const isCurrentYear = year === new Date().getFullYear()
      const changeFrequency = isCurrentYear
        ? ('weekly' as const)
        : ('yearly' as const)
      return ['/movies', '/tv-shows'].map((basePath) => ({
        url: `${baseUrl}${basePath}/year/${year}`,
        lastModified: isCurrentYear
          ? CONTENT_REFRESHED_AT
          : YEAR_PAGES_CHANGED_AT,
        changeFrequency,
        priority: isCurrentYear ? 0.7 : 0.5,
      }))
    }),
  ]
}

const byPriority = (a: { priority?: number; url: string }, b: typeof a) => {
  const diff = (b.priority || 0) - (a.priority || 0)
  return diff !== 0 ? diff : a.url.localeCompare(b.url)
}

// One promise per build: every section and shard of a type reads the same
// current list, and buildLinkedMediaIds is not free.
const once = <T>(make: () => Promise<T>) => {
  let pending: Promise<T> | undefined
  return () => (pending ??= make())
}

/** The titles today's lists reach: the baked ids and the ring they link to. */
const currentTitles = {
  movie: once(async () =>
    (await Promise.all([generateMovieUrls(), generateLinkedMovieUrls()]))
      .flat()
      .sort(byPriority)
  ),
  tv: once(async () =>
    (await Promise.all([generateTVShowUrls(), generateLinkedTVShowUrls()]))
      .flat()
      .sort(byPriority)
  ),
}

export const SITEMAP_SECTIONS = {
  // Hubs, legal and product pages, franchises and people.
  core: async () => {
    const [collections, people] = await Promise.all([
      generateCollectionUrls(),
      generatePersonUrls(),
    ])
    const pastCollections = ledgerSitemapEntries(
      { collection: LEDGER.collection, gone: LEDGER.gone },
      new Set(collections.map(({ url }) => url)),
      baseUrl
    )
    return [
      ...staticRoutes(),
      ...collections,
      ...pastCollections,
      ...people,
    ].sort(byPriority)
  },
  movies: currentTitles.movie,
  tv: currentTitles.tv,
} satisfies Record<string, () => Promise<MetadataRoute.Sitemap>>

// The ledger's titles (data/sitemap-ledger.json): every title an earlier
// sitemap advertised, kept listed after today's lists stop reaching it.
// Dropping those is what Bing reported as "important pages missing".
//
// They used to sit in movies.xml and tv.xml with the current titles. On
// 2026-11-22 the movie ledger reached 41,688, past 80% of the 50,000 URLs one
// file may hold, and the daily Ratings job (which refuses to grow past that)
// failed two days running, so the ledger stopped growing. Now they live in
// fixed-size shards (/sitemaps/movies-ledger-<n>.xml), cut by position in the
// id-sorted ledger, so a shard's contents barely move between deploys and the
// count grows by itself: nothing to split by hand again.
const LEDGER_PREFIX = { movie: 'movies-ledger', tv: 'tv-ledger' } as const
const LEDGER = SITEMAP_LEDGER as SitemapLedger

export const LEDGER_SHARDS: Record<
  string,
  () => Promise<MetadataRoute.Sitemap>
> = Object.fromEntries(
  (['movie', 'tv'] as const).flatMap((type) =>
    ledgerShards(LEDGER[type] ?? []).map((ids, index) => [
      `${LEDGER_PREFIX[type]}-${index + 1}`,
      async () =>
        ledgerSitemapEntries(
          { [type]: ids, gone: LEDGER.gone },
          new Set((await currentTitles[type]()).map(({ url }) => url)),
          baseUrl
        ),
    ])
  )
)

export type SitemapSection = keyof typeof SITEMAP_SECTIONS

/** Every file the index lists: the three sections, then the ledger shards. */
export const sitemapFiles = () => [
  ...Object.keys(SITEMAP_SECTIONS),
  ...Object.keys(LEDGER_SHARDS),
]

export const sitemapSectionUrl = (section: string) =>
  `${baseUrl}/sitemaps/${section}.xml`
