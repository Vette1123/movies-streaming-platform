import { describe, expect, it } from 'vitest'

import {
  demandIds,
  isListableFranchise,
  listableIds,
  SLICES,
} from '../scripts/lib/demand.mjs'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 31)
const popular = Array.from({ length: 700 }, (_, i) => i + 1)

describe('titles the sitemap never learned', () => {
  it('asks about every title a search engine already shows, whatever the day', () => {
    for (let day = 0; day < SLICES; day++)
      expect(
        demandIds({
          seen: new Set([901, 902]),
          popular: [],
          listed: [],
          now: now + day * DAY,
        })
      ).toEqual([901, 902])
  })

  it('reaches every popular title once a week, a seventh a day', () => {
    const days = Array.from({ length: SLICES }, (_, day) =>
      demandIds({ seen: [], popular, listed: [], now: now + day * DAY })
    )
    for (const ids of days) expect(ids).toHaveLength(100)
    expect(days.flat().toSorted((a, b) => a - b)).toEqual(popular)
  })

  it('leaves out what the ledger lists and what TMDB deleted', () => {
    const today = demandIds({ seen: [], popular, listed: [], now })
    const [listed, gone, ...rest] = today
    expect(
      demandIds({
        seen: [listed, gone, rest[0]],
        popular,
        listed: [listed],
        gone: [gone],
        now,
      }).toSorted((a, b) => a - b)
    ).toEqual(rest)
  })

  it('keeps titles with a page worth listing, and counts what failed', async () => {
    const rows: Record<number, object | null> = {
      1: { id: 1, overview: 'A synopsis.', poster_path: '/p.jpg' },
      2: { id: 2, overview: '', poster_path: '/p.jpg' },
      3: null,
    }
    const result = await listableIds([1, 2, 3, 4], async (id: number) => {
      if (!(id in rows)) throw new Error('timeout')
      return rows[id]
    })
    expect(result).toEqual({ ids: [1], failed: 1 })
  })

  it('lists a franchise for its films, none of them adult', async () => {
    const rows: Record<number, object | null> = {
      1: { id: 1, overview: '', parts: [{ id: 9, adult: false }] },
      2: { id: 2, overview: 'A saga.', poster_path: '/a.jpg', parts: [] },
      3: null,
      4: {
        id: 4,
        parts: [
          { id: 9, adult: false },
          { id: 10, adult: true },
        ],
      },
    }
    const result = await listableIds(
      [1, 2, 3, 4],
      async (id: number) => rows[id],
      isListableFranchise
    )
    expect(result).toEqual({ ids: [1], failed: 0 })
  })
})
