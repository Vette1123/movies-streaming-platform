import { beforeEach, describe, expect, it } from 'vitest'

import type { ImportRow } from '@/lib/import/parse'
import {
  combineTallies,
  destinationOf,
  importRows,
  MAX_ROWS,
  type Resolve,
} from '@/lib/import/run'
import { readStore, writeStore } from '@/hooks/use-local-storage'

const rowsOf = (n: number, rating: number | null = null): ImportRow[] =>
  Array.from({ length: n }, (_, i) => ({
    imdb: `tt${i + 1}`,
    title: `Film ${i + 1}`,
    year: 2000,
    rating,
    date: null,
  })) as ImportRow[]

const idOf = (row: ImportRow) => Number(row.imdb?.slice(2))

/** Finds everything, unless told not to. */
const answers =
  (
    over: {
      missing?: (row: ImportRow) => boolean
      down?: () => boolean
    } = {}
  ): Resolve =>
  async (batch) => {
    if (over.down?.()) return null
    return batch.flatMap((row, index) =>
      over.missing?.(row)
        ? []
        : [
            {
              index,
              id: idOf(row),
              type: 'movie' as const,
              title: row.title,
              poster_path: null,
              match: 'exact' as const,
            },
          ]
    )
  }

const quiet = () => {}

beforeEach(() => {
  writeStore('watchlist', [])
  writeStore('watchedItems', [])
  writeStore('reviews', [])
})

describe('importRows', () => {
  it('does not call a lookup that failed a title that does not exist', async () => {
    let call = 0
    const rows = rowsOf(50)
    const first = await importRows(
      rows,
      'watchlist',
      answers({
        down: () => ++call === 2,
        missing: (row) => idOf(row) === 1,
      }),
      quiet
    )
    expect(first).toMatchObject({ added: 29, unmatched: 1, failed: 20 })
    expect(first.left).toEqual(rows.slice(20, 40))

    // The retry asks only about those, and the page adds the two up.
    const second = await importRows(first.left, 'watchlist', answers(), quiet)
    expect(combineTallies(first, second)).toMatchObject({
      added: 49,
      unmatched: 1,
      failed: 0,
      left: [],
    })
    expect(readStore('watchlist')).toHaveLength(49)
  })

  it('keeps what is past one run instead of dropping it', async () => {
    const rows = rowsOf(MAX_ROWS + 450)
    const first = await importRows(rows, 'watchlist', answers(), quiet)
    expect(first.added).toBe(MAX_ROWS)
    expect(first.left).toHaveLength(450)
    await importRows(first.left, 'watchlist', answers(), quiet)
    expect(readStore('watchlist')).toHaveLength(MAX_ROWS + 450)
  })

  it('adds a title once when the file has it twice, and keeps your own row', async () => {
    const [one, two] = rowsOf(2, 8)
    const first = await importRows([one], 'history', answers(), quiet)
    expect(first).toMatchObject({ added: 1, already: 0, rated: 1 })
    const again = await importRows(
      [{ ...one, rating: 2 }, two, two],
      'history',
      answers(),
      quiet
    )
    expect(again).toMatchObject({ added: 1, already: 2, rated: 1 })
    expect(readStore('reviews').map((item) => item.rating)).toEqual([8, 8])
  })

  it('reads a file with any rating in it as a history', () => {
    expect(destinationOf(rowsOf(2))).toBe('watchlist')
    expect(destinationOf([...rowsOf(2), ...rowsOf(1, 7)])).toBe('history')
  })
})
