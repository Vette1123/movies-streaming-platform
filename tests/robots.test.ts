import { describe, expect, it } from 'vitest'

import aiCrawlers from '@/config/ai-crawlers.json'
import blockedCrawlers from '@/config/blocked-crawlers.json'
import crawlerNoApi from '@/config/crawler-no-api.json'
import robots from '@/app/robots'

/**
 * Google's robots.txt precedence: the longest matching pattern wins, and on a
 * tie the less restrictive rule (Allow) wins. `*` matches any run of
 * characters, a trailing `$` anchors the end.
 */
const allowedFor = (userAgent: string, path: string) => {
  const rule = robots().rules
  const groups = Array.isArray(rule) ? rule : [rule]
  const group = groups.find((g) =>
    ([] as string[]).concat(g.userAgent ?? []).includes(userAgent)
  )
  if (!group) throw new Error(`no robots group for ${userAgent}`)

  const matches = (pattern: string) => {
    const anchored = pattern.endsWith('$')
    const body = (anchored ? pattern.slice(0, -1) : pattern)
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')
    return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path)
  }
  const longest = (patterns?: string | string[]) =>
    Math.max(
      -1,
      ...([] as string[])
        .concat(patterns ?? [])
        .filter(matches)
        .map((p) => p.length)
    )
  return longest(group.allow) >= longest(group.disallow)
}

describe('robots.txt', () => {
  // A tail page (/movies/<id> outside the prerendered set) is the exported
  // media-fallback shell. Hydration resets its head to the shell's own
  // metadata — canonical: the homepage — and useServedMetadata only puts the
  // real head back once the shell's data fetch returns. Googlebot's renderer
  // obeys robots.txt for subresources, so with `/api/` blocked that fetch never
  // happened, and ~15,000 tail pages were filed as "Alternative page with
  // proper canonical tag", user-declared canonical https://www.reely.space/.
  it.each([
    '/api/media/movie/16619',
    '/api/media/tv/71',
    '/api/collection/10',
    '/api/list/some-list',
    '/api/profile/someone',
  ])('lets Googlebot render the data a fallback shell fetches: %s', (path) => {
    expect(allowedFor('Googlebot', path)).toBe(true)
    expect(allowedFor('*', path)).toBe(true)
  })

  it.each([
    '/api/search?q=x',
    '/api/upcoming',
    '/media-fallback',
    '/watch-history',
    '/movies?page=2',
  ])('still keeps crawlers off %s', (path) => {
    expect(allowedFor('Googlebot', path)).toBe(false)
  })

  it('still allows the pages and the cache-busted icons', () => {
    expect(allowedFor('Googlebot', '/movies/16619')).toBe(true)
    expect(allowedFor('Googlebot', '/site.webmanifest?v=2')).toBe(true)
  })
})

/**
 * Being cited by an assistant is search traffic. On 2026-11-12 GPTBot, ClaudeBot
 * and meta-externalagent were refused in robots.txt AND blocked by the WAF, so
 * ChatGPT, Claude and Meta AI could not learn the site existed. Every wanted AI
 * crawler must reach a detail page, and none may be on the WAF's block list
 * (a substring match, so a blocked token inside a wanted one counts too).
 */
describe('AI crawlers', () => {
  const wanted = [...aiCrawlers.search, ...aiCrawlers.knowledge]
  const blocked = [
    ...blockedCrawlers.seoTools,
    ...blockedCrawlers.aiTraining,
    ...blockedCrawlers.noReferral,
  ]
  const groupFor = (userAgent: string) => {
    const rule = robots().rules
    const groups = Array.isArray(rule) ? rule : [rule]
    const named = groups.find((g) =>
      ([] as string[]).concat(g.userAgent ?? []).includes(userAgent)
    )
    return named ? userAgent : '*'
  }

  // 2026-11-20: Meta AI search fetches pages as meta-webindexer, not
  // meta-externalagent, and took a 403 on every Worker-rendered detail page.
  // 2026-12-04: the training crawlers were refused again; the search ones stay.
  it('lets Meta AI and Claude search cite the site', () => {
    expect(wanted).toEqual(
      expect.arrayContaining(['meta-webindexer', 'Claude-SearchBot'])
    )
  })

  it.each(wanted)('%s may crawl a detail page', (userAgent) => {
    expect(allowedFor(groupFor(userAgent), '/movies/16619')).toBe(true)
  })

  it.each(wanted)('%s is not on the WAF block list', (userAgent) => {
    const hit = blocked.filter((token) =>
      userAgent.toLowerCase().includes(token.toLowerCase())
    )
    expect(hit).toEqual([])
  })
})

