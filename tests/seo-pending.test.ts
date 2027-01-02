import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  inspectAll,
  DAILY_PICKS,
  emptyLedger,
  isRequestable,
  picks,
  rankUrls,
  readInspection,
  readLedger,
  toInspect,
  writeLedger,
} from '../scripts/lib/seo-pending.mjs'

const today = '2026-11-23'
const U = (n: number) => `https://www.example.com/p/${n}`

describe('the ledger on disk', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'ledger-')), 'l.json')

  it('starts empty, comes back as written and leaves no part file', () => {
    expect(readLedger(file)).toEqual(emptyLedger())
    const ledger = {
      requested: { [U(2)]: today, [U(1)]: today },
      inspected: {},
    }
    writeLedger(file, ledger)
    expect(readLedger(file)).toEqual(ledger)
    expect(
      Object.keys(JSON.parse(readFileSync(file, 'utf8')).requested)
    ).toEqual([U(1), U(2)])
    expect(readdirSync(path.dirname(file))).toEqual(['l.json'])
  })

  // An unreadable ledger used to read as an empty one, and the next save wiped the history.
  it('refuses a damaged file instead of starting over', () => {
    writeFileSync(file, '{"requested": {"https://www.ex')
    expect(() => readLedger(file)).toThrow(/cannot be read/)
  })
})

describe('toInspect', () => {
  it('skips URLs inspected recently, and re-inspects stale ones', () => {
    const ledger = emptyLedger()
    ledger.inspected[U(1)] = {
      date: '2026-11-01',
      indexed: true,
      state: 'Submitted and indexed',
    }
    ledger.inspected[U(2)] = {
      date: '2026-10-01',
      indexed: true,
      state: 'Submitted and indexed',
    }
    ledger.inspected[U(3)] = {
      date: '2026-11-22',
      indexed: false,
      state: 'Discovered - currently not indexed',
    }
    ledger.inspected[U(4)] = {
      date: '2026-11-19',
      indexed: false,
      state: 'Discovered - currently not indexed',
    }
    expect(
      toInspect([U(1), U(2), U(3), U(4), U(5)], ledger, today, 10)
    ).toEqual([U(2), U(4), U(5)])
  })

  it('re-inspects a requested URL, so one Google has indexed since leaves the list', () => {
    const ledger = emptyLedger()
    ledger.requested[U(1)] = '2026-11-20'
    ledger.inspected[U(1)] = {
      date: '2026-11-20',
      indexed: false,
      state: 'URL is unknown to Google',
    }
    expect(toInspect([U(1)], ledger, today, 10)).toEqual([U(1)])
  })

  it('inspects requested URLs first, so a low-ranked one is reached inside the limit', () => {
    const ledger = emptyLedger()
    ledger.requested[U(4)] = '2026-11-15'
    ledger.requested[U(5)] = '2026-11-22'
    ledger.inspected[U(5)] = {
      date: '2026-11-22',
      indexed: false,
      state: 'URL is unknown to Google',
    }
    expect(toInspect([U(1), U(2), U(3), U(4), U(5)], ledger, today, 2)).toEqual(
      [U(4), U(1)]
    )
  })

  // Reely, 2026-12-31: the top pages come due every three days and filled every
  // run, so 24 rewritten franchise pages kept a verdict five weeks old.
  it('gives half the run to the longest-unchecked pages, however low they rank', () => {
    const ledger = emptyLedger()
    const pending = (date: string) => ({
      date,
      indexed: false,
      state: 'Crawled - currently not indexed',
    })
    for (const n of [1, 2, 3, 4]) ledger.inspected[U(n)] = pending('2026-11-20')
    ledger.inspected[U(8)] = pending('2026-10-20')
    ledger.inspected[U(9)] = pending('2026-10-19')
    const urls = [U(1), U(2), U(3), U(4), U(7), U(8), U(9)]
    // U(7) was never inspected: it goes before the top pages that are due again.
    expect(toInspect(urls, ledger, today, 4)).toEqual([U(9), U(8), U(7), U(1)])
  })

  it('honours the limit', () => {
    expect(toInspect([U(1), U(2), U(3)], emptyLedger(), today, 2)).toEqual([
      U(1),
      U(2),
    ])
  })
})

