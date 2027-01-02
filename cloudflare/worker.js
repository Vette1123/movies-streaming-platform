/**
 * Cloudflare Worker entrypoint.
 *
 * The site is a static export. `next build` writes every prerendered page into
 * `out/`, wrangler uploads that as Workers Static Assets, and Cloudflare matches
 * an asset BEFORE this Worker is invoked — so a view of any prerendered page
 * runs no code here at all: no CPU against the 10ms budget, and no request
 * against the free plan's 100k/day cap.
 *
 * What is left is the part that genuinely cannot be static:
 *
 *   1. /api/* — the five former Server Actions plus hero-extras. They import the
 *      SAME services the build imports, so a filter result a crawler sees baked
 *      into a genre page and one a user scrolls to come from identical code.
 *   2. Detail ids outside the prerendered set. These are why this Worker exists
 *      at all: under OpenNext they re-rendered React on EVERY request (measured
 *      0.4-1.0s wall against a 10ms budget) and were killing 25-40% of all
 *      invocations. Here they cost one TMDB fetch and an HTMLRewriter pass.
 *
 * Everything both paths return is stored in `caches.default`, the per-colo Cache
 * API. That is the only cache that works on this zone: on a Workers Custom
 * Domain the Worker runs ahead of the zone cache, so a CDN cache rule can never
 * store what a Worker produced (measured — see scripts/cf-waf-setup.mjs).
 *
 * Deliberately plain JavaScript, not TypeScript: tsconfig.json covers the app,
 * and a .ts entrypoint here would be type-checked as app code while actually
 * targeting workerd. It is bundled by esbuild (scripts/build-worker.mjs), which
 * resolves the `@/…` path aliases the imported services use.
 */

import { discoverMovies, discoverSeries } from '@/services/discover'
import { fetchGenreList } from '@/services/genres'
import { getHeroExtras } from '@/services/hero-extras'
import { getMediaSummary } from '@/services/media-summary'
import {
  getCollectionById,
  getPopularMovies,
  populateMovieDetailsPage,
} from '@/services/movies'
import { getReels } from '@/services/reels'
import { searchMedia } from '@/services/search'
import { getOpeningSeason, getSeasonEpisodes } from '@/services/season-details'
import {
  getPopularSeries,
  populateSeriesDetailsPageData,
} from '@/services/series'
import { fetchWatchProviders } from '@/services/watch-providers'

import { siteConfig } from '@/config/site'
import { ownsPath } from '@/lib/api/account-paths'
import { bearerOf, sessionCookieOf } from '@/lib/auth/session'
import { blockedTitleEntry } from '@/lib/blocked-titles'
import { CHALLENGE_HOP_PATH, safeReturnPath } from '@/lib/challenge-hop'
import { byReleaseDate, collectionIntro } from '@/lib/collection-intro'
import { loadDirectory } from '@/lib/community/routes'
import { escapeHtml } from '@/lib/escape-html'
import { smartQuery } from '@/lib/filter-query'
import { firstScreen } from '@/lib/first-screen'
import { heroBackingCss, heroPreloads, logoPreload } from '@/lib/hero-preload'
import { isImdbId } from '@/lib/imdb-id'
import {
  inlinesPayload,
  OPENING_SEASON,
  payloadScript,
  readsHtmlOnly,
  seasonPayloadPath,
} from '@/lib/inline-payload'
import { jsonLdText, tailTitleJsonLd } from '@/lib/json-ld'
import {
  handleLibraryHls,
  handleLibraryIngest,
  handleLibraryPlay,
} from '@/lib/library/serve'
import { loadPublicList } from '@/lib/lists/routes'
import { getMediaCrawlerImageUrl, getMediaShareImage } from '@/lib/media'
import {
  mosaicPosterUrl,
  mosaicRenderUrl,
  mosaicSvg,
  mosaicUrl,
  mosaicWallpaperUrl,
  OG_CARD_IMAGE_PATH,
  OG_CARD_PATH,
  OG_HEIGHT,
  OG_WIDTH,
  parseMosaicCard,
} from '@/lib/og/mosaic'
import { shareImageOf } from '@/lib/og/share-image'
import { playerParams } from '@/lib/playback-options'
import {
  catalogHas,
  fetchLibraryCatalog,
  healthTargetOf,
  LIBRARY_CATALOG_TTL_S,
} from '@/lib/pro/library-catalog'
import { signEntryTicket } from '@/lib/pro/playback-ticket'
import {
  checkRelayHealth,
  composeReelyHealth,
  HEALTH_TTL_S,
} from '@/lib/pro/relay-health'
import { providerHasNoStream } from '@/lib/pro/stream-availability'
import {
  releaseTrial,
  sweepPlayerTrials,
  ticketDenial,
} from '@/lib/pro/ticket-access'
import { loadPublicProfile } from '@/lib/profile/routes'
import {
  collectionDescription,
  listDescription,
  listShelf,
  mediaDescription,
  profileDescription,
} from '@/lib/seo-description'
import { episodeLines, mediaFacts } from '@/lib/seo-facts'
import {
  collectionDocHeading,
  docTitle,
  castHeading,
  mediaDocHeading,
  mediaHeading,
} from '@/lib/seo-title'
import { isUpstreamUnavailable, nullIfNotFound } from '@/lib/upstream'

/** 6h, matching the deploy cadence that refreshes the static half of the site. */
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=21600'

/**
 * The fallback documents get the same header `public/_headers` gives a
 * prerendered page. A browser must not keep them: a deploy deletes the chunks
 * they name, so a kept copy crashes on the stale-deploy boundary until it expires.
 */
const HTML_CACHE_CONTROL =
  'public, max-age=0, s-maxage=21600, stale-while-revalidate=3600'

/** A tail detail path: /movies/123 or /tv-shows/123, nothing deeper. */
const DETAIL_PATH = /^\/(movies|tv-shows)\/(\d+)\/?$/

/** A tail franchise path: /collection/123. */
const COLLECTION_PATH = /^\/collection\/(\d+)\/?$/

/**
 * A shared list: /l/weekend-a1b2c3.
 *
 * Same machinery as a tail detail id — a static shell decorated with real
 * metadata — for the same reason: the page has to unfurl with a title and a
 * poster in a group chat, and it cannot be prerendered because it did not exist
 * at build time.
 */
const LIST_PATH = /^\/l\/([A-Za-z0-9-]{1,64})\/?$/

/**
 * The exported client shells the tail fallbacks decorate and return.
 * `trailingSlash` is false, so the export writes `media-fallback.html`, not
 * `media-fallback/index.html`.
 */
const SHELL_MEDIA = '/media-fallback.html'
const SHELL_COLLECTION = '/collection-fallback.html'
const SHELL_LIST = '/list-fallback.html'
const SHELL_PROFILE = '/profile-fallback.html'
/**
 * The directory shell is not a fallback at all — it is the real exported
 * /lists page, which the Worker decorates in place (see handleListsDirectory).
 */
const SHELL_LISTS = '/lists.html'

/**
 * A public profile: /u/gado.
 *
 * Same shape as the list above, for the same reason: the page is a person
 * sharing themselves, so it has to unfurl properly wherever it is pasted, and
 * it cannot be prerendered because the handle did not exist at build time. The
 * pattern matches exactly what normaliseHandle accepts, so a request that could
 * never be a handle never reaches the database.
 */
const PROFILE_PATH = /^\/u\/([a-z0-9-]{3,20})\/?$/

/**
 * The public directory.
 *
 * Unlike every other path here this one IS a prerendered page — it is in
 * `run_worker_first` so the Worker can write the directory's links into it
 * before it goes out. See handleListsDirectory.
 */
const LISTS_PATH = /^\/lists\/?$/

/**
 * The secrets live on the Worker, but the services read `process.env` (they are
 * the same modules Next runs at build). Copy them across on the first request.
 * Module scope is too early — bindings do not exist until a request arrives.
 */
let envCopied = false
function copyEnv(env) {
  if (envCopied) return
  for (const key of [
    'TMDB_API_KEY',
    'TMDB_HEADER_KEY',
    'NEXT_PUBLIC_TMDB_BASEURL',
    'NEXT_PUBLIC_BASE_URL',
    // The IMDb rating shards are deliberately NOT here, and neither is their
    // flag. The shards are a build input now (services/imdb.ts reads them off
    // disk while the pages render) and the score they carry is baked into the
    // prerendered HTML: the Worker never shows a rating, and the tail-id
    // fallback serves the exported shell, which has none in it. Copying the
    // flag in would make every tail request look for a shard — one more
    // subrequest and one more JSON parse on the route that is 63% of all
    // invocations.
    // Accounts. All secrets, all read through `process.env` by lib/auth and
    // lib/billing for the same reason the TMDB keys are: those modules are
    // plain TypeScript that also has to run under `next dev`, where the only
    // configuration channel is the environment.
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'SESSION_TOKEN_SECRET',
    'VAPID_PUBLIC_KEY',
    'VAPID_PRIVATE_KEY',
    'VAPID_SUBJECT',
    // Private playback worker. Not a secret — a URL, kept out of the repo by
    // the same discipline as the embed providers (see config/sources.ts).
    // The ticket secret itself stays out of process.env entirely: the ticket
    // route reads it straight off `env.PLAYBACK_TICKET_SECRET`.
    'PLAYBACK_WORKER_URL',
  ]) {
    if (env[key] !== undefined) process.env[key] = env[key]
  }
  envCopied = true
}

const json = (body, init = {}) =>
  Response.json(body, {
    ...init,
    headers: { 'Cache-Control': CACHE_CONTROL, ...init.headers },
  })

/**
 * The same JSON, explicitly NOT cacheable. Every route that reads live room
 * state has to use this.
 *
 * `CACHE_CONTROL` is right for TMDB reads and catastrophic for a poll: it puts
 * the answer in the BROWSER's cache for an hour, so the client's fetch never
 * leaves the machine and the room appears frozen. Measured 2026-08-23 - Match
 * Night's four-second poll fired on schedule and returned the same empty
 * payload every time, while curl (which has no cache) showed the match. That is
 * exactly why "verified by curl" was not verification.
 */
const liveJson = (body, init = {}) =>
  json(body, { ...init, headers: { 'Cache-Control': 'no-store' } })

/**
 * The Next build id, stamped in by scripts/build-worker.mjs.
 *
 * It namespaces every Cache API key. A fallback page is HTML that references
 * `_next/static/chunks/*` by content hash, and a deploy deletes the old hashes —
 * so an entry cached under the previous build serves a page whose scripts 404.
 * The client boundary catches that as a stale deploy and reloads, which hits the
 * same cached entry, and the page stays dead until s-maxage runs out. Keying by
 * build id makes a deploy start from an empty cache instead.
 */
