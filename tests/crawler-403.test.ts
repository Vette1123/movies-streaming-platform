import {
  isCrawlerFire,
  isSpoofedCrawlerUserAgent,
  isWafRefusedPath,
} from '@/scripts/lib/crawler-403.mjs'
import { describe, expect, it } from 'vitest'

/**
 * The crawler check is the health check's only five-alarm fire, so it has to
 * be right in both directions: too loose and every real refusal of Googlebot
 * is buried; too tight and a permanent red check gets ignored, which is worse
 * than no check at all.
 *
 * These are the two 403s that are the site working, not the site broken.
 */

const GOOGLEBOT =
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const APPLEBOT = 'Mozilla/5.0 (Applebot/0.1; +http://www.apple.com/go/applebot)'
const BINGBOT =
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'
const DUCKDUCKBOT = 'DuckDuckBot/1.0; (+http://duckduckgo.com/duckduckbot.html)'

// The exact User-Agent the /.env probes arrived with on 2026-10-20: a real
// mobile Chrome, with Googlebot's name bolted on the end.
const SPOOFED_GOOGLEBOT =
  'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const SPOOFED_APPLEBOT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)'

describe('isWafRefusedPath', () => {
  it('knows the paths the WAF refuses on purpose', () => {
    expect(isWafRefusedPath('/.env')).toBe(true)
    expect(isWafRefusedPath('/private/.env')).toBe(true)
    expect(isWafRefusedPath('/wp-login.php')).toBe(true)
    expect(isWafRefusedPath('/config/settings.ini')).toBe(false)
    expect(isWafRefusedPath('/movies/550')).toBe(false)
  })

  // 2026-12-04: meta-webindexer ran the client's /api/ calls while rendering,
  // against robots.txt. The WAF now refuses a verified crawler on any /api/
  // path outside the fallback-shell data and the machine-called prefixes.
  it('knows the /api/ paths a crawler is refused', () => {
    expect(isWafRefusedPath('/api/stream/health')).toBe(true)
    expect(isWafRefusedPath('/api/season-details?id=1')).toBe(true)
    expect(isWafRefusedPath('/api/media/movie/550')).toBe(false)
    expect(isWafRefusedPath('/api/profile/someone')).toBe(false)
    expect(isWafRefusedPath('/api/og/mosaic')).toBe(false)
    expect(isWafRefusedPath('/api/calendar/abc.ics')).toBe(false)
    expect(isWafRefusedPath('/api/library/ingest')).toBe(false)
  })
})

describe('isSpoofedCrawlerUserAgent', () => {
  it('does not call a real crawler a spoofer', () => {
    for (const ua of [GOOGLEBOT, APPLEBOT, BINGBOT, DUCKDUCKBOT]) {
      expect(isSpoofedCrawlerUserAgent(ua)).toBe(false)
    }
  })

  it('calls a browser wearing a crawler name a spoofer', () => {
    expect(isSpoofedCrawlerUserAgent(SPOOFED_GOOGLEBOT)).toBe(true)
    expect(isSpoofedCrawlerUserAgent(SPOOFED_APPLEBOT)).toBe(true)
  })
})

describe('isCrawlerFire', () => {
  it('counts a 403 on a real page for a real crawler', () => {
    expect(
      isCrawlerFire({
        userAgent: GOOGLEBOT,
        path: '/movies/550',
        status: 403,
      })
    ).toBe(true)
  })

  it('does not count the WAF refusing a probe path', () => {
    expect(
      isCrawlerFire({
        userAgent: SPOOFED_GOOGLEBOT,
        path: '/.env',
        status: 403,
      })
    ).toBe(false)
  })

  it('does not count a scraper wearing a crawler name', () => {
    expect(
      isCrawlerFire({
        userAgent: SPOOFED_GOOGLEBOT,
        path: '/movies/550',
        status: 403,
      })
    ).toBe(false)
  })

  it('always counts a 5xx — the site itself failed', () => {
    expect(
      isCrawlerFire({
        userAgent: GOOGLEBOT,
        path: '/movies/550',
        status: 500,
      })
    ).toBe(true)
    expect(
      isCrawlerFire({
        userAgent: SPOOFED_GOOGLEBOT,
        path: '/.env',
        status: 503,
      })
    ).toBe(true)
  })

  it('does not count a 404 — the correct answer to a dead URL', () => {
    expect(
      isCrawlerFire({
        userAgent: GOOGLEBOT,
        path: '/movies/999999999',
        status: 404,
      })
    ).toBe(false)
  })
})

