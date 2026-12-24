import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MovieDetails } from '@/types/movie-details'
import type { SeriesDetails } from '@/types/series-details'
import { useHiddenMedia } from '@/hooks/use-hidden-media'
import {
  readStore,
  titleKey,
  writeStore,
  type WatchedItem,
} from '@/hooks/use-local-storage'
import { useReview } from '@/hooks/use-review'
import { useWatchedMedia } from '@/hooks/use-watched-media'
import { useWatchlist } from '@/hooks/use-watchlist'

// TMDB numbers films and series separately: film 1399 and series 1399 are two
// titles. Every hook here matched on the number alone.

vi.mock('@/lib/analytics', async (original) => {
  const real = await original<typeof import('@/lib/analytics')>()
  return Object.fromEntries(
    Object.entries(real).map(([name, value]) => [
      name,
      name.startsWith('track') ? vi.fn() : value,
    ])
  )
})
// The server render has no store of its own, so the hooks get the real one.
vi.mock('@/hooks/use-local-storage', async (original) => {
  const real = await original<typeof import('@/hooks/use-local-storage')>()
  return {
    ...real,
    useLocalStorage: (key: string) => [
      real.readStore(key),
      (next: WatchedItem[]) => real.writeStore(key, next),
    ],
  }
})

const FILM = { id: 1399, title: 'A Film' } as MovieDetails
const SERIES = { id: 1399, name: 'A Series' } as SeriesDetails

const row = (type: WatchedItem['type'], over = {}): WatchedItem => ({
  id: 1399,
  type,
  title: type,
  overview: '',
  backdrop_path: '',
  poster_path: '',
  added_at: '2026-12-01T00:00:00.000Z',
  modified_at: '2026-12-01T00:00:00.000Z',
  ...over,
})

/** What a hook returns, on a fresh render. */
function use<T>(hook: () => T): T {
  let result: T
  renderToStaticMarkup(
    createElement(() => {
      result = hook()
      return null
    })
  )
  return result!
}

const keys = (store: string) => readStore(store).map(titleKey).sort()

beforeEach(() => {
  for (const key of ['reviews', 'watchlist', 'hiddenItems', 'watchedItems'])
    writeStore(key, [])
})

describe('a film and a series with the same number', () => {
  it('keep their own ratings', () => {
    writeStore('reviews', [row('series', { rating: 9, note: 'Mine' })])
    expect(use(() => useReview(FILM)).rating).toBeNull()

    use(() => useReview(FILM)).save(4, '')
    expect(keys('reviews')).toEqual(['movie:1399', 'series:1399'])
    expect(use(() => useReview(SERIES)).rating).toBe(9)
    expect(use(() => useReview(FILM)).rating).toBe(4)

    use(() => useReview(FILM)).clear()
    expect(keys('reviews')).toEqual(['series:1399'])
  })

  it('are saved and removed one at a time', () => {
    writeStore('watchlist', [row('series')])
    expect(use(useWatchlist).isSaved(FILM)).toBe(false)
    use(useWatchlist).toggle(FILM)
    expect(keys('watchlist')).toEqual(['movie:1399', 'series:1399'])
    use(useWatchlist).remove(row('movie'))
    expect(keys('watchlist')).toEqual(['series:1399'])
  })

  it('are hidden and brought back one at a time', () => {
    use(useHiddenMedia).hide(FILM)
    use(useHiddenMedia).hide(SERIES)
    use(useHiddenMedia).hide(SERIES)
    expect(keys('hiddenItems')).toEqual(['movie:1399', 'series:1399'])
    use(useHiddenMedia).unhide(row('series'))
    expect(keys('hiddenItems')).toEqual(['movie:1399'])
  })

  it('leave watch history one at a time', () => {
    writeStore('watchedItems', [row('movie'), row('series')])
    use(useWatchedMedia).removeWatchedItem(row('movie'))
    expect(keys('watchedItems')).toEqual(['series:1399'])
  })
})