/**
 * Ids with a prerendered /person page, inlined by scripts/build-worker.mjs.
 * Any other id is a hard 404 (app/person/[id]), so only these are linked.
 */
const PERSON_PAGES = new Set(
  typeof __PERSON_PAGE_IDS__ === 'object' ? __PERSON_PAGE_IDS__ : []
)
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'

// Sorted, because the Cache API keys on the literal URL: `?page=2&mediaType=tv`
// and `?mediaType=tv&page=2` are the same query and were two entries, so one of
// them always paid full price. nuqs does not promise a stable param order.
//
// The no-query case skips the URL round trip. That is not a micro-optimisation
// looking for a home: it is the branch the tail-id fallback takes, which is 96%
// of this Worker's invocations, and parsing plus re-serialising a URL to append
// one fixed parameter is work with no question behind it. A given href always
// takes the same branch, so the two cannot disagree about a key.
const cacheKeyUrl = (href) => {
  if (!href.includes('?')) return `${href}?__b=${BUILD_ID}`
  const url = new URL(href)
  url.searchParams.set('__b', BUILD_ID)
  url.searchParams.sort()
  return url.toString()
}

/**
 * Read-through `caches.default`.
 *
 * Both the read and the write are individually guarded: under subrequest
 * pressure `cache.match` itself can throw, and a cache failure must degrade to a
 * recompute, never to a 5xx. This is the same guard the old
 * app/api/hero-extras route carried, for the same reason.
 */
async function cached(request, ctx, compute, keyHref = request.url) {
  const cache = globalThis.caches?.default
  const key = new Request(cacheKeyUrl(keyHref), { method: 'GET' })

  if (cache) {
    try {
      const hit = await cache.match(key)
      if (hit) return hit
    } catch {
      // treat as a miss
    }
  }

  const response = await compute()

  if (cache && response.ok) {
    try {
      ctx.waitUntil(cache.put(key, response.clone()))
    } catch {
      // serving uncached is fine
    }
  }
  return response
}

/**
 * `cached`, for the two callers that want the object rather than the response.
 *
 * Both fallback pages need the payload's fields to build meta tags, and both
 * used to get them by serialising what they had just computed into a Response,
 * handing it to `cached`, and then parsing that same Response straight back —
 * a stringify and a parse of something already in hand, on every cache miss.
 * On a hit there is no way around parsing, because a hit is bytes.
 *
 * Returns null for "no such id", which both callers turn into the 404 asset.
 */
async function cachedJson(request, ctx, compute, keyHref) {
  let computed
  const response = await cached(
    request,
    ctx,
    async () => {
      computed = await compute()
      // A 404 keeps `cached` from storing it: an id TMDB does not know must not
      // be pinned for 8h on the strength of one possibly-transient failure.
      if (!computed?.id) return json({ error: 'not found' }, { status: 404 })
      return json(computed)
    },
    keyHref
  )

  if (!response.ok) return null
  return computed ?? (await response.json())
}

/**
 * The discover params /api/filter forwards to TMDB — the keys of FilterParams
 * in types/filter.ts, minus the two the router consumes itself. Keep in sync.
 *
 * An allowlist rather than a denylist because this reads straight off the query
 * string. Anything else was forwarded verbatim to TMDB AND became part of the
 * Cache API key, so `?with_genres=28&x=1`, `&x=2`, `&x=3` were three separate
 * misses of the same result — a free-plan-quota hole that needed no more effort
 * than a loop, and cache-key noise even without one.
 */
const FILTER_PARAMS = new Set([
  'with_genres',
  'without_genres',
  'release_date.gte',
  'release_date.lte',
  'first_air_date.gte',
  'first_air_date.lte',
  'vote_average.gte',
  'vote_average.lte',
  'vote_count.gte',
  'sort_by',
  'with_runtime_gte',
  'with_runtime_lte',
  'include_adult',
  'include_video',
  'with_original_language',
  'certification',
  'certification_country',
  'with_watch_providers',
  'watch_region',
  'with_watch_monetization_types',
  'language',
])

function filterParams(searchParams) {
  const out = {}
  for (const [key, value] of searchParams) {
    if (FILTER_PARAMS.has(key)) out[key] = value
  }
  return out
}

/** TMDB refuses anything outside 1-500, so there is no reason to ask it. */
const pageParam = (value) => {
  const page = Number(value)
  if (!Number.isInteger(page) || page < 1) return 1
  return Math.min(page, 500)
}

const isTv = (value) => value === 'tv'

/**
 * A party code humans can read aloud: 6 unambiguous characters, no 0/O/1/I.
 * 32^6 is over a billion rooms - collisions are swept up by the primary-key
 * constraint, and a retry is one line away (not needed at this volume).
 */
const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const roomCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join(
    ''
  )
}

/** The remote's capability: 128 random bits, hex. Never read aloud, so no
 * alphabet games — it only ever rides inside a URL the host's phone scans. */
const remoteKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')

/** A playback position worth storing: finite, not negative, under a day. JSON
 * cannot carry NaN, but it can carry 1e308, and nothing plays for that long. */
const MAX_POSITION_S = 86_400
const isPosition = (value) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= MAX_POSITION_S

/**
 * The detail payload for an id, or null if TMDB does not know it.
 *
 * TMDB answers an unknown id with a 404, which fetch-client raises. That is a
 * bad id, not a broken Worker — both callers turn it into a 404 of their own,
 * so it must not reach the top-level catch and become a 500.
 *
 * ONLY that 404 is null. A 429, a timeout or a bug is not "no such id": it
 * throws UpstreamUnavailable and the top-level catch answers 503 + Retry-After,
 * because Google retries a 503 and drops a 404.
 */
async function loadDetails(type, id) {
  try {
    return type === 'tv'
      ? await populateSeriesDetailsPageData(id)
      : await populateMovieDetailsPage(id)
  } catch (error) {
    return nullIfNotFound(error)
  }
}

/**
 * Same contract as loadDetails, but only the fields the fallback HTML needs.
 * This is the cheap path — see services/media-summary.ts for why it exists.
 */
async function loadSummary(type, id) {
  try {
    return await getMediaSummary(type, id)
  } catch (error) {
    return nullIfNotFound(error)
  }
}

/** The cast and crew in this payload who have a page here. */
const linkedPeople = (data) => [
  ...new Set(
    [
      ...(data.movieCredits ?? data.seriesCredits).cast,
      ...(data.movieCrew ?? data.seriesCrew),
    ]
      .map((person) => person.id)
      .filter((id) => PERSON_PAGES.has(id))
  ),
]

/**
 * /api/media/<type>/<id>: the full detail payload. One cache entry, shared by
 * the route and by the tail page that inlines it for a rendering crawler
 * (lib/inline-payload.ts). The key is the path alone, so a query string
 * appended to the route cannot make it miss: it is the most expensive answer
 * the Worker serves.
 */
const mediaPayload = (request, ctx, origin, type, id) =>
  cached(
    request,
    ctx,
    async () => {
      const data = await loadDetails(type, id)
      if (!data) return json({ error: 'not found' }, { status: 404 })
      return json({ ...data, linkedPersonIds: linkedPeople(data) })
    },
    `${origin}/api/media/${type}/${id}`
  )

/** A crawler that renders, or a visitor who came from a search result. */
const wantsInline = (request) =>
  inlinesPayload(
    request.headers.get('User-Agent'),
    request.headers.get('Referer')
  )

/** An answer as an inline script, or '' to let the shell fetch it. */
async function inlineScript(path, answer) {
  try {
    const response = await answer
    if (!response.ok) return ''
    return payloadScript(path, await response.text())
  } catch {
    // An upstream failure costs the inline, never the page: the summary has
    // already answered, and the shell can still fetch.
    return ''
  }
}

/** The wordmark an inlined payload names. Read as text: it can be 100KB. */
const logoPathIn = (payload) =>
  /"logoPath":"(\/[\w./-]+)"/.exec(payload)?.[1] ?? null

/** Same contract as loadDetails, for a franchise id. */
async function loadCollection(id) {
  try {
    return await getCollectionById(id)
  } catch (error) {
    return nullIfNotFound(error)
  }
}

/**
 * The cache key for an /api/* answer: the route plus the values it actually
 * used, and nothing else.
 *
 * `cached()` otherwise keys on the raw request URL, which means anything on the
 * query string is part of the key — including the parameters FILTER_PARAMS
 * already refuses to forward to TMDB. `?with_genres=28&x=1`, `&x=2`, `&x=3`
 * were three separate misses of one identical result: three TMDB round trips,
 * three JSON parses, and three entries evicting real ones. The allowlist closed
 * that hole for the upstream request and left it open for the cache.
 *
 * It also collapses the honest duplicates: a different parameter order, a page
 * written `01`, a search typed with a different capitalisation.
 */
const apiKey = (url, params) => {
  const key = new URL(url.pathname, url.origin)
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    key.searchParams.set(name, String(value))
  }
  return key.toString()
}

/**
 * Can the Reely Player play? One answer per colo per HEALTH_TTL_S, shared by
 * GET /api/stream/health and the ticket route (lib/pro/relay-health.ts).
 *
 * A down answer is cached too: that is the point. The 2026-11-13 outage was
 * every resolve failing, and re-asking per play would only add a dead walk to
 * each one. One fixed key, so a query string cannot make it walk again.
 */
async function relayHealthCached(ctx, env, origin) {
  const response = await cached(
    new Request(`${origin}/api/stream/health`),
    ctx,
    async () =>
      Response.json(await checkRelayHealth(env?.RELAY_URL), {
        headers: { 'Cache-Control': `public, max-age=${HEALTH_TTL_S}` },
      })
  )
  try {
    return await response.json()
  } catch {
    // An unreadable cache entry is not evidence the relay is down.
    return { up: true }
  }
}

/**
 * Is this title in the own-library media plane (tier 0)?
 *
 * One catalog fetch per colo per LIBRARY_CATALOG_TTL_S, keyed off a synthetic
 * URL so a per-title question can never re-fetch it - the same fixed-key rule
 * relayHealthCached lives by. A 5-min-old membership answer is the same lag a
 * freshly ingested title already accepts on the player side.
 */
