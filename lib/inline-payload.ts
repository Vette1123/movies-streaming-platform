// A tail page's data, written into the page for crawlers that run JS.
//
// Googlebot renders every tail page it crawls, and the render fetched
// /api/media/<type>/<id>: two Worker invocations per crawl. On 2026-12-03 that
// was ~35k of 119,719 invocations, 120% of the free plan's 100k/day. For the
// crawlers that render, the Worker inlines the payload it can already read from
// the same cache entry and the shell reads it instead of asking. Everyone else
// keeps the preload: the many crawlers that never run JS never pay for the
// payload, and a browser's second request is the cheap, cached one.
//
// Except a visitor from a search engine (config/search-referers.json). The WAF
// lets them into the page without the challenge, so they hold no pass, and
// /api/media is gated: asking for the data would put the check on the screen.
//
// A series page also carries its opening season, prerendered pages included.
// The list is a second gated request, and robots.txt keeps crawlers off it:
// until 2026-12-28 Google rendered every series page with no episodes, and 1 in
// 9 people on a series page got "Try again" where the episodes belong.
//
// That copy is JSON in a <script>, which only helps a reader that runs scripts.
// Bing runs ours on about 1% of the pages it fetches (2026-12-29), so the season
// is in the page as text too: episodeLines in lib/seo-facts.ts.
import SEARCH_REFERERS from '@/config/search-referers.json'

export const RENDERING_CRAWLER =
  /Googlebot|Claude-SearchBot|meta-webindexer|Applebot|OAI-SearchBot/

export const inlinesPayload = (
  userAgent: string | null | undefined,
  referer: string | null | undefined
) =>
  RENDERING_CRAWLER.test(userAgent ?? '') ||
  SEARCH_REFERERS.some((site) => (referer ?? '').includes(site))

/**
 * Search crawlers that index the HTML they are sent. They get the season as
 * text, and never a payload they would not run.
 */
const HTML_CRAWLER = /bingbot|DuckDuckBot|PerplexityBot/i

export const readsHtmlOnly = (userAgent: string | null | undefined) =>
  HTML_CRAWLER.test(userAgent ?? '')

/** The season a series page opens on (hooks/use-episode-handler.ts). */
export const OPENING_SEASON = '1'

/**
 * TMDB files a daily soap's whole run as season 1: 2,749 episodes made one page
 * 3.7MB, and its answer is megabytes the Worker would parse on a 10ms budget.
 * Past this the page asks the API, as every page used to.
 */
export const OPENING_SEASON_MAX = 100

/** Decided from the title's own details, before the season is asked for. */
export const carriesOpeningSeason = (
  seasons: { season_number: number; episode_count: number }[] | undefined
) => {
  const count =
    seasons?.find((season) => String(season.season_number) === OPENING_SEASON)
      ?.episode_count ?? 0
  return count > 0 && count <= OPENING_SEASON_MAX
}

/** Names one season's list in the page. A key, not a URL: nothing fetches it. */
export const seasonPayloadPath = (
  seriesId: number | string,
  season: number | string
) => `/api/season-details/${seriesId}/${season}`

/**
 * `json` is the response body of the API at `path`, verbatim. `<` only occurs inside JSON
 * strings, where \u003c means the same thing, so `</script>` in an overview
 * cannot close the tag. A prerendered page uses <InlinePayload> instead.
 */
export const payloadScript = (path: string, json: string) =>
  `<script type="application/json" data-path="${path}">${json.replace(/</g, '\\u003c')}</script>`

interface PayloadElement {
  getAttribute(name: string): string | null
  textContent: string | null
}

/** The inlined payload for `path`, or null to fetch it as before. */
export function parseInlinePayload<T>(
  element: PayloadElement | null,
  path: string
): T | null {
  if (!element || element.getAttribute('data-path') !== path) return null
  try {
    return JSON.parse(element.textContent ?? '') as T
  } catch {
    return null
  }
}

const kept = new Map<string, unknown>()

/**
 * What <InlinePayload> hands over. A <script> rendered by React would put the
 * data in the page twice: once as HTML, once in React's own stream.
 */
export const keepPayload = (path: string, data: unknown) => {
  // The build renders every page in one process: nothing may pile up there.
  if (typeof window !== 'undefined') kept.set(path, data)
}

export const readInlinePayload = <T>(path: string) =>
  (kept.get(path) as T | undefined) ??
  parseInlinePayload<T>(
    [...document.querySelectorAll('script[data-path]')].find(
      (script) => script.getAttribute('data-path') === path
    ) ?? null,
    path
  )