/**
 * 2026-11-24: ShapBot (Parallel Web Systems' search-API crawler) took 8,574
 * requests in a day and 13 of its tail-page hits came back 503 while TMDB
 * backed off. It sends nobody back, so it is refused both ways.
 */
describe('refused crawlers', () => {
  it('refuses ShapBot in robots.txt and on the WAF block list', () => {
    expect(allowedFor('ShapBot', '/movies/16619')).toBe(false)
    expect(blockedCrawlers.aiTraining).toContain('ShapBot')
  })

  // 2026-12-04: Cloudflare mailed "Observability usage at 90% of the daily
  // limit". After Googlebot, the morning's largest callers were
  // meta-externalagent (7,230), ClaudeBot (~3,250), Barkrowler (986) and
  // ExaSearchBot (189), none of which sends a visitor.
  it.each(['meta-externalagent', 'ClaudeBot', 'Barkrowler', 'ExaSearchBot'])(
    'refuses %s in robots.txt and on the WAF block list',
    (userAgent) => {
      expect(allowedFor(userAgent, '/movies/16619')).toBe(false)
      const blocked = [
        ...blockedCrawlers.seoTools,
        ...blockedCrawlers.aiTraining,
      ]
      expect(blocked).toContain(userAgent)
    }
  )

  // 2026-12-31: the Worker went from 29,500 crawled pages a day to 64,000 in
  // three days. These three took ~19,600 of them and send no visitor.
  it.each(['SERankingBacklinksBot', 'KeenableBot', 'RiverBot'])(
    'refuses %s in robots.txt and on the WAF block list',
    (userAgent) => {
      expect(allowedFor(userAgent, '/movies/16619')).toBe(false)
      expect([
        ...blockedCrawlers.seoTools,
        ...blockedCrawlers.aiTraining,
      ]).toContain(userAgent)
    }
  )

  // 2027-01-01: about 8,000 and 1,700 Worker answers a day, and no visitor from either.
  it.each(['Epochal-Search', 'Reflectionbot'])(
    'refuses %s in robots.txt and on the WAF block list',
    (userAgent) => {
      expect(allowedFor(userAgent, '/movies/16619')).toBe(false)
      expect([
        ...blockedCrawlers.noReferral,
        ...blockedCrawlers.aiTraining,
      ]).toContain(userAgent)
    }
  )
})

// 2026-12-04: Claude-SearchBot called ~4,000 distinct /api/media/ ids a day and
// fetched no page. Pages stay open to it; /api/ does not, shell data included.
describe('crawlers refused on /api/', () => {
  it.each(crawlerNoApi.userAgents)('%s: pages yes, /api/media no', (ua) => {
    expect(allowedFor(ua, '/movies/16619')).toBe(true)
    expect(allowedFor(ua, '/api/media/movie/16619')).toBe(false)
  })

  it('Googlebot keeps the shell data', () => {
    expect(allowedFor('Googlebot', '/api/media/movie/16619')).toBe(true)
  })

  // The card's address carries a query and sits under /api/, both disallowed.
  it.each(['Googlebot', 'TwitterBot', 'facebookexternalhit', 'Bingbot', '*'])(
    '%s may fetch the picture of a shared list',
    (ua) => {
      expect(allowedFor(ua, '/api/og/card.jpg?t=Heist&s=4&p=%2Fa.jpg')).toBe(
        true
      )
      expect(allowedFor(ua, '/api/og/card?t=Heist&s=4&p=%2Fa.jpg')).toBe(false)
    }
  )
})

// Bing sends most search visitors. The delay was set for 48,000 URLs and the
// sitemap outgrew it: 14 days for one pass at 123,448 (2027-01-02). A number, not
// the live ledger: that grows daily by itself, and a deploy runs these tests.
it('lets Bing read a sitemap of 123,448 URLs within 12 days', () => {
  const rule = robots().rules
  const bing = (Array.isArray(rule) ? rule : [rule]).find((group) =>
    ([] as string[]).concat(group.userAgent ?? []).includes('Bingbot')
  )
  const days = (123_448 * (bing?.crawlDelay ?? 0)) / 86_400

  expect(days).toBeGreaterThan(0)
  expect(days).toBeLessThan(12)
})