describe('picks', () => {
  it('offers only states a request can move, never twice in the cooldown, at most DAILY_PICKS', () => {
    const ledger = emptyLedger()
    const urls = Array.from({ length: 15 }, (_, i) => U(i))
    for (const url of urls) {
      ledger.inspected[url] = {
        date: today,
        indexed: false,
        state: 'Crawled - currently not indexed',
      }
    }
    ledger.inspected[U(0)].state = 'Page with redirect'
    ledger.requested[U(1)] = '2026-11-15'
    ledger.requested[U(2)] = '2026-11-01'
    const out = picks(urls, ledger, today).map((p: { url: string }) => p.url)
    expect(out).toHaveLength(DAILY_PICKS)
    expect(out).not.toContain(U(0))
    expect(out).not.toContain(U(1))
    expect(out[0]).toBe(U(2))
  })

  it('offers a page Google saw fail (5xx) first: it was crawlable, an outage dropped it', () => {
    const ledger = emptyLedger()
    const urls = Array.from({ length: 12 }, (_, i) => U(i))
    for (const url of urls) {
      ledger.inspected[url] = {
        date: today,
        indexed: false,
        state: 'Discovered - currently not indexed',
      }
    }
    ledger.inspected[U(11)].state = 'Server error (5xx)'
    const out = picks(urls, ledger, today).map((p: { url: string }) => p.url)
    expect(out[0]).toBe(U(11))
    expect(out).toHaveLength(DAILY_PICKS)
  })

  it('offers a page-level verdict from a crawl months old, after 5xx and before the rest', () => {
    // Reely, 2026-12-07: Dune: Part Three sat at "noindex" from an 2026-08-28 crawl of the old
    // shell; today the page serves index and a self-canonical.
    const ledger = emptyLedger()
    const urls = Array.from({ length: 12 }, (_, i) => U(i))
    for (const url of urls) {
      ledger.inspected[url] = {
        date: today,
        indexed: false,
        state: 'Discovered - currently not indexed',
      }
    }
    ledger.inspected[U(9)] = {
      date: today,
      indexed: false,
      state: 'Excluded by ‘noindex’ tag',
      crawled: '2026-08-28',
    }
    ledger.inspected[U(10)] = {
      date: today,
      indexed: false,
      state: 'Alternate page with proper canonical tag',
      crawled: today,
    }
    ledger.inspected[U(11)].state = 'Server error (5xx)'
    const out = picks(urls, ledger, today).map((p: { url: string }) => p.url)
    expect(out.slice(0, 2)).toEqual([U(11), U(9)])
    expect(out).not.toContain(U(10))
  })
})

describe('readInspection', () => {
  it('reads PASS as indexed and keeps the coverage state', () => {
    const json = {
      inspectionResult: {
        indexStatusResult: {
          verdict: 'PASS',
          coverageState: 'Submitted and indexed',
        },
      },
    }
    expect(readInspection(json)).toEqual({
      indexed: true,
      state: 'Submitted and indexed',
    })
    const crawled = {
      inspectionResult: {
        indexStatusResult: {
          coverageState: 'Excluded by ‘noindex’ tag',
          lastCrawlTime: '2026-08-28T08:55:27Z',
        },
      },
    }
    expect(readInspection(crawled).crawled).toBe('2026-08-28')
    expect(readInspection({})).toEqual({ indexed: false, state: 'unknown' })
  })

  it('treats unknown, discovered and crawled as requestable, a canonical elsewhere as not', () => {
    expect(isRequestable('URL is unknown to Google')).toBe(true)
    expect(isRequestable('Discovered - currently not indexed')).toBe(true)
    expect(isRequestable('Alternate page with proper canonical tag')).toBe(
      false
    )
  })

  it('treats any verdict as requestable once its crawl is older than STALE_CRAWL_DAYS', () => {
    const alt = 'Alternate page with proper canonical tag'
    expect(isRequestable(alt, '2026-09-09', today)).toBe(true)
    expect(isRequestable(alt, '2026-11-10', today)).toBe(false)
    expect(isRequestable(alt, undefined, today)).toBe(false)
  })
})