async function libraryHasCached(ctx, env, origin, target) {
  const response = await cached(
    new Request(`${origin}/api/library-catalog`),
    ctx,
    async () =>
      Response.json(
        await fetchLibraryCatalog(env?.LIBRARY_HOST, env?.LIBRARY_CATALOG_PATH),
        {
          headers: {
            'Cache-Control': `public, max-age=${LIBRARY_CATALOG_TTL_S}`,
          },
        }
      )
  )
  let catalog
  try {
    catalog = await response.json()
  } catch {
    // An unreadable cache entry is not evidence of absence: the player's own
    // tier-0 lookup is the authority that decides a play, and it reads the
    // file fresh on every resolve.
    return false
  }
  return catalogHas(catalog, target.type, target.id)
}

async function handleApi(pathname, url, request, ctx, env) {
  const q = url.searchParams

  // Reached only after Cloudflare's challenge on this path was solved (see
  // lib/challenge-hop.ts): send the visitor back to where they were.
  if (pathname === CHALLENGE_HOP_PATH) {
    const back = new URL(safeReturnPath(q.get('next')), url.origin)
    return Response.redirect(back.href, 302)
  }

  if (pathname === '/api/stream/health') {
    const health = await relayHealthCached(ctx, env, url.origin)
    // A per-title question composes the two facts the site can test: the
    // relay's walk, and whether the title sits in our own library. Tier 0
    // carries no relay hop, so a library title plays with the relay down -
    // exactly the one thing the 2026-11-13 outage taught the switcher to
    // hide. The bare question (support page, /pro) stays the relay's answer.
    const target = healthTargetOf(q.get('ty'), q.get('id'))
    if (!target) {
      return Response.json(health, {
        headers: { 'Cache-Control': `public, max-age=${HEALTH_TTL_S}` },
      })
    }
    const inLibrary = await libraryHasCached(ctx, env, url.origin, target)
    return Response.json(composeReelyHealth(health, inLibrary), {
      headers: { 'Cache-Control': `public, max-age=${HEALTH_TTL_S}` },
    })
  }

  // Reely Reels — the trailer feed. One batch per trending page; the client
  // scrolls, the cursor is just the TMDB page number.
  if (pathname === '/api/reels') {
    const page = pageParam(q.get('page'))
    return cached(
      request,
      ctx,
      async () => json(await getReels(page)),
      apiKey(url, { page })
    )
  }

  if (pathname === '/api/search') {
    const query = (q.get('query') || '').trim()
    if (!query) return json({ page: 1, results: [] })
    return cached(
      request,
      ctx,
      async () => json(await searchMedia({ query })),
      // Lower-cased in the KEY only — TMDB's search is case-insensitive, so
      // "Batman" and "batman" are one answer that used to be cached twice.
      apiKey(url, { query: query.toLowerCase() })
    )
  }

  if (pathname === '/api/filter') {
    const mediaType = isTv(q.get('mediaType')) ? 'tv' : 'movie'
    const page = pageParam(q.get('page'))
    const filters = filterParams(q)
    const discover = mediaType === 'tv' ? discoverSeries : discoverMovies
    return cached(
      request,
      ctx,
      async () => json(await discover(filters, { page })),
      apiKey(url, { ...filters, mediaType, page })
    )
  }

  // Page 2+ of the browse lists. Page 1 ships inside the prerendered HTML.
  if (pathname === '/api/popular') {
    const mediaType = isTv(q.get('mediaType')) ? 'tv' : 'movie'
    const page = pageParam(q.get('page'))
    const getPopular = mediaType === 'tv' ? getPopularSeries : getPopularMovies
    return cached(
      request,
      ctx,
      async () => json(await getPopular({ page })),
      apiKey(url, { mediaType, page })
    )
  }

  if (pathname === '/api/genres') {
    const mediaType = isTv(q.get('mediaType')) ? 'tv' : 'movie'
    return cached(
      request,
      ctx,
      async () => json(await fetchGenreList(mediaType)),
      apiKey(url, { mediaType })
    )
  }

  if (pathname === '/api/watch-providers') {
    const mediaType = isTv(q.get('mediaType')) ? 'tv' : 'movie'
    const region = q.get('region') || 'US'
    return cached(
      request,
      ctx,
      async () => json(await fetchWatchProviders(mediaType, region)),
      apiKey(url, { mediaType, region })
    )
  }

  // ---- Newsletter -----------------------------------------------------------
  // Single opt-in capture for the weekly digest. The sender (the support page,
  // or a mailer) handles confirmation; this just stores the
  // email so it can be exported. No D1 = no-op 202 so the form never breaks a
  // deploy that hasn't run migrations yet.
  if (pathname === '/api/newsletter/subscribe' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ ok: true }, { status: 202 })
    let body
    try {
      body = await request.json()
    } catch {
      return liveJson({ error: 'invalid json' }, { status: 400 })
    }
    const email = String(body?.email || '')
      .trim()
      .toLowerCase()
    const source = String(body?.source || 'footer')
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return liveJson({ error: 'invalid email' }, { status: 400 })
    }
    const now = Date.now()
    try {
      await db
        .prepare(
          'INSERT OR IGNORE INTO newsletter_subscribers (email, source, subscribed_at) VALUES (?, ?, ?)'
        )
        .bind(email, source, now)
        .run()
      return liveJson({ ok: true })
    } catch {
      return liveJson({ error: 'internal error' }, { status: 500 })
    }
  }

  // ---- Match Night + Watch Together --------------------------------------
  // Ephemeral D1 rooms, no TMDB traffic, no auth - a party code is the whole
  // credential. Both features sweep their own dead rooms on every create, so
  // nothing accumulates on the free plan.

  if (pathname === '/api/match/room' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const now = Date.now()
    // Sweep: rooms die after 12h; the index on created_at is not worth it at
    // this scale - a full scan of a table that holds hours of rooms is free.
    await db
      .prepare('DELETE FROM match_rooms WHERE created_at < ?')
      .bind(now - 12 * 3600 * 1000)
      .run()
    await db
      .prepare('DELETE FROM match_swipes WHERE created_at < ?')
      .bind(now - 12 * 3600 * 1000)
      .run()
    const code = roomCode()
    await db
      .prepare('INSERT INTO match_rooms (code, created_at) VALUES (?, ?)')
      .bind(code, now)
      .run()
    return liveJson({ code })
  }

  if (pathname === '/api/match/swipe' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const body = await request.json().catch(() => null)
    const { code, swiper, mediaId, mediaType, liked } = body ?? {}
    if (
      !code ||
      !swiper ||
      !Number.isInteger(mediaId) ||
      (mediaType !== 'movie' && mediaType !== 'tv') ||
      typeof liked !== 'boolean'
    ) {
      return liveJson(
        { error: 'code, swiper, mediaId, mediaType, liked' },
        { status: 400 }
      )
    }
    // Upsert, last verdict wins. DO NOTHING froze the first swipe forever,
    // which made the client's undo a lie: the card came back on screen while
    // the like it had already recorded stayed in the room and could still
    // light up as a match.
    await db
      .prepare(
        `INSERT INTO match_swipes (room_code, swiper, media_id, media_type, liked, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (room_code, swiper, media_id)
         DO UPDATE SET liked = excluded.liked, created_at = excluded.created_at`
      )
      .bind(
        String(code),
        String(swiper).slice(0, 64),
        mediaId,
        mediaType,
        liked ? 1 : 0,
        Date.now()
      )
      .run()
    return liveJson({ ok: true })
  }

  if (pathname === '/api/match/matches') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const code = q.get('code')
    if (!code) return liveJson({ error: 'code required' }, { status: 400 })
    // A match is two liked rows for the same media from two different
    // swipers - derived, never stored, so it can not drift.
    // One round trip, two answers: the matches themselves, and how many people
    // have swiped in this room at all. The client needs the second to tell
    // 'nobody has joined yet' apart from 'you two disagree on everything' - one
    // without the other says the same nothing in both cases.
    const [hits, party] = await db.batch([
      db
        .prepare(
          `SELECT media_id, media_type, COUNT(DISTINCT swiper) AS likers
           FROM match_swipes
           WHERE room_code = ? AND liked = 1
           GROUP BY media_id, media_type
           HAVING likers >= 2`
        )
        .bind(code),
      db
        .prepare(
          'SELECT COUNT(DISTINCT swiper) AS swipers FROM match_swipes WHERE room_code = ?'
        )
        .bind(code),
    ])
    return liveJson({
      matches: hits.results ?? [],
      swipers: party.results?.[0]?.swipers ?? 0,
    })
  }

  if (pathname === '/api/together/room' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const now = Date.now()
    await db
      .prepare('DELETE FROM together_beats WHERE updated_at < ?')
      .bind(now - 6 * 3600 * 1000)
      .run()
    const code = roomCode()
    const key = remoteKey()
    await db
      .prepare(
        'INSERT INTO together_beats (code, position, playing, updated_at, remote_key) VALUES (?, 0, 0, ?, ?)'
      )
      .bind(code, now, key)
      .run()
    // `key` goes to the host alone; guests get the code through the invite,
    // which strips it (lib/watch-together.ts inviteHref).
    return liveJson({ code, key })
  }

  if (pathname === '/api/together/beat' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const body = await request.json().catch(() => null)
    const { code, position, playing } = body ?? {}
    const at = typeof position === 'number' ? Math.max(0, position) : position
    if (!code || !isPosition(at) || typeof playing !== 'boolean') {
      return liveJson({ error: 'code, position, playing' }, { status: 400 })
    }
    await db
      .prepare(
        `INSERT INTO together_beats (code, position, playing, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (code) DO UPDATE SET position = excluded.position, playing = excluded.playing, updated_at = excluded.updated_at`
      )
      .bind(String(code), at, playing ? 1 : 0, Date.now())
      .run()
    return liveJson({ ok: true })
  }

  if (pathname === '/api/together/state') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const code = q.get('code')
    if (!code) return liveJson({ error: 'code required' }, { status: 400 })
    const beat = await db
      .prepare(
        `SELECT position, playing, updated_at, cmd_position, cmd_playing, cmd_at
         FROM together_beats WHERE code = ?`
      )
      .bind(code)
      .first()
    if (!beat) return liveJson({ error: 'room not found' }, { status: 404 })
    // `now` is the clock every stamp in this row was written with. Ages are
    // measured against it, not the device's own clock, which may be minutes out.
    return liveJson({ ...beat, now: Date.now() })
  }

  if (pathname === '/api/together/remote' && request.method === 'POST') {
    const db = env.DB
    if (!db) return liveJson({ error: 'unavailable' }, { status: 503 })
    const body = await request.json().catch(() => null)
    const { code, key, position, playing } = body ?? {}
    const at = typeof position === 'number' ? Math.max(0, position) : position
    if (
      !code ||
      typeof key !== 'string' ||
      !isPosition(at) ||
      typeof playing !== 'boolean'
    ) {
      return liveJson(
        { error: 'code, key, position, playing' },
        { status: 400 }
      )
    }
    // One statement: zero rows changed IS the missing room — or the wrong key,
    // deliberately indistinguishable, so a guest holding the room code cannot
    // probe for the remote. The code is the room; the key is the host's hand.
    const result = await db
      .prepare(
        `UPDATE together_beats
         SET cmd_position = ?, cmd_playing = ?, cmd_at = ?
         WHERE code = ? AND remote_key = ?`
      )
      .bind(at, playing ? 1 : 0, Date.now(), String(code), key)
      .run()
    if (!result.meta?.changes) {
      return liveJson({ error: 'room not found' }, { status: 404 })
    }
    return liveJson({ ok: true })
  }

  if (pathname === '/api/season-details') {
    const seasonId = Number(q.get('seasonId'))
    const seasonNumber = q.get('seasonNumber')
    // Digits only: seasonNumber lands in a TMDB path segment and in the cache
    // key, and both should be a season number rather than whatever was typed.
    if (!seasonId || !seasonNumber || !/^\d+$/.test(seasonNumber)) {
      return json(
        { error: 'seasonId and seasonNumber are required' },
        { status: 400 }
      )
    }
    const season = Number(seasonNumber)
    return cached(
      request,
      ctx,
      async () => json(await getSeasonEpisodes(seasonId, String(season))),
      apiKey(url, { seasonId, seasonNumber: season })
    )
  }

  if (pathname === '/api/hero-extras') {
    const id = q.get('id')
    const type = isTv(q.get('type')) ? 'tv' : 'movie'
    if (!id || !/^\d+$/.test(id)) {
      return json({ error: 'invalid id' }, { status: 400 })
    }
    return cached(
      request,
      ctx,
      async () => {
        try {
          const { trailerKey, logoPath } = await getHeroExtras(type, id)
          return json({ trailerKey, logoPath })
        } catch {
          // Enrichment is non-critical — a slide works without a trailer or
          // logo. Not cached: a transient miss must not pin an empty result
          // for 8h.
          return Response.json({ trailerKey: null, logoPath: null })
        }
      },
      apiKey(url, { id, type })
    )
  }

  // Powers the tail fallback shell. Same payload shape the prerendered detail
  // pages are built from, so the client renders identical components.
  const media = pathname.match(/^\/api\/media\/(movie|tv)\/(\d+)$/)
  if (media) {
    const [, type, id] = media
    return mediaPayload(request, ctx, url.origin, type, id)
  }

  // Powers the collection fallback shell.
  const collection = pathname.match(/^\/api\/collection\/(\d+)$/)
  if (collection) {
    const [, id] = collection
    return cached(
      request,
      ctx,
      async () => {
        const data = await loadCollection(id)
        if (!data?.id) return json({ error: 'not found' }, { status: 404 })
        return json(data)
      },
      apiKey(url, {})
    )
  }

  return json({ error: 'not found' }, { status: 404 })
}

