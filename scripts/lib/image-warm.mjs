// Warm wsrv.nl's cache for the images a page preloads.
//
// A wsrv URL is cached for a year once transformed, but the FIRST request for
// a new variant pays the transform: measured 2026-12-18, ten fresh `/original`
// backdrops at w1920 q65 took 741-1336 ms cold (`X-Cache-Status: MISS`)
// against ~200-350 ms warm; portrait 750x1250 crops took 722-1225 ms cold.
//
// Every 6h deploy rebuilds the homepage from trending/all/day, so a new hero
// arrives with cold URL variants exactly when the day's traffic starts hitting
// it. Fetching the URLs named by the homepage's image preloads once the deploy
// is live turns that first visitor's cold miss into a warm hit.
//
// Scope is the preload srcsets only (hero landscape, portrait crop, wordmark;
// ~20 URLs), never the ~600 lazy poster variants, so the warm-up stays small
// and polite to wsrv.nl.

import { mapLimit } from './indexnow.mjs'

export const WSRV_PREFIX = 'https://wsrv.nl/'
export const WARM_CONCURRENCY = 4
export const WARM_TIMEOUT_MS = 15_000
export const MAX_WARM_URLS = 40

const LINK = /<link\b[^>]*>/gi

/**
 * Read one attribute off a tag. HTML attribute names are case-insensitive
 * (`imageSrcSet` is how React serialises `imagesrcset`), so match with `i`.
 *
 * @param {string} tag
 * @param {string} name
 * @returns {string | null}
 */
function attr(tag, name) {
  const m = tag.match(
    new RegExp(
      `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      'i'
    )
  )
  if (!m) return null
  return m[1] ?? m[2] ?? m[3] ?? null
}

/**
 * The wsrv URLs named by a page's `<link rel="preload" as="image">` tags, in
 * document order, deduplicated. Handles `imagesrcset` (the home hero and its
 * portrait crop) and a plain `href` (a single-url preload). Other preloads
 * (fonts, scripts) and non-wsrv image hosts are left alone.
 *
 * @param {string} html
 * @param {{ max?: number }} [options]
 * @returns {string[]}
 */
export function preloadImageUrls(html, { max = MAX_WARM_URLS } = {}) {
  /** @type {string[]} */
  const urls = []
  const seen = new Set()
  for (const match of html.matchAll(LINK)) {
    const tag = match[0]
    const rel = (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/)
    if (!rel.includes('preload')) continue
    if ((attr(tag, 'as') ?? '').toLowerCase() !== 'image') continue
    const srcset = attr(tag, 'imagesrcset')
    const raw =
      srcset !== null
        ? srcset
            .split(',')
            .map((candidate) => candidate.trim().split(/\s+/)[0])
            .filter(Boolean)
        : [attr(tag, 'href')].filter(Boolean)
    for (const candidate of raw) {
      const url = candidate.replaceAll('&amp;', '&')
      if (!url.startsWith(WSRV_PREFIX)) continue
      if (seen.has(url)) continue
      seen.add(url)
      urls.push(url)
      if (urls.length >= max) return urls
    }
  }
  return urls
}

/**
 * Fetch every URL once, reading the body so wsrv resolves and caches the
 * transform. Bounded concurrency, a per-URL timeout, and failures are returned
 * rather than thrown: a warm-up must never be able to fail a deploy.
 *
 * @param {string[]} urls
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   concurrency?: number,
 *   timeoutMs?: number,
 *   onResult?: (result: {
 *     url: string,
 *     ok: boolean,
 *     status?: number,
 *     bytes?: number,
 *     error?: string,
 *   }) => void,
 * }} [options]
 * @returns {Promise<{
 *   total: number,
 *   ok: number,
 *   failed: { url: string, status?: number, error: string }[],
 *   bytes: number,
 *   elapsedMs: number,
 * }>}
 */
export async function warmImageUrls(
  urls,
  {
    fetchImpl = fetch,
    concurrency = WARM_CONCURRENCY,
    timeoutMs = WARM_TIMEOUT_MS,
    onResult,
  } = {}
) {
  const started = Date.now()
  let ok = 0
  let bytes = 0
  /** @type {{ url: string, status?: number, error: string }[]} */
  const failed = []
  await mapLimit(urls, Math.max(1, concurrency), async (url) => {
    try {
      const res = await fetchImpl(url, {
        headers: { Accept: 'image/webp,image/*;q=0.9,*/*;q=0.8' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      const body = await res.arrayBuffer()
      if (!res.ok) {
        failed.push({ url, status: res.status, error: `HTTP ${res.status}` })
        onResult?.({ url, ok: false, status: res.status })
        return
      }
      ok += 1
      bytes += body.byteLength
      onResult?.({ url, ok: true, status: res.status, bytes: body.byteLength })
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      failed.push({ url, error })
      onResult?.({ url, ok: false, error })
    }
  })
  return {
    total: urls.length,
    ok,
    failed,
    bytes,
    elapsedMs: Date.now() - started,
  }
}
