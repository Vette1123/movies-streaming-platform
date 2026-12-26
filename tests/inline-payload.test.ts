import { isChallenged } from '@/scripts/lib/challenge.mjs'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import SEARCH_REFERERS from '@/config/search-referers.json'
import {
  inlinesPayload,
  parseInlinePayload,
  payloadScript,
} from '@/lib/inline-payload'

// Googlebot rendered every tail page and then fetched /api/media for it: two
// Worker invocations per crawl, 120% of the free plan's daily cap on
// 2026-12-03. A rendering crawler now gets the payload in the page.
const GOOGLEBOT =
  'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.88 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const CLAUDEBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'

/** The element the browser would build from the Worker's script tag. */
function element(html: string) {
  const match = /data-path="([^"]+)">([\s\S]*)<\/script>$/.exec(html)!
  return {
    getAttribute: (name: string) => (name === 'data-path' ? match[1] : null),
    // The parser does not decode entities inside a script: text is verbatim.
    textContent: match[2],
  }
}

describe('inline tail payload', () => {
  it('inlines for crawlers that render, not for browsers or crawlers that do not', () => {
    expect(inlinesPayload(GOOGLEBOT, null)).toBe(true)
    expect(inlinesPayload(CHROME, null)).toBe(false)
    expect(inlinesPayload(CLAUDEBOT, null)).toBe(false)
    expect(inlinesPayload(null, null)).toBe(false)
  })

  // 2026-12-26: the WAF lets a search visitor into the page without a challenge,
  // so they hold no pass and the gated /api/media would put the check on screen.
  it('inlines for whoever the WAF lets in from a search result, nobody else', () => {
    for (const site of SEARCH_REFERERS) {
      const referer = `https${site}`
      expect(inlinesPayload(CHROME, referer)).toBe(true)
      expect(
        isChallenged({
          path: '/movies/12345',
          verifiedBot: false,
          ua: CHROME,
          referer,
        })
      ).toBe(false)
    }
    expect(inlinesPayload(CHROME, 'https://www.reely.space/')).toBe(false)
    expect(inlinesPayload(CHROME, 'https://evil.example/')).toBe(false)
  })

  it('round-trips a payload whose text could close the script tag', () => {
    const payload = {
      movieDetails: {
        id: 550,
        overview: 'a </script><script>alert(1)</script> b',
      },
    }
    const html = payloadScript('/api/media/movie/550', JSON.stringify(payload))
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(parseInlinePayload(element(html), '/api/media/movie/550')).toEqual(
      payload
    )
  })

  it('ignores a payload written for another path, or none at all', () => {
    const html = payloadScript('/api/media/movie/550', '{"id":550}')
    expect(parseInlinePayload(element(html), '/api/media/tv/550')).toBeNull()
    expect(parseInlinePayload(null, '/api/media/movie/550')).toBeNull()
  })

  it('is wired: the Worker writes it and the shell reads it first', () => {
    const worker = readFileSync('cloudflare/worker.js', 'utf8')
    expect(worker).toContain(
      "request.headers.get('User-Agent'),\n    request.headers.get('Referer')"
    )
    expect(worker).toContain(
      '<script type="application/ld+json">${jsonLdText(jsonLd)}</script>${meta.payload ?? \'\'}'
    )
    expect(readFileSync('app/media-fallback/page.tsx', 'utf8')).toContain(
      'readInlinePayload<Payload>(path) ?? getJson<Payload>(path)'
    )
    expect(worker).toContain(
      'payloadScript(`/api/collection/${id}`, JSON.stringify(collection))'
    )
    expect(readFileSync('app/collection-fallback/page.tsx', 'utf8')).toContain(
      'readInlinePayload<CollectionDetails>(path) ??'
    )
  })
})