/**
 * Metadata for a tail id, shaped like what the prerendered page's
 * `generateMetadata` would have produced — so an unfurler cannot tell the
 * difference between a prerendered detail page and a fallback one.
 */
function buildMeta(type, id, details, siteUrl) {
  const title = details.title || details.name || 'Reely'
  const year = (details.release_date || details.first_air_date || '').slice(
    0,
    4
  )
  const kind = type === 'tv' ? 'series' : 'movie'
  // The SAME builders the prerendered detail pages use, so a tail id and a
  // baked one read identically — see lib/seo-title.ts, lib/seo-description.ts.
  const heading = mediaHeading({ title, year, kind })
  const docHeading = mediaDocHeading({ title, year, kind, trailer: false })
  const description = mediaDescription({
    title,
    year,
    kind,
    genres: details.genres?.map((genre) => genre.name),
    overview: details.overview,
  })
  const share = getMediaShareImage(details.backdrop_path, details.poster_path)
  const canonical = `${siteUrl}/${type === 'tv' ? 'tv-shows' : 'movies'}/${id}`

  // The body copy. Everything in it comes out of the payload already fetched
  // above — see lib/seo-facts.ts for why a tail page needs more than an <h1>.
  const detail = mediaFacts(type, details)

  return {
    heading,
    docHeading,
    description,
    image: share?.url ?? null,
    imageWidth: share?.width ?? null,
    imageHeight: share?.height ?? null,
    canonical,
    title,
    detail,
    links: detail.links,
  }
}

function metaTags(
  {
    heading,
    description,
    image,
    imageWidth,
    imageHeight,
    canonical,
    robots,
    detail,
  },
  ogType
) {
  const tags = [
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<link rel="canonical" href="${escapeHtml(canonical)}">`,
    // These pages are as real as the prerendered ones — the build simply ran
    // out of room to bake them. The shell they are assembled from carries
    // `noindex, nofollow` for its own bare URL, which build-worker.mjs strips
    // out of the template precisely so this line can state the truth.
    `<meta name="robots" content="${robots ?? 'index, follow'}">`,
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:title" content="${escapeHtml(heading)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(canonical)}">`,
    // The same site-wide fields lib/page-metadata.ts gives prerendered pages.
    `<meta property="og:site_name" content="${escapeHtml(siteConfig.openGraph.siteName)}">`,
    `<meta property="og:locale" content="${escapeHtml(siteConfig.openGraph.locale)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:site" content="${escapeHtml(siteConfig.twitter.site)}">`,
    `<meta name="twitter:title" content="${escapeHtml(heading)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
  ]
  const shareImage = shareImageOf(image, canonical)
  tags.push(`<meta property="og:image" content="${escapeHtml(shareImage)}">`)
  tags.push(`<meta name="twitter:image" content="${escapeHtml(shareImage)}">`)
  tags.push(`<meta property="og:image:alt" content="${escapeHtml(heading)}">`)
  // Prerendered pages get this from their image objects' `alt`.
  tags.push(`<meta name="twitter:image:alt" content="${escapeHtml(heading)}">`)
  // What Next emits for openGraph.releaseDate on a prerendered title page.
  if (detail?.released) {
    tags.push(
      `<meta property="video:release_date" content="${escapeHtml(detail.released)}">`
    )
  }
  // Set only where the size is known exactly: the composed mosaic, and a
  // title's share image (lib/media.ts getMediaShareImage). Stating it lets an
  // unfurler lay the card out before the image lands — stating it wrongly
  // would be worse than silence.
  if (image && imageWidth && imageHeight) {
    tags.push(`<meta property="og:image:width" content="${imageWidth}">`)
    tags.push(`<meta property="og:image:height" content="${imageHeight}">`)
  }
  return tags.join('')
}

const siteUrlOf = (url) => process.env.NEXT_PUBLIC_BASE_URL || url.origin

/** One image as a data URI for the share card, or null if it would not load. */
async function imageDataUri(src) {
  const response = await fetch(src)
  if (!response.ok) return null
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:image/jpeg;base64,${btoa(binary)}`
}

/**
 * The share card, for wsrv to rasterise (lib/og/mosaic.ts). Runs once per card:
 * wsrv caches what it renders, so a repeat unfurl never reaches this Worker.
 * Six subrequests at most, all to wsrv's cache.
 */
async function handleOgCard(url) {
  const card = parseMosaicCard(url.searchParams)
  if (!card) return new Response('Bad card', { status: 400 })
  const [wallpaper, ...posters] = await Promise.all([
    imageDataUri(mosaicWallpaperUrl(card.posters[0])),
    ...card.posters.map((path) => imageDataUri(mosaicPosterUrl(path))),
  ])
  return new Response(mosaicSvg(card, wallpaper, posters), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; img-src data:",
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/**
 * The finished card, as the JPG og:image names (lib/og/mosaic.ts). One
 * subrequest, streamed through, then this colo's cache; keyed by the parsed card
 * so a made-up parameter cannot mint a new entry. With the renderer down the
 * unfurl gets the first poster, and a redirect is never cached.
 */
async function handleOgCardImage(request, ctx, url) {
  const card = parseMosaicCard(url.searchParams)
  if (!card) return new Response('Bad card', { status: 400 })
  const siteUrl = siteUrlOf(url)
  return cached(
    request,
    ctx,
    async () => {
      const drawn = await fetch(mosaicRenderUrl(card, siteUrl)).catch(
        () => null
      )
      const type = drawn?.headers.get('Content-Type') ?? ''
      if (!drawn?.ok || !type.startsWith('image/')) {
        return Response.redirect(
          getMediaCrawlerImageUrl(null, card.posters[0]),
          302
        )
      }
      return new Response(drawn.body, {
        headers: {
          'Content-Type': type,
          'Cache-Control': 'public, max-age=86400, s-maxage=604800',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    },
    mosaicUrl(card, siteUrl)
  )
}

/** The build's own 404 page, so a made-up id gets a cheap, honest answer. */
async function notFoundAsset(env, url) {
  const notFound = await env.ASSETS.fetch(new URL('/404.html', url.origin))
  return new Response(notFound.body, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}

/** The community pages, and the exported shell each one is drawn into. */
const COMMUNITY_SHELLS = [
  [LIST_PATH, SHELL_LIST],
  [PROFILE_PATH, SHELL_PROFILE],
  [LISTS_PATH, SHELL_LISTS],
]

/**
 * What a visitor to a community page gets when the database read behind it
 * fails: the page's own shell, which asks the API again and offers a retry.
 * They used to get a line of JSON. Null for every other path.
 */
async function failedPage(pathname, env, url) {
  const shell = COMMUNITY_SHELLS.find(([path]) => path.test(pathname))?.[1]
  if (!shell) return null
  const page = await env.ASSETS.fetch(new URL(shell, url.origin))
  return new Response(page.body, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': '120',
    },
  })
}

/**
 * The two dynamic blocks a shell needs, shared by both render paths below so
 * they cannot drift into producing different HTML.
 */
// `jsonLd` may be one object or several. Several are emitted as a single
// top-level array in one script, which is what schema.org and Google's parser
// both take — and one script is one HTMLRewriter append instead of N.
const headBlock = (meta, ogType, jsonLd) =>
  `${preloadLink(meta.preload)}${heroImageLinks(meta.heroArt)}${heroBackingStyle(meta.heroArt)}${metaTags(meta, ogType)}<script type="application/ld+json">${jsonLdText(jsonLd)}</script>${meta.payload ?? ''}`

/**
 * Start the shell's data request from the HTML, not from hydration.
 *
 * A tail page paints nothing real until the shell fetches its payload, and it
 * only asks once the JS has downloaded and hydrated: three round trips in
 * series. Mobile LCP on Worker-served /movies/<id> was 3.6s at p75 against
 * 1.06s on a prerendered one (PostHog $web_vitals, 2026-11-09), which is what
 * held Search Console's whole mobile group at "LCP longer than 2.5s". A preload
 * runs the request alongside the JS download. `crossorigin="anonymous"` is what
 * a plain `fetch(path)` sends (mode cors, same-origin credentials); without it
 * the browser downloads the payload twice. tests/fallback-preload.test.ts
 */
const preloadLink = (path) =>
  path
    ? `<link rel="preload" as="fetch" href="${escapeHtml(path)}" crossorigin="anonymous">`
    : ''

/**
 * Start the hero's backdrop download from the HTML, not from hydration.
 *
 * The shell mounts the hero <img> only after the JS has booted and the payload
 * has arrived, so on a phone the picture's request began 2-4s into the load and
 * the page read as black until then. These are the links a prerendered detail
 * page gets from preloadHeroImage, built by the same lib/hero-preload.ts, so
 * the preload and the <img> offer one srcset and the browser fetches once.
 * tests/fallback-preload.test.ts
 */
const heroImageLinks = (art) =>
  [...heroPreloads(art), ...logoPreload(art?.logoPath)]
    .map(({ href, imageSrcSet, imageSizes, media }) => {
      const mediaAttr = media ? ` media="${escapeHtml(media)}"` : ''
      return `<link rel="preload" as="image" href="${escapeHtml(href)}" imagesrcset="${escapeHtml(imageSrcSet)}" imagesizes="${escapeHtml(imageSizes)}" fetchpriority="high"${mediaAttr}>`
    })
    .join('')

/**
 * Paint the skeleton's backing layer with the title's own backdrop.
 *
 * Head only, never <body> (the #418 lesson on SEO_BLOCK). The Worker's head
 * links and scripts survive hydration, so this rule does too: the skeleton
 * keeps the picture until the real hero replaces it, and with no art there is
 * no rule and the skeleton keeps its slate. tests/fallback-preload.test.ts
 */
const heroBackingStyle = (art) => {
  const css = heroBackingCss(art)
  return css ? `<style>${css}</style>` : ''
}

/**
 * The trail a prerendered detail page publishes, for the tail pages too.
 *
 * `app/movies/[id]/(movie-details)/page.tsx` emits exactly this next to its
 * Movie/TVSeries block, and a tail page emitted none — so the two described the
 * same kind of thing with different completeness, and only the baked half was
 * eligible for the breadcrumb trail Google shows under a result. Built from
 * strings this handler already has: no payload field, no request, no CPU worth
 * measuring.
 */
const breadcrumbJsonLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: item.name,
    item: item.url,
  })),
})