// 2026-12-05: meta-webindexer took 13,433 Worker invocations in 24h and ignores
// Crawl-delay. config/crawler-throttle.json lets a share of its page requests
// through and refuses the rest; that 403 is the site working. robots.txt and
// the sitemaps are never throttled, so a 403 there is still a fire.
describe('throttled crawlers', () => {
  const META =
    'meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)'

  it('is not a fire when the throttled crawler is refused on a page', () => {
    expect(
      isCrawlerFire({ userAgent: META, path: '/movies/550', status: 403 })
    ).toBe(false)
    expect(
      isCrawlerFire({
        userAgent: META,
        path: '/movies/year/1998/__next.movies.year.$d$year.__PAGE__.txt',
        status: 403,
      })
    ).toBe(false)
  })

  it('still a fire on robots.txt and sitemaps, and for Googlebot', () => {
    expect(
      isCrawlerFire({ userAgent: META, path: '/robots.txt', status: 403 })
    ).toBe(true)
    expect(
      isCrawlerFire({
        userAgent: META,
        path: '/sitemaps/movies.xml',
        status: 403,
      })
    ).toBe(true)
    expect(
      isCrawlerFire({ userAgent: GOOGLEBOT, path: '/movies/550', status: 403 })
    ).toBe(true)
  })

  it('the WAF rule throttles the same list, and spares robots + sitemaps', async () => {
    const { CRAWLER_THROTTLE_EXPR } =
      await import('@/scripts/lib/crawler-throttle.mjs')
    expect(CRAWLER_THROTTLE_EXPR).toContain(
      '(http.user_agent contains "meta-webindexer")'
    )
    expect(CRAWLER_THROTTLE_EXPR).toContain(
      'hash_in_range(1, 100, cf.random_seed) gt 25'
    )
    expect(CRAWLER_THROTTLE_EXPR).toContain(
      'not starts_with(http.request.uri.path, "/robots.txt")'
    )
    expect(CRAWLER_THROTTLE_EXPR).toContain(
      'not starts_with(http.request.uri.path, "/sitemap")'
    )
    expect(CRAWLER_THROTTLE_EXPR).toContain(
      'http.request.uri.path contains "/__next."'
    )
  })
})

// 2026-12-04: Claude-SearchBot took 3,864 /api/media/ invocations in 24h, every
// id distinct, and fetched no page. config/crawler-no-api.json refuses it on
// every /api/ path (shell data included); that 403 is the site working.
describe('crawlers refused on /api/', () => {
  const CLAUDE_SEARCH =
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +searchbot@anthropic.com)'

  it('is not a fire when the named crawler is refused on /api/media', () => {
    expect(
      isCrawlerFire({
        userAgent: CLAUDE_SEARCH,
        path: '/api/media/movie/550',
        status: 403,
      })
    ).toBe(false)
  })

  it('still a fire on a page, and for Googlebot on the same API path', () => {
    expect(
      isCrawlerFire({
        userAgent: CLAUDE_SEARCH,
        path: '/movies/550',
        status: 403,
      })
    ).toBe(true)
    expect(
      isCrawlerFire({
        userAgent: GOOGLEBOT,
        path: '/api/media/movie/550',
        status: 403,
      })
    ).toBe(true)
  })

  it('the WAF rule names the same list as robots.txt', async () => {
    const { readFileSync } = await import('node:fs')
    const waf = readFileSync('scripts/cf-waf-setup.mjs', 'utf8')
    expect(waf).toContain('CRAWLER_NO_API_EXPR')
    expect(waf).toMatch(/or \(\$\{CRAWLER_NO_API_EXPR\}\)/)
  })
})
