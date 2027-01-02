import { getFranchises } from '@/services/franchises'
import {
  getAllTimeTopRatedMovies,
  getCollectionById,
  getLatestTrendingMovies,
  getMovieDetailsById,
  getPopularMovies,
} from '@/services/movies'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { franchiseFacts } from '@/lib/collection-intro'
import { buildCollectionStaticParams } from '@/lib/media-page'
import { SITEMAP_SECTIONS } from '@/lib/sitemap-sections'
import { metadata } from '@/app/collections/page'

vi.mock('@/services/movies', () => ({
  getAllTimeTopRatedMovies: vi.fn(),
  getCollectionById: vi.fn(),
  getLatestTrendingMovies: vi.fn(),
  getMovieDetailsById: vi.fn(),
  getPopularMovies: vi.fn(),
}))

const ledger = vi.hoisted(() => ({
  collection: [] as number[],
  gone: { collection: [] as number[] },
}))
vi.mock('@/data/sitemap-ledger.json', () => ({ default: ledger }))

const film = (release_date?: string) => ({ title: 'A film', release_date })

describe('the line under a franchise on /collections', () => {
  it.each([
    [
      '9 movies',
      '1977–2019',
      [...Array(7).fill(film('1999-05-19')), film('2019-12-18'), film('1977')],
    ],
    ['2 movies', '2026', [film('2026-01-01'), film('2026-09-01')]],
    ['1 movie', '2024', [film('2024-03-01')]],
    // A sequel nobody has dated yet, and a franchise with no date at all.
    ['2 movies', '2024', [film('2024-03-01'), film('')]],
    ['2 movies', '', [film(''), film(undefined)]],
  ])('%s %s', (count, years, parts) => {
    expect(franchiseFacts(parts)).toEqual({ count, years })
  })

  // Seen on a 390px phone as "6 movies, 2012–" over "2027", and under an
  // Arabic name as "movies, 1954–1959 2".
  it('keeps the years on one line and its words in order', () => {
    const tile = readFileSync(
      'components/collection/franchise-tile.tsx',
      'utf8'
    )
    expect(tile).toContain('<span className="whitespace-nowrap">{years}</span>')
    expect(tile).toMatch(/<bdi>\s+\{count\}/)
  })
})

it('lists each franchise once, by its most popular film', async () => {
  const details: Record<string, object> = {
    1: { belongs_to_collection: { id: 10 }, popularity: 5 },
    2: { belongs_to_collection: { id: 20 }, popularity: 40 },
    3: { belongs_to_collection: { id: 10 }, popularity: 90 },
    4: { belongs_to_collection: null, popularity: 500 },
    5: { belongs_to_collection: { id: 30 } },
  }
  const params = await buildCollectionStaticParams(
    async () => ['1', '2', '3', '4', '5', 'gone'].map((id) => ({ id })),
    async (id) => {
      if (!details[id]) throw new Error('404')
      return details[id]
    }
  )
  expect(params).toEqual([{ id: '10' }, { id: '20' }, { id: '30' }])
})

describe('getFranchises', () => {
  const load = (loaded: number) => {
    const films = { results: [1, 2, 3, 4].map((id) => ({ id })) }
    vi.mocked(getPopularMovies).mockResolvedValue(films as never)
    vi.mocked(getAllTimeTopRatedMovies).mockResolvedValue(films as never)
    vi.mocked(getLatestTrendingMovies).mockResolvedValue(films as never)
    vi.mocked(getMovieDetailsById).mockImplementation(
      async (id) =>
        ({ belongs_to_collection: { id: Number(id) * 10 } }) as never
    )
    vi.mocked(getCollectionById).mockImplementation(async (id) => {
      if (Number(id) > loaded * 10) throw new Error('503')
      return { id: Number(id), name: 'Saga', parts: [] } as never
    })
    return getFranchises()
  }

  it('leaves out one that fails', async () => {
    expect((await load(3)).map(({ id }) => id)).toEqual([10, 20, 30])
  })

  it.each([0, 1])('stops the build when only %i of 4 load', async (loaded) => {
    await expect(load(loaded)).rejects.toThrow(`${loaded} of 4`)
  })

  // Google had shown 160 franchises that were on no page and in no sitemap on
  // 2027-01-02: the films that led to them had left today's lists.
  it('keeps the ones today’s films no longer reach, most popular first', async () => {
    Object.assign(ledger, {
      collection: [20, 5, 6],
      gone: { collection: [6] },
    })
    const popularity: Record<string, number[]> = {
      5: [3, 25],
      10: [1, 9],
      20: [70],
    }
    await load(4)
    vi.mocked(getCollectionById).mockImplementation(
      async (id) =>
        ({
          id: Number(id),
          parts: (popularity[id] ?? []).map((p) => ({ popularity: p })),
        }) as never
    )
    expect((await getFranchises()).map(({ id }) => id)).toEqual([
      20, 5, 10, 30, 40,
    ])
  })
})

// The index names only what the sitemap names, and the other way round.
it('lists the same franchises on the index and in the sitemap', async () => {
  Object.assign(ledger, { collection: [20, 5, 6], gone: { collection: [6] } })
  const films = { results: [1, 2].map((id) => ({ id })) }
  for (const list of [
    getPopularMovies,
    getAllTimeTopRatedMovies,
    getLatestTrendingMovies,
  ])
    vi.mocked(list).mockResolvedValue(films as never)
  vi.mocked(getMovieDetailsById).mockImplementation(
    async (id) => ({ belongs_to_collection: { id: Number(id) * 10 } }) as never
  )
  vi.mocked(getCollectionById).mockImplementation(
    async (id) => ({ id: Number(id), parts: [] }) as never
  )
  const index = (await getFranchises()).map(({ id }) => `/collection/${id}`)
  const listed = (await SITEMAP_SECTIONS.core())
    .map(({ url }) => new URL(url).pathname)
    .filter((path) => path.startsWith('/collection/'))
  expect(index.toSorted()).toEqual([
    '/collection/10',
    '/collection/20',
    '/collection/5',
  ])
  expect(listed.toSorted()).toEqual(index.toSorted())
})

// The range `pnpm seo:verify` holds the live page to: 144 shipped first.
it('describes the index in 150 to 160 characters', () => {
  const { length } = metadata.description ?? ''
  expect(length).toBeGreaterThanOrEqual(150)
  expect(length).toBeLessThanOrEqual(160)
})

// Linked only from their own films and the sitemap, 35 of 57 franchise pages
// were crawled and not indexed.
it('links the index from every page and every franchise page', () => {
  const has = (file: string, text: string) =>
    expect(readFileSync(file, 'utf8')).toContain(text)
  has('components/layouts/footer.tsx', "{ href: '/collections',")
  has('components/collection/collection-view.tsx', 'href="/collections"')
  has('cloudflare/worker.js', "{ href: '/collections', text:")
  has('lib/sitemap-sections.ts', '${baseUrl}/collections`')
  has('public/_headers', '\n/collections\n')
  has('scripts/cf-waf-setup.mjs', 'path eq "/collections"')
})