// A crawler that does not execute JS still gets the title and synopsis.
//
// This used to be `<div hidden>`, which is `display: none` — and a crawler
// treats display:none text as absent. Bing's SEO report duly listed tail pages
// under "The <h1> tag is missing": only the three whose client render it never
// waited for, because on every other one it found the h1 the React app paints.
// A block that exists FOR the crawler that runs no JS cannot be invisible to
// exactly that crawler.
//
// Clipped instead of hidden, so it counts. `aria-hidden` because the block
// survives hydration outside React's root and a screen reader would otherwise
// hear the title and synopsis twice, once from here and once from the real page.
//
// An <article>, NEVER a <div>. It is the first child of <body>, and the shell's
// own first child is Next's `<div hidden>`. React 19 hydrating a body singleton
// skips a node whose TAG differs from the one it expects, but claims one whose
// tag matches: a div here was taken for Next's div, its contents mismatched,
// and every tail page threw React #418 and re-rendered from scratch — deleting
// this block, so Google's render saw nothing but the loading skeleton and
// filed ~600 tail pages as duplicates of each other. tests/fallback-seo-block.test.ts
const SEO_BLOCK_STYLE =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0'
// A shell with its own <h1> on screen (the /lists directory, a tail title)
// gets an <h2> here: two <h1>s with the same text is a duplicate-heading report.
const seoHeadingTag = (meta) => (meta.shellHasH1 ? 'h2' : 'h1')
const seoBlock = (meta) =>
  `<article aria-hidden="true" style="${SEO_BLOCK_STYLE}" data-fallback-seo><${seoHeadingTag(meta)}>${escapeHtml(meta.heading)}</${seoHeadingTag(meta)}>${leadParagraph(meta)}${detailBlock(meta.detail, meta.title)}${episodeBlock(meta.episodes)}${linkBlock(meta.links)}${relatedBlock(meta.detail)}</article>`

/** Other titles, so no tail page is an island — see slimSummary. */
const relatedBlock = (detail) =>
  detail?.related?.length
    ? `<h2>More like this</h2>${linkBlock(detail.related)}`
    : ''

/** The opening season by name: the page's own list needs scripts to exist. */
const episodeBlock = (lines) =>
  lines?.length
    ? `<h2>Season ${OPENING_SEASON} episodes</h2><ul>${lines
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join('')}</ul>`
    : ''

/** Who is in it: the page's title promises a cast, so the HTML has to hold one. */
const castBlock = (title, cast) =>
  cast?.length
    ? `<h2>${escapeHtml(castHeading(title))}</h2><ul>${cast
        .map(({ id, text }) =>
          PERSON_PAGES.has(id)
            ? `<li><a href="/person/${id}">${escapeHtml(text)}</a></li>`
            : `<li>${escapeHtml(text)}</li>`
        )
        .join('')}</ul>`
    : ''

/**
 * The description, unless the block below is about to print the whole synopsis
 * it was cut from — two paragraphs where the first is a truncation of the
 * second is not more content, it is the same content twice.
 */
const leadParagraph = (meta) =>
  meta.detail?.overview ? '' : `<p>${escapeHtml(meta.description)}</p>`

/**
 * The body of a tail detail page, for the crawler that runs no JS.
 *
 * Without this the only thing in the document was the heading and the 158-
 * character meta description, and every one of the ~13,900 tail ids carried
 * the same nav and footer around it. Search Console read that the way it
 * looks: 112 pages filed as Soft 404, 6,961 as "Duplicate without
 * user-selected canonical", 10,203 as "Crawled - currently not indexed".
 *
 * The facts come free with the payload the page already fetched, so the whole
 * cost of this is the string building — see lib/seo-facts.ts.
 */
const detailBlock = (detail, title) => {
  if (!detail) return ''
  const facts = detail.facts
    .map(
      (fact) =>
        `<dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd>`
    )
    .join('')
  return [
    detail.tagline ? `<p>${escapeHtml(detail.tagline)}</p>` : '',
    detail.intro ? `<p>${escapeHtml(detail.intro)}</p>` : '',
    detail.answer ? `<p>${escapeHtml(detail.answer)}</p>` : '',
    detail.overview ? `<p>${escapeHtml(detail.overview)}</p>` : '',
    facts ? `<dl>${facts}</dl>` : '',
    castBlock(title, detail.cast),
  ].join('')
}

/**
 * The directory's own links, for a crawler that never runs the fetch.
 *
 * `/lists` indexes rows written after the build, so without this the only thing
 * a crawler can see on it is a heading — and every published list stays
 * unreachable except by someone pasting the URL. Real anchors, in the document,
 * on the first byte.
 */
const linkBlock = (links) =>
  Array.isArray(links) && links.length > 0
    ? `<ul>${links
        .map(
          (link) =>
            `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.text)}</a></li>`
        )
        .join('')}</ul>`
    : ''

/**
 * The shells, pre-split at build time by scripts/build-worker.mjs, or null on a
 * worker-only rebuild with no export in out/ (then serveShell runs instead).
 */
const SHELL_TEMPLATES =
  typeof __SHELL_TEMPLATES__ === 'object' ? __SHELL_TEMPLATES__ : null

const encoder = new TextEncoder()

/**
 * The static chunks of a shell as bytes, encoded once per isolate.
 *
 * Lazily, per shell: a media fallback isolate should not pay to encode the
 * collection shell, and vice versa. Encoding 55 KB is cheap but it is not free,
 * and this is the path whose whole point is being cheap.
 */
const encodedShells = new Map()
function encodedShell(route) {
  const cached = encodedShells.get(route)
  if (cached) return cached

  const parts = SHELL_TEMPLATES?.[route]
  if (!parts) return null

  const encoded = {
    beforeTitle: encoder.encode(parts.beforeTitle),
    afterTitle: encoder.encode(parts.afterTitle),
    afterHead: encoder.encode(parts.afterHead),
    slots: parts.slots,
    body: parts.body.map((chunk) => encoder.encode(chunk)),
  }
  encodedShells.set(route, encoded)
  return encoded
}

/**
 * The `<title>` for a decorated shell, written the same way by both render
 * paths below.
 *
 * Detail pages carry a `docHeading` — the name plus the search modifiers people
 * actually type (lib/seo-title.ts). A list, a profile or a franchise shell has
 * only its heading, and falls back to it.
 */
const shellTitle = (meta) => docTitle(meta.docHeading || meta.heading)

/** One slot of a shell's loading screen, already escaped (lib/first-screen.ts). */
const firstScreenHtml = (meta, slot) => meta.firstScreen?.[slot] ?? ''

/**
 * Assemble a fallback page from the pre-split shell — the fast path.
 *
 * No HTML parse, no ASSETS subrequest: a few chunks queued onto a stream, the
 * long ones already-encoded bytes shared by every request this isolate serves,
 * so the only per-request encoding is the title, the meta block, the SEO block
 * and the words of the first screen. Returns null when the build did not inline
 * templates.
 */
function serveShellFromTemplate(shellPath, meta, ogType, jsonLd) {
  const parts = encodedShell(shellPath)
  if (!parts) return null

  const chunks = [
    parts.beforeTitle,
    encoder.encode(escapeHtml(shellTitle(meta))),
    parts.afterTitle,
    encoder.encode(headBlock(meta, ogType, jsonLd)),
    parts.afterHead,
    encoder.encode(seoBlock(meta)),
    parts.body[0],
  ]
  parts.slots.forEach((slot, i) => {
    chunks.push(encoder.encode(firstScreenHtml(meta, slot)))
    chunks.push(parts.body[i + 1])
  })

  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': HTML_CACHE_CONTROL,
      },
    }
  )
}

/**
 * Take an exported client shell out of the asset store and stream it through
 * HTMLRewriter, replacing its generic head with the real title, description, OG
 * and Twitter tags, JSON-LD, a crawler block, and the words of the first screen
 * where the shell has room for them (data-shell-text). Returns 200: these
 * are real pages, just ones the build did not have room to bake.
 *
 * The slow path, kept for worker-only rebuilds where no export was available to
 * split. Deploys always go through build:cf, so production takes the fast path —
 * but this must keep producing byte-identical HTML, because it is the reference
 * the fast path was derived from.
 */