describe('rankUrls', () => {
  it('puts top-level pages first, then preferred prefixes, each in sitemap order', () => {
    const urls = [
      'https://www.example.com/collection/10',
      'https://www.example.com/movies/5',
      'https://www.example.com/',
      'https://www.example.com/person/1',
      'https://www.example.com/tv-shows/7',
      'https://www.example.com/movies',
    ]
    expect(rankUrls(urls, ['/movies/', '/tv-shows/'])).toEqual([
      'https://www.example.com/',
      'https://www.example.com/movies',
      'https://www.example.com/movies/5',
      'https://www.example.com/tv-shows/7',
      'https://www.example.com/collection/10',
      'https://www.example.com/person/1',
    ])
  })
})

describe('rankUrls with another engine’s impressions', () => {
  it('puts the most shown pages right after the sections and leaves the rest in place', () => {
    const urls = ['', '/movies/5', '/movies/6', '/tv-shows/7'].map(
      (path) => `https://www.example.com${path}`
    )
    const shown = new Map([
      [urls[2], 12],
      [urls[3], 226],
    ])
    expect(rankUrls(urls, ['/movies/', '/tv-shows/'], shown)).toEqual([
      urls[0],
      urls[3],
      urls[2],
      urls[1],
    ])
  })

  it('requests a new section page before the titles another engine shows, after a server error', () => {
    const section = 'https://www.example.com/collections'
    const titles = Array.from(
      { length: 30 },
      (_, i) => `https://www.example.com/movies/${i}`
    )
    const shown = new Map(titles.map((url, i) => [url, 30 - i]))
    const unknown = {
      date: today,
      indexed: false,
      state: 'URL is unknown to Google',
    }
    const ledger = {
      requested: {},
      inspected: {
        ...Object.fromEntries(
          [...titles, section].map((url) => [url, unknown])
        ),
        [titles[29]]: { ...unknown, state: 'Server error (5xx)' },
      },
    }
    const ranked = rankUrls([...titles, section], ['/movies/'], shown)
    expect(
      picks(ranked, ledger, today)
        .map((p: { url: string }) => p.url)
        .slice(0, 3)
    ).toEqual([titles[29], section, titles[0]])
  })
})

describe('inspectAll', () => {
  const urls = Array.from({ length: 30 }, (_, i) => `u${i}`)

  it('answers every URL, several at a time but never more than the limit', async () => {
    let open = 0
    let most = 0
    const { results, quotaReached, error } = await inspectAll(
      urls,
      async (url) => {
        most = Math.max(most, ++open)
        await new Promise((resolve) => setTimeout(resolve, 1))
        open--
        return { state: url }
      },
      4
    )
    expect(results.map(([url]) => url).toSorted()).toEqual(urls.toSorted())
    expect(most).toBe(4)
    expect([quotaReached, error]).toEqual([false, null])
  })

  // 2026-12-31: one 500 from Google ended a run of 200 after 29 seconds.
  it('skips a URL Google could not answer for, and carries on', async () => {
    const { results, quotaReached, error } = await inspectAll(
      urls,
      async (url) => (url === 'u3' ? undefined : { state: 'ok' }),
      2
    )
    expect(results).toHaveLength(29)
    expect([quotaReached, error]).toEqual([false, null])
  })

  it('stops at the quota and keeps what was already answered', async () => {
    let calls = 0
    const { results, quotaReached } = await inspectAll(
      urls,
      async () => (++calls > 5 ? null : { state: 'ok' }),
      2
    )
    expect(results).toHaveLength(5)
    expect(quotaReached).toBe(true)
    expect(calls).toBeLessThanOrEqual(7)
  })

  it('hands an error back with the answers, so they can be saved first', async () => {
    let calls = 0
    const { results, error } = await inspectAll(
      urls,
      async () => {
        if (++calls === 4) throw new Error('403')
        return { state: 'ok' }
      },
      1
    )
    expect(results).toHaveLength(3)
    expect(String(error)).toContain('403')
  })
})
