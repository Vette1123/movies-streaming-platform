import { describe, expect, it } from 'vitest'

import {
  isListable,
  newReleaseUrls,
  PAGES,
  releaseWindow,
} from '../scripts/lib/new-releases.mjs'

const now = Date.UTC(2026, 11, 23)
const row = (id: number, over = {}) => ({
  id,
  overview: 'A synopsis.',
  poster_path: '/p.jpg',
  ...over,
})
const run = (
  get: (path: string, params: Record<string, unknown>) => Promise<unknown>,
  countries = ['TH']
) => newReleaseUrls({ countries, get, origin: 'https://x.test', now })

describe('new releases for the sitemap ledger', () => {
  it('asks each type by its own date field', () => {
    expect(releaseWindow('tv', now)).toEqual({
      'first_air_date.gte': '2026-10-24',
      'first_air_date.lte': '2027-01-22',
    })
    expect(Object.keys(releaseWindow('movie', now))[0]).toBe(
      'primary_release_date.gte'
    )
  })

  it('leaves out a title whose page would be empty', () => {
    expect(isListable(row(1))).toBe(true)
    expect(isListable(row(1, { overview: ' ' }))).toBe(false)
    expect(isListable(row(1, { poster_path: null }))).toBe(false)
    expect(isListable(row(1, { adult: true }))).toBe(false)
    expect(isListable(row(1, { softcore: true }))).toBe(false)
  })

  it('returns detail URLs under the right section, once each', async () => {
    const { urls, failed, asked } = await run(async (path) => ({
      total_pages: 1,
      results: path === 'discover/tv' ? [row(7), row(7)] : [row(9)],
    }))
    expect(urls.toSorted()).toEqual([
      'https://x.test/movies/9',
      'https://x.test/tv-shows/7',
    ])
    expect([failed, asked]).toEqual([0, 2])
  })

  it('stops at the page cap', async () => {
    let calls = 0
    await run(async () => {
      calls++
      return { total_pages: 500, results: [] }
    })
    expect(calls).toBe(PAGES * 2)
  })

  it('a failed list is counted and keeps the others', async () => {
    const { urls, failed, asked } = await run(
      async (_path, params) => {
        if (params.with_origin_country === 'CN') throw new Error('timeout')
        return { total_pages: 1, results: [row(3)] }
      },
      ['TH', 'CN']
    )
    expect(urls).toHaveLength(2)
    expect([failed, asked]).toEqual([2, 4])
  })
})