async function serveShell(shellPath, meta, ogType, jsonLd, env, url) {
  const shell = await env.ASSETS.fetch(new URL(shellPath, url.origin))
  if (!shell.ok) {
    // The shell is part of the deploy; if it is missing the deploy is broken.
    // Fail loudly rather than serving a blank page.
    return new Response('fallback shell missing', { status: 500 })
  }

  const rewritten = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(shellTitle(meta))
      },
    })
    // Strip the shell's OWN metadata first. HTMLRewriter appends to <head>,
    // so without this the generic site-level tags survive AHEAD of the ones
    // injected below — and an unfurler reads the first occurrence, which
    // means every shared tail link showed "Reely — Movie & TV Show Tracker"
    // with the default OG image instead of the title. Verified against the
    // local Worker before and after.
    .on('meta[property^="og:"]', {
      element(el) {
        el.remove()
      },
    })
    .on('meta[name^="twitter:"]', {
      element(el) {
        el.remove()
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.remove()
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.remove()
      },
    })
    // Same reason as the canonical: the shell's own `noindex, nofollow` is for
    // the bare /media-fallback URL, not for the real detail page being built
    // out of it. headBlock's metaTags() appends `index, follow` after this.
    .on('meta[name="robots"]', {
      element(el) {
        el.remove()
      },
    })
    .on('head', {
      element(el) {
        el.append(headBlock(meta, ogType, jsonLd), { html: true })
      },
    })
    .on('body', {
      element(el) {
        el.prepend(seoBlock(meta), { html: true })
      },
    })
    .on('[data-shell-text]', {
      element(el) {
        const slot = el.getAttribute('data-shell-text')
        el.setInnerContent(firstScreenHtml(meta, slot), { html: true })
      },
    })
    .transform(shell)

  return new Response(rewritten.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': HTML_CACHE_CONTROL,
    },
  })
}

/**
 * Serve a detail id that was not prerendered.
 *
 * Fetch the id, take the exported client shell out of the asset store, and
 * stream it through HTMLRewriter injecting the real title, description, OG and
 * Twitter tags, JSON-LD, the loading screen's words (its title is the page's
 * <h1>) and a crawler block under an <h2>. Returns 200: these are
 * real pages, just ones the build did not have room to bake.
 */
async function handleDetailFallback(match, request, env, ctx, url) {
  const [, segment, id] = match
  const type = segment === 'tv-shows' ? 'tv' : 'movie'

  // Cache the SUMMARY, not the assembled page.
  //
  // 99% of the ids that reach this handler are requested exactly once, by
  // crawlers walking the TMDB id space (measured: 738 fallback invocations, 729
  // distinct ids, zero from a browser-shaped UA). Storing 55 KB of HTML per id
  // was therefore ~55x the write for the same 23% hit rate, and it evicted the
  // entries that do get reused. The summary is ~1 KB, so far more ids stay
  // resident, and a hit still skips what actually costs: the TMDB round trip.
  //
  // Assembling the page from the pre-split shell afterwards is a handful of
  // string concatenations, so it is cheaper to redo than to store.
  const inline = wantsInline(request)
  const summary = cachedJson(
    request,
    ctx,
    // The SUMMARY, not the full detail payload. This path only writes meta
    // tags; it used to pull `append_to_response=credits,similar,
    // recommendations,videos` whole (98KB for a movie) and read six fields out of
    // it. See services/media-summary.ts. The shell fetches the full payload
    // from /api/media/:id once it boots, which is where that cost belongs —
    // except for a crawler that renders or a search visitor, who get it
    // inlined: one invocation instead of two (lib/inline-payload.ts).
    () => loadSummary(type, id),
    `${url.origin}/__summary/${type}/${id}`
  )
  const [details, payload, season] = await Promise.all([
    summary,
    inline
      ? inlineScript(
          `/api/media/${type}/${id}`,
          mediaPayload(request, ctx, url.origin, type, id)
        )
      : '',
    // After the summary, which knows how long the season is. It still overlaps
    // the payload above, the slower of the two. Straight from TMDB, not through
    // `cached`: almost every id here is asked for once, so storing the answer
    // and reading it back as text was CPU spent for nobody.
    type === 'tv' &&
    (inline || readsHtmlOnly(request.headers.get('User-Agent')))
      ? summary.then((title) => getOpeningSeason(Number(id), title?.seasons))
      : null,
  ])

  if (!details) return notFoundAsset(env, url)

  const seasonScript =
    inline && season
      ? payloadScript(
          seasonPayloadPath(id, OPENING_SEASON),
          JSON.stringify(season)
        )
      : ''
  const base = buildMeta(type, id, details, siteUrlOf(url))
  const { detail } = base
  const meta = {
    ...base,
    // The loading screen's title is the page's visible <h1>, so the crawler
    // block's heading steps down to an <h2>.
    shellHasH1: true,
    firstScreen: firstScreen({
      ...details,
      title: base.title,
      tagline: detail.tagline,
      overview: detail.overview,
    }),
    episodes: episodeLines(season?.episodes),
    // The path app/media-fallback fetches, byte for byte. None when the
    // payload is inlined: the shell will not ask.
    preload: payload ? null : `/api/media/${type}/${id}`,
    payload: payload + seasonScript,
    heroArt: { ...details, logoPath: logoPathIn(payload) },
  }
  // The same entity the prerendered pages describe, from the same fields. A
  // Movie with a genre, a date, a runtime and a rating is a thing Google can
  // file; a Movie with a name and a URL looks like a template.
  const jsonLd = tailTitleJsonLd({
    type,
    id,
    name: meta.title,
    alternateNames: details.aka,
    canonical: meta.canonical,
    description: detail.overview || meta.description,
    image: getMediaCrawlerImageUrl(details.backdrop_path, details.poster_path),
    genres: details.genres?.map((genre) => genre.name),
    released: detail.released,
    countries: details.origin_country,
    status: details.status,
    lastAired: details.last_air_date,
    seasons: details.number_of_seasons,
    episodes: details.number_of_episodes,
    duration: detail.duration,
    originalLanguage: details.original_language,
    imdbId: details.imdb_id,
    cast: details.cast?.map((person) => person.name),
    // A series names its creators, a film its director, as the baked pages do.
    directors: type === 'movie' ? details.directors : undefined,
    creators: details.created_by?.map((person) => person.name),
  })
  const ogType = type === 'tv' ? 'video.tv_show' : 'video.movie'
  const siteUrl = siteUrlOf(url)
  const listPath = type === 'tv' ? '/tv-shows' : '/movies'
  const graph = [
    jsonLd,
    breadcrumbJsonLd([
      { name: 'Home', url: `${siteUrl}/` },
      { name: type === 'tv' ? 'TV Shows' : 'Movies', url: siteUrl + listPath },
      { name: meta.title, url: meta.canonical },
    ]),
  ]

  return (
    serveShellFromTemplate(SHELL_MEDIA, meta, ogType, graph) ??
    serveShell(SHELL_MEDIA, meta, ogType, graph, env, url)
  )
}

/**
 * The franchise twin of handleDetailFallback. The prerendered collection set is
 * derived from `belongs_to_collection` on prerendered movies, so the ids that
 * land here are exactly the ones a tail detail page links to.
 */
