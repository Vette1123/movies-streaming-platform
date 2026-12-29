import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

// /api/media/<type>/<id> is JSON.stringify of what these two return. From
// 2026-10-22 to 2026-12-22 they handed out every cast and crew member TMDB
// lists beside the trimmed credits: 221KB for Inception, 201KB of it unread.
const get = vi.fn()
vi.mock('@/lib/fetch-client', () => ({
  fetchClient: { get: (...args: unknown[]) => get(...args) },
  isNotFoundError: () => false,
}))

const { populateMovieDetailsPage } = await import('@/services/movies')
const { getSeriesDetailsById, populateSeriesDetailsPageData } =
  await import('@/services/series')
const { getMediaSummary } = await import('@/services/media-summary')

const person = (id: number, extra: object) => ({
  id,
  name: `Person ${id}`,
  original_name: `Person ${id}`,
  credit_id: '52fe4284c3a36847f8024f49',
  profile_path: '/pfjbLbQjDbYDGLlwIoaTQn5ox7H.jpg',
  ...extra,
})
const credits = {
  id: 1,
  cast: Array.from({ length: 80 }, (_, i) =>
    person(i, { character: `Role ${i}`, order: i })
  ),
  crew: [
    person(500, { job: 'Director' }),
    person(501, { job: 'Writer' }),
    person(502, { job: 'Producer' }),
    ...Array.from({ length: 300 }, (_, i) =>
      person(600 + i, { job: 'Visual Effects' })
    ),
  ],
}
const alternative = [{ iso_3166_1: 'FR', title: 'Origine' }]

describe('the detail payload', () => {
  it('carries only the people a film page shows', async () => {
    get.mockResolvedValue({
      id: 1,
      title: 'Inception',
      credits,
      alternative_titles: { titles: alternative },
    })
    const data = await populateMovieDetailsPage('1')
    expect(data.movieCrew.map((p) => p.job)).toEqual([
      'Director',
      'Writer',
      'Producer',
    ])
    expect(data.movieDetails.aka).toEqual(['Origine'])
    expect(data.movieDetails).not.toHaveProperty('alternative_titles')
    const size = JSON.stringify(data).length
    expect(size, `${size} bytes`).toBeLessThan(5_000)
  })

  it('does the same for a series', async () => {
    get.mockResolvedValue({
      id: 1,
      name: 'Origin',
      credits,
      alternative_titles: { results: alternative },
    })
    const data = await populateSeriesDetailsPageData('1')
    expect(data.seriesCrew).toHaveLength(3)
    expect(data.seriesDetails.aka).toEqual(['Origine'])
    expect(data.seriesDetails).not.toHaveProperty('alternative_titles')
    const size = JSON.stringify(data).length
    expect(size, `${size} bytes`).toBeLessThan(5_000)
  })

  // Googlebot took "/m/02yylz" in the page data for a link: 58 of its 102 404s
  // in a day (2026-12-29).
  it('keeps the IMDb id of a series and no id shaped like a path', async () => {
    get.mockResolvedValue({
      id: 441,
      name: 'Father of the Pride',
      external_ids: {
        imdb_id: 'tt0361179',
        freebase_mid: '/m/02yylz',
        freebase_id: '/en/father_of_the_pride',
        tvdb_id: 73020,
      },
    })
    const { seriesDetails } = await populateSeriesDetailsPageData('441')
    expect(seriesDetails.external_ids).toEqual({ imdb_id: 'tt0361179' })
    expect(await getSeriesDetailsById('441')).toMatchObject({
      external_ids: { imdb_id: 'tt0361179' },
    })
    expect(JSON.stringify(await getSeriesDetailsById('441'))).not.toMatch(
      /"\/(m|en)\//
    )
  })
})

// A page built on request described a series without its IMDb entry until
// 2026-12-29: the summary never asked for the id (services/media-summary.ts).
describe('the summary a tail page is described from', () => {
  it('names the IMDb id of a series, and none of the ids beside it', async () => {
    get.mockResolvedValue({
      id: 441,
      name: 'Father of the Pride',
      external_ids: { imdb_id: 'tt0361179', freebase_mid: '/m/02yylz' },
    })
    const summary = await getMediaSummary('tv', '441')
    expect(get.mock.lastCall?.[0]).toMatch(
      /^tv\/441\?.*append_to_response=[\w,]*\bexternal_ids\b/
    )
    expect(summary.imdb_id).toBe('tt0361179')
    expect(summary).not.toHaveProperty('external_ids')
  })

  it('reads the id of a film where TMDB already puts it', async () => {
    get.mockResolvedValue({
      id: 550,
      title: 'Fight Club',
      imdb_id: 'tt0137523',
    })
    const summary = await getMediaSummary('movie', '550')
    expect(get.mock.lastCall?.[0]).not.toContain('external_ids')
    expect(summary.imdb_id).toBe('tt0137523')
  })
})

describe('person links on a tail page', () => {
  const worker = readFileSync('cloudflare/worker.js', 'utf8')
  const bundler = readFileSync('scripts/build-worker.mjs', 'utf8')
  const shell = readFileSync('app/media-fallback/page.tsx', 'utf8')

  it('links only people with a page, from ids the bundler inlines', () => {
    expect(bundler).toContain('__PERSON_PAGE_IDS__: JSON.stringify(')
    expect(worker).toMatch(
      /PERSON_PAGES\.has\(id\)\s*\? `<li><a href="\/person\//
    )
    expect(worker).toContain('linkedPersonIds: linkedPeople(data)')
    expect(
      shell.match(/linkedPersonIds=\{data\.linkedPersonIds\}/g)
    ).toHaveLength(2)
    // An hour-old cached answer still holds the whole crew.
    expect(shell.match(/Crew=\{trimmedCrew\(data, /g)).toHaveLength(2)
  })
})
