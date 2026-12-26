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
import SEARCH_REFERERS from '@/config/search-referers.json'

export const RENDERING_CRAWLER =
  /Googlebot|Claude-SearchBot|meta-webindexer|Applebot|OAI-SearchBot/

export const PAYLOAD_SCRIPT_ID = 'reely-payload'

export const inlinesPayload = (
  userAgent: string | null | undefined,
  referer: string | null | undefined
) =>
  RENDERING_CRAWLER.test(userAgent ?? '') ||
  SEARCH_REFERERS.some((site) => (referer ?? '').includes(site))

/**
 * `json` is the response body of the API at `path`, verbatim. `<` only occurs inside JSON
 * strings, where \u003c means the same thing, so `</script>` in an overview
 * cannot close the tag.
 */
export const payloadScript = (path: string, json: string) =>
  `<script type="application/json" id="${PAYLOAD_SCRIPT_ID}" data-path="${path}">${json.replace(/</g, '\\u003c')}</script>`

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

export const readInlinePayload = <T>(path: string) =>
  parseInlinePayload<T>(document.getElementById(PAYLOAD_SCRIPT_ID), path)