async function handleCollectionFallback(match, request, env, ctx, url) {
  const [, id] = match

  // Same shape as handleDetailFallback: cache the TMDB payload under its own
  // key, assemble the page fresh. See the note there.
  const collection = await cachedJson(
    request,
    ctx,
    () => loadCollection(id),
    `${url.origin}/__summary/collection/${id}`
  )

  if (!collection) return notFoundAsset(env, url)

  const siteUrl = siteUrlOf(url)
  const films = (collection.parts ?? [])
    .filter((film) => film?.id && film.title)
    .sort(byReleaseDate)
  const description = collectionDescription(
    collection.name,
    collection.overview
  )
  const share = getMediaShareImage(collection.backdrop_path, null)
  const payload = wantsInline(request)
    ? payloadScript(`/api/collection/${id}`, JSON.stringify(collection))
    : ''
  const meta = {
    heading: collection.name,
    docHeading: collectionDocHeading(collection.name),
    title: collection.name,
    description,
    image: share?.url ?? '',
    imageWidth: share?.width ?? null,
    imageHeight: share?.height ?? null,
    canonical: `${siteUrl}/collection/${id}`,
    // The path app/collection-fallback fetches, byte for byte. None when the
    // payload is inlined: the shell will not ask.
    preload: payload ? null : `/api/collection/${id}`,
    payload,
    // The page's own two paragraphs: what the franchise holds, then the whole
    // overview. The meta description alone was cut mid-sentence.
    detail: {
      intro: collectionIntro(collection.name, films),
      overview: collection.overview,
      facts: [],
    },
    // The films, as anchors in the first byte: without them a crawler that runs
    // no script sees a franchise page that names none of its films.
    links: [
      ...films.map((film) => ({
        href: `/movies/${film.id}`,
        text: mediaHeading({
          title: film.title,
          year: (film.release_date || '').slice(0, 4),
          kind: 'movie',
        }),
      })),
      { href: '/collections', text: 'All movie franchises' },
    ],
  }
  const page = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: meta.title,
    description: collection.overview || description,
    url: meta.canonical,
    ...(collection.backdrop_path
      ? { image: getMediaCrawlerImageUrl(collection.backdrop_path) }
      : {}),
  }
  const jsonLd = [
    page,
    breadcrumbJsonLd([
      { name: 'Home', url: `${siteUrl}/` },
      { name: 'Movie franchises', url: `${siteUrl}/collections` },
      { name: collection.name, url: meta.canonical },
    ]),
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: collection.name,
      url: meta.canonical,
      numberOfItems: films.length,
      itemListElement: films.map((film, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${siteUrl}/movies/${film.id}`,
        name: film.title,
      })),
    },
  ]

  return (
    serveShellFromTemplate(SHELL_COLLECTION, meta, 'website', jsonLd) ??
    serveShell(SHELL_COLLECTION, meta, 'website', jsonLd, env, url)
  )
}

/**
 * The titles a smart list currently resolves to, in the shape the page's
 * metadata expects. An empty array on any failure: a list whose filter TMDB
 * cannot answer right now is still a page, and it must not 500.
 */
async function resolveSmartList(query) {
  try {
    const { mediaType, params } = smartQuery(query)
    const discover = mediaType === 'tv' ? discoverSeries : discoverMovies
    const page = await discover(params, { page: 1 })
    return (page.results ?? []).slice(0, 20).map((result) => ({
      id: result.id,
      type: mediaType === 'tv' ? 'series' : 'movie',
      title: result.title || result.name || 'Untitled',
      poster_path: result.poster_path ?? null,
    }))
  } catch {
    return []
  }
}

/**
 * A published list at /l/<slug>.
 *
 * Deliberately NOT stored in `caches.default`: unpublishing has to take the page
 * down at once, and a cached copy would keep serving someone else's list for the
 * rest of its TTL. The read behind it is one indexed D1 lookup, which is I/O and
 * costs no CPU, so there is very little to cache anyway.
 */
async function handleListPage(match, env, url) {
  const [, slug] = match
  const db = env.DB
  if (!db) return notFoundAsset(env, url)

  const list = await loadPublicList(db, slug)
  if (!list) return notFoundAsset(env, url)

  const siteUrl = siteUrlOf(url)
  // A smart list holds a filter, not titles, so the ones to name in the unfurl
  // and the ItemList have to be fetched. One discover call — the same one the
  // browse pages make, through the same governed client — and only for a smart
  // list; an ordinary one still costs zero TMDB traffic.
  const items = list.smart_query
    ? await resolveSmartList(list.smart_query)
    : list.items
  const count = items.length
  const shelf = listShelf(count, list.owner)
  // The list's own posters, composed into one 1200x630 card by the image CDN —
  // see lib/og/mosaic.ts. A single portrait poster as og:image was the previous
  // behaviour and unfurled as a centre-cropped band of one poster; it stays as
  // the fallback for a list whose first titles have no artwork at all.
  const mosaic = mosaicUrl(
    {
      title: list.name,
      subtitle: shelf,
      posters: items.map((item) => item.poster_path),
    },
    siteUrl
  )
  const meta = {
    heading: list.name,
    title: list.name,
    description: listDescription(list.description, count, list.owner),
    image: mosaic || getMediaCrawlerImageUrl(null, items[0]?.poster_path) || '',
    imageWidth: mosaic ? OG_WIDTH : null,
    imageHeight: mosaic ? OG_HEIGHT : null,
    canonical: `${siteUrl}/l/${slug}`,
  }
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: list.name,
    description: meta.description,
    url: meta.canonical,
    numberOfItems: count,
    itemListElement: items.slice(0, 20).map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.title,
      url: `${siteUrl}/${item.type === 'series' ? 'tv-shows' : 'movies'}/${item.id}`,
    })),
  }

  return (
    serveShellFromTemplate(SHELL_LIST, meta, 'website', jsonLd) ??
    serveShell(SHELL_LIST, meta, 'website', jsonLd, env, url)
  )
}

/**
 * A public profile at /u/<handle>.
 *
 * Not stored in `caches.default`, for the same reason as the list page above:
 * unpublishing has to take the page down at once, and a cached copy would keep
 * serving somebody's library for the rest of its TTL. What it costs is three
 * indexed D1 reads, which is I/O and no CPU.
 */
async function handleProfilePage(match, env, url) {
  const [, handle] = match
  const db = env.DB
  if (!db) return notFoundAsset(env, url)

  const profile = await loadPublicProfile(db, handle, Date.now())
  if (!profile) return notFoundAsset(env, url)

  const siteUrl = siteUrlOf(url)
  const who = profile.name || profile.handle
  // The titles somebody rated highest, as the same composed card the lists use.
  // A profile whose owner has rated nothing keeps the avatar: a face is a
  // better unfurl than an empty shelf, and it is the only picture there is.
  const mosaic = mosaicUrl(
    {
      title: who,
      subtitle: `${profile.counts.finished} films, ${profile.counts.episodes} episodes, ${profile.counts.lists} lists on Reely`,
      posters: profile.topRated.map((title) => title.poster_path),
    },
    siteUrl
  )
  const meta = {
    // The heading is what becomes <title>, og:title and the crawlable <h1>
    // (see metaTags/seoBlock) — so it carries the site name here rather than
    // leaving a shared link reading as a bare personal name with no context.
    heading: `${who} on Reely`,
    description: profileDescription(profile.bio, profile.counts),
    image: mosaic || profile.picture || '',
    imageWidth: mosaic ? OG_WIDTH : null,
    imageHeight: mosaic ? OG_HEIGHT : null,
    canonical: `${siteUrl}/u/${profile.handle}`,
  }
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    dateCreated: new Date(profile.since).toISOString(),
    mainEntity: {
      '@type': 'Person',
      name: who,
      alternateName: profile.handle,
      description: profile.bio || undefined,
      image: profile.picture || undefined,
      url: meta.canonical,
    },
  }

  return (
    serveShellFromTemplate(SHELL_PROFILE, meta, 'profile', jsonLd) ??
    serveShell(SHELL_PROFILE, meta, 'profile', jsonLd, env, url)
  )
}

/**
 * The public directory at /lists.
 *
 * The one page on the site that is BOTH a real exported page and answered by
 * the Worker: `/lists` is in `run_worker_first`, so this runs instead of the
 * asset being served directly, and what it serves is that same asset with the
 * directory's links written into it. A crawler needs anchors in the first byte
 * — the rows here were written by people after the build, so nothing else can
 * put them there.
 *
 * Cached in `caches.default`, unlike /l/<slug> and /u/<handle>: nothing on this
 * page belongs to one person, and a list that appears ten minutes late in an
 * index is not the same problem as a page somebody unpublished still being up.
 */
async function handleListsDirectory(request, env, ctx, url) {
  const db = env.DB
  if (!db) return notFoundAsset(env, url)

  return cached(
    request,
    ctx,
    async () => {
      const directory = await loadDirectory(db, Date.now())
      const siteUrl = siteUrlOf(url)
      const lists = directory.lists
      const links = [
        ...lists.map((list) => ({
          href: `${siteUrl}/l/${list.slug}`,
          text: list.name,
        })),
        ...directory.people.map((person) => ({
          href: `${siteUrl}/u/${person.handle}`,
          text: `${person.name || person.handle} on Reely`,
        })),
      ]

      const meta = {
        heading: 'Lists and people on Reely',
        shellHasH1: true,
        // An empty directory is a thin page; it stays crawlable (follow) but
        // out of the index until somebody publishes a list.
        robots: lists.length ? undefined : 'noindex, follow',
        // Both branches land near the ~155 characters a SERP renders. The
        // empty one used to be 69, which is the length Bing calls too short.
        description: lists.length
          ? `${lists.length} film and TV lists published by people who keep their library on Reely, plus the public profiles behind them and what they are watching.`
          : 'Film and TV lists published by people who keep their library on Reely, plus the public profiles behind them. Nothing published yet — yours could be first.',
        // The newest list's posters, as the same composed card a single list
        // unfurls with — so the directory looks like what it indexes.
        image:
          mosaicUrl(
            {
              title: 'Lists on Reely',
              subtitle: 'Shelves people published, free to steal from',
              posters: lists.flatMap((list) => list.posters).slice(0, 5),
            },
            siteUrl
          ) || '',
        canonical: `${siteUrl}/lists`,
        links,
      }
      meta.imageWidth = meta.image ? OG_WIDTH : null
      meta.imageHeight = meta.image ? OG_HEIGHT : null

      const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: meta.heading,
        description: meta.description,
        url: meta.canonical,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: lists.length,
          itemListElement: lists.map((list, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: list.name,
            url: `${siteUrl}/l/${list.slug}`,
          })),
        },
      }

      return (
        serveShellFromTemplate(SHELL_LISTS, meta, 'website', jsonLd) ??
        (await serveShell(SHELL_LISTS, meta, 'website', jsonLd, env, url))
      )
    },
    `${url.origin}/lists`
  )
}

/**
 * POST /api/pro/ticket — mint one 90-second playback ticket for the private
 * player worker.
 *
 * This is the whole "only us" anchor. The private player verifies nothing but
 * this signature (shared PLAYBACK_TICKET_SECRET/TICKET_SECRET), so whoever can
 * get a ticket here can play — and nobody else:
 *
 *   - A session in THIS database is required, always. Sessions come from this
 *     site's Google OAuth and live in this D1; a fork of the open-source repo
 *     cannot create rows here, so a cloner's deployment can never mint tickets
 *     our player accepts.
 *   - Supporters always get one. Everyone else gets one free title a day, and
 *     nothing else: see lib/pro/ticket-access.ts, which decides all of it.
 */
async function handleProTicket(request, env, url, ctx) {
  let body
  try {
    body = await request.json()
  } catch {
    body = null
  }
  const type = body && isTv(body.type) ? 'tv' : 'movie'
  const id = Number(body?.id)
  if (!Number.isFinite(id) || id <= 0 || !body?.title) {
    return new Response(
      JSON.stringify({ success: false, error: 'Bad request' }),
      {
        status: 400,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    )
  }
  // Playback disabled following a copyright notice — see
  // config/blocked-titles.json.
  //
  // This check is the one that matters, and it has to live here rather than in
  // the UI. A ticket is a signed grant the private player accepts on its own;
  // anything that can POST this endpoint can play, with or without our page. A
  // client-side gate would hide the button and change nothing about what is
  // reachable, which is the difference between a removal and the appearance of
  // one.
  //
  // 451, not 403: the resource exists and the refusal is legal, which is
  // exactly what that status was defined for, and it makes the reason legible
  // in a log without anyone having to guess.
  const blocked = blockedTitleEntry(type, id)
  if (blocked) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Playback for this title has been disabled.',
        reason: 'copyright-notice',
        reportId: blocked.reportId,
      }),
      {
        status: 451,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  // The player cannot play anything while the relay is shut out (2026-11-13).
  // Refused here, before ticketDenial, so a free visitor's daily title is not
  // spent on a dead frame; the client hears 503 and plays the next server.
  // A title in our own library is the exception: tier 0 carries no relay hop,
  // so the ticket it costs is spendable. Refusing it while the provider
  // outage runs would lock visitors out of the one thing that works (and
  // blocked the test title through 2026-11-15).
  const relay = await relayHealthCached(ctx, env, url.origin)
  const inLibrary = await libraryHasCached(ctx, env, url.origin, {
    type,
    id,
  })
  if (!relay.up && !inLibrary) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Player temporarily unavailable',
        reason: 'relay-down',
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  // After the checks above: the free title is per title, and a request that
  // was never going to play must not spend it.
  const denial = await ticketDenial(env.DB, {
    bearer: bearerOf(request),
    cookie: sessionCookieOf(request),
    ip: request.headers.get('CF-Connecting-IP'),
    secret: env.PLAYBACK_TICKET_SECRET,
    media: `${type}:${id}`,
    now: Date.now(),
  })
  if (denial) {
    return new Response(
      JSON.stringify({ success: false, error: denial.error }),
      {
        status: denial.status,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  const season = Number(body.season)
  const episode = Number(body.episode)
  const start = Math.max(0, Number(body.start) || 0)
  const year = Number(body.year)

  const base = env.PLAYBACK_WORKER_URL?.trim().replace(/\/$/, '')
  const ticket = await signEntryTicket(env.PLAYBACK_TICKET_SECRET, {
    type,
    id,
    ...(type === 'tv' ? { season, episode } : {}),
  })
  if (!base || !ticket) {
    return new Response(
      JSON.stringify({ success: false, error: 'Playback not configured' }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      }
    )
  }

  // `o` tells the player which parent origin it may postMessage progress to —
  // and doubles as its embed allowlist check.
  const params = new URLSearchParams({
    type,
    id: String(id),
    t: ticket,
    o: url.origin,
    start: String(Math.floor(start)),
    title: String(body.title).slice(0, 120),
  })
  if (type === 'tv') {
    params.set('season', String(Number.isFinite(season) ? season : 1))
    params.set('episode', String(Number.isFinite(episode) ? episode : 1))
  }
  if (Number.isFinite(year) && year > 1900) params.set('year', String(year))
  // The IMDb id the detail page already had. The player's first subtitle
  // source is addressable by it alone, so without this the deepest catalog is
  // simply unreachable — it is not a nice-to-have.
  if (isImdbId(body.imdb)) {
    params.set('im', body.imdb)
  }
  // Playback prefs ride along so the player applies them on boot without a
  // round trip of its own. See lib/playback-prefs.ts for where they come from.
  for (const [name, value] of playerParams(body.playback)) {
    params.set(name, value)
  }

  return new Response(
    JSON.stringify({ success: true, url: `${base}/play?${params}` }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    }
  )
}

/**
 * POST /api/pro/trial/release — give a free visitor their daily Reely Player
 * title back when the provider turned out not to carry it.
 *
 * The browser asks after the player reported `no_stream`; the decision is
 * releaseTrial's (lib/pro/ticket-access.ts): the caller must hold this title's
 * live trial, and the player worker must confirm the provider has no stream.
 */
async function handleTrialRelease(request, env) {
  let body
  try {
    body = await request.json()
  } catch {
    body = null
  }
  const type = body && isTv(body.type) ? 'tv' : 'movie'
  const id = Number(body?.id)
  const noStore = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  }
  if (!Number.isFinite(id) || id <= 0) {
    return new Response(JSON.stringify({ released: false }), {
      status: 400,
      headers: noStore,
    })
  }
  const season = Number(body.season)
  const episode = Number(body.episode)
  const target = {
    type,
    id,
    ...(type === 'tv'
      ? {
          season: Number.isFinite(season) ? season : 1,
          episode: Number.isFinite(episode) ? episode : 1,
        }
      : {}),
  }
  const released = await releaseTrial(
    env.DB,
    {
      bearer: bearerOf(request),
      cookie: sessionCookieOf(request),
      ip: request.headers.get('CF-Connecting-IP'),
      secret: env.PLAYBACK_TICKET_SECRET,
      media: `${type}:${id}`,
      now: Date.now(),
    },
    () =>
      providerHasNoStream(
        env.PLAYBACK_WORKER_URL,
        env.PLAYBACK_TICKET_SECRET,
        target,
        // Through the service binding: the player is a workers.dev Worker on
        // this same account, which a plain fetch cannot reach (error 1042).
        env.PLAYER ? (input, init) => env.PLAYER.fetch(input, init) : undefined
      )
  )
  return new Response(JSON.stringify({ released }), {
    status: 200,
    headers: noStore,
  })
}

/**
 * The relay watchdog's tick. Five minutes is the shortest cadence Cloudflare
 * crons allow, and this one costs two `/health` fetches that no provider ever
 * sees - see lib/relay-watch.ts for why it is not `/selftest`.
 */
const RELAY_WATCH_CRON = '*/5 * * * *'

const worker = {
  /**
   * Two triggers, two jobs. The hourly one is the new-episode sweep; the
   * five-minute one is the relay watchdog. Both imports are lazy so their code
   * is evaluated only in the isolate that actually runs a cron tick, never in
   * one serving requests.
   */
  async scheduled(event, env, ctx) {
    copyEnv(env)
    if (!env.DB) return
    if (event.cron === RELAY_WATCH_CRON) {
      const { runRelayWatch } = await import('@/lib/relay-watch')
      ctx.waitUntil(
        runRelayWatch(env)
          .then((result) => console.log('relay-watch', JSON.stringify(result)))
          .catch((error) => console.error('relay-watch failed', String(error)))
      )
      // The free-plan budget alarm (lib/usage-watch.ts), on the :00 and :30
      // ticks. A Cloudflare cron fires on time; GitHub's "hourly" schedule ran
      // about once a day and missed the 2026-12-03 spike.
      const { isUsageTick, runUsageWatch } = await import('@/lib/usage-watch')
      if (isUsageTick(event.scheduledTime)) {
        ctx.waitUntil(
          runUsageWatch(env)
            .then((result) =>
              console.log('usage-watch', JSON.stringify(result))
            )
            .catch((error) =>
              console.error('usage-watch failed', String(error))
            )
        )
      }
      return
    }
    const { runSweep } = await import('@/lib/push/sweep')
    ctx.waitUntil(sweepPlayerTrials(env.DB, Date.now()))
    ctx.waitUntil(
      runSweep(env.DB, Date.now())
        .then((result) => console.log('sweep', JSON.stringify(result)))
        .catch((error) => console.error('sweep failed', String(error)))
    )
  },

  async fetch(request, env, ctx) {
    copyEnv(env)

    const url = new URL(request.url)
    const { pathname } = url

    // Before the method check below: every mutating account route is a POST,
    // and this dispatcher does its own per-path method table.
    if (pathname === '/api/pro/ticket' && request.method === 'POST') {
      return await handleProTicket(request, env, url, ctx)
    }
    if (pathname === '/api/pro/trial/release' && request.method === 'POST') {
      return await handleTrialRelease(request, env)
    }

    // Own-library mode — tier zero of the playback chain: media the site hosts
    // itself, catalogued in D1, before any provider is asked for anything.
    // All three shapes live before the GET/HEAD guard below, because the play
    // route is a POST, ingest is PUT/POST/DELETE, and the HLS route also
    // answers the Range preflight (OPTIONS) hls.js sends cross-origin.
    // lib/library/serve.ts holds every line of the logic.
    if (pathname === '/api/library/play' && request.method === 'POST') {
      return await handleLibraryPlay(request, env, url)
    }
    if (pathname.startsWith('/api/library/ingest')) {
      return await handleLibraryIngest(request, env, pathname)
    }
    if (pathname.startsWith('/api/library/hls/')) {
      return await handleLibraryHls(request, env, pathname)
    }

    // Same story for the party features: their writes are POSTs inside
    // handleApi, which the GET/HEAD guard below would never reach.
    if (
      request.method === 'POST' &&
      (pathname === '/api/match/room' ||
        pathname === '/api/match/swipe' ||
        pathname === '/api/together/room' ||
        pathname === '/api/together/beat' ||
        pathname === '/api/together/remote')
    ) {
      return await handleApi(pathname, url, request, ctx, env)
    }

    if (ownsPath(pathname)) {
      try {
        // Imported here, not at the top: esbuild keeps a module reached only
        // through `import()` behind a lazy initialiser, so the seventeen route
        // modules the router pulls in are evaluated in the isolates that serve
        // an account request and in no others. 96% of this Worker's traffic is
        // tail-id page fallbacks, and they used to pay that startup cost too.
        const { routeAccountApi } = await import('@/lib/api/account-router')
        const response = await routeAccountApi(pathname, request, env, ctx)
        if (response) return response
      } catch (error) {
        console.error('account route failed', String(error))
        // Not the `json` helper above: that one stamps the site's shared
        // Cache-Control on everything it returns, and a per-session failure must
        // never be storable by any cache.
        return new Response(
          JSON.stringify({ success: false, error: 'internal error' }),
          {
            status: 500,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'private, no-store',
            },
          }
        )
      }
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return json({ error: 'method not allowed' }, { status: 405 })
    }

    try {
      if (pathname === OG_CARD_PATH) {
        return await handleOgCard(url)
      }

      if (pathname === OG_CARD_IMAGE_PATH) {
        return await handleOgCardImage(request, ctx, url)
      }

      if (pathname.startsWith('/api/')) {
        return await handleApi(pathname, url, request, ctx, env)
      }

      const list = pathname.match(LIST_PATH)
      if (list) {
        return await handleListPage(list, env, url)
      }

      if (LISTS_PATH.test(pathname)) {
        return await handleListsDirectory(request, env, ctx, url)
      }

      const profile = pathname.match(PROFILE_PATH)
      if (profile) {
        return await handleProfilePage(profile, env, url)
      }

      const detail = pathname.match(DETAIL_PATH)
      if (detail) {
        return await handleDetailFallback(detail, request, env, ctx, url)
      }

      const collection = pathname.match(COLLECTION_PATH)
      if (collection) {
        return await handleCollectionFallback(
          collection,
          request,
          env,
          ctx,
          url
        )
      }

      // Anything else that reached the Worker has no asset behind it — assets
      // match first, so getting here means nothing in out/ answers this path.
      //
      // Serve the build's own 404 page rather than handing the request back to
      // ASSETS. With `not_found_handling: "none"` (which wrangler.jsonc has to
      // keep, or unmatched detail ids would get 404.html instead of reaching the
      // fallback renderer above), ASSETS answers an unmatched path with a bare
      // `404 Content-Length: 0` — so every mistyped or dead URL on the site
      // rendered as a blank white page. Same helper the tail-id paths already
      // use for a made-up id.
      return await notFoundAsset(env, url)
    } catch (error) {
      console.error(error)
      if (isUpstreamUnavailable(error)) {
        return new Response(JSON.stringify({ error: 'unavailable' }), {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '120',
            'Cache-Control': 'no-store',
          },
        })
      }
      return (
        (await failedPage(pathname, env, url)) ??
        json(
          { error: 'internal error' },
          // Without this the helper's own header let a browser keep the
          // failure for an hour.
          { status: 500, headers: { 'Cache-Control': 'no-store' } }
        )
      )
    }
  },
}

export default worker
