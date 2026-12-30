import { describe, expect, it } from 'vitest'

import {
  allRows,
  flatten,
  isScraper,
  rankTrackerQueries,
  seenNotClicked,
  strikingDistance,
} from '../scripts/lib/gsc-rank.mjs'

const rows = flatten([
  { keys: ['watch movies free'], clicks: 0, impressions: 15, position: 5.04 },
  { keys: ['reely movies'], clicks: 0, impressions: 65, position: 8.8 },
  { keys: ['reely'], clicks: 3, impressions: 15, position: 2.1 },
  { keys: ['tv series online'], clicks: 0, impressions: 4, position: 41.5 },
  {
    keys: ['-site:facebook.com "video downloader"'],
    clicks: 0,
    impressions: 13,
    position: 16.5,
  },
])

describe('gsc-rank', () => {
  it('drops operator queries as scrapers', () => {
    expect(isScraper('-site:facebook.com "x"')).toBe(true)
    expect(isScraper('intitle:downloader')).toBe(true)
    expect(isScraper('watch movies free')).toBe(false)
    expect(rows).toHaveLength(4)
  })

  it('keeps page 1-2 rows with impressions as striking distance, biggest first', () => {
    expect(strikingDistance(rows).map((r) => r.key)).toEqual([
      'reely movies',
      'watch movies free',
    ])
  })

  it('needs zero clicks and enough impressions for seen-not-clicked', () => {
    expect(seenNotClicked(rows).map((r) => r.key)).toEqual(['reely movies'])
    expect(rows[0].position).toBe(5)
  })

  // 2026-12-22: the API sorts by clicks, so the one 1,000-row page asked for
  // held every clicked row and hid the most-shown query on the site.
  it('reads every page, until a short one', async () => {
    const data = [1, 2, 3, 4, 5]
    const asked: number[] = []
    const page = async (startRow: number) => {
      asked.push(startRow)
      return data.slice(startRow, startRow + 2)
    }
    await expect(allRows(page, 2)).resolves.toEqual(data)
    expect(asked).toEqual([0, 2, 4])
  })

  // "ladies special": 366 impressions at position 10 from dozens of countries,
  // all desktop, no click. It read as the site's best opportunity.
  it('names a rank tracker, and never a query people make', () => {
    const from = (query: string, device: string, clicks = 0) =>
      Array.from({ length: 20 }, (_, i) => ({
        keys: [query, `c${i}`, device],
        clicks,
        impressions: 10,
      }))
    const trackers = rankTrackerQueries([
      ...from('ladies special', 'DESKTOP'),
      ...from('clicked', 'DESKTOP', 1),
      ...from('on phones too', 'DESKTOP'),
      { keys: ['on phones too', 'c1', 'MOBILE'], clicks: 0, impressions: 10 },
      { keys: ['one country', 'usa', 'DESKTOP'], clicks: 0, impressions: 900 },
    ])
    expect([...trackers]).toEqual(['ladies special'])
  })

  // 2026-12-23, social-media-downloader: one stray phone impression among 1,169
  // put a tracker's query back at the top of the list.
  it('still names a tracker with one stray phone impression', () => {
    const desktop = Array.from({ length: 20 }, (_, i) => ({
      keys: ['ladies special', `c${i}`, 'DESKTOP'],
      clicks: 0,
      impressions: 10,
    }))
    const stray = {
      keys: ['ladies special', 'c1', 'MOBILE'],
      clicks: 0,
      impressions: 1,
    }
    expect([...rankTrackerQueries([...desktop, stray])]).toEqual([
      'ladies special',
    ])
  })

  // 2026-12-29, social-media-downloader: one real click on a phone put 3,024
  // desktop bot impressions back on the list.
  it('judges clicks on desktop only, where the tracker is', () => {
    const desktop = Array.from({ length: 20 }, (_, i) => ({
      keys: ['ladies special', `c${i}`, 'DESKTOP'],
      clicks: 0,
      impressions: 20,
    }))
    const click = (device: string) => ({
      keys: ['ladies special', 'c1', device],
      clicks: 1,
      impressions: 2,
    })
    expect([...rankTrackerQueries([...desktop, click('MOBILE')])]).toEqual([
      'ladies special',
    ])
    expect([...rankTrackerQueries([...desktop, click('DESKTOP')])]).toEqual([])
  })
})
