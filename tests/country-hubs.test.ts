import { existsSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MovieDetails } from '@/types/movie-details'
import type { SeriesDetails } from '@/types/series-details'
import {
  COUNTRIES,
  countryHub,
  countryIntro,
  newReleaseWindow,
} from '@/lib/countries'
import { MAX_LENGTH, MIN_LENGTH } from '@/lib/seo-description'
import { mediaFacts } from '@/lib/seo-facts'
import { SITEMAP_SECTIONS } from '@/lib/sitemap-sections'
import {
  countryMetadata,
  type CountryPageConfig,
} from '@/components/media/country-page'
import {
  movieExtraInfoFormatter,
  seriesExtraInfoFormatter,
} from '@/components/media/extra-info'

describe('country hubs', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(
    COUNTRIES.flatMap(({ slug }) => [
      [slug, 'movie'] as const,
      [slug, 'tv'] as const,
    ])
  )(
    'the %s %s hub has a description of 150 to 160 characters',
    (slug, mediaType) => {
      const { description } = countryMetadata(
        {
          mediaType,
          basePath: '/movies',
          sectionLabel: 'Movies',
          discover: async () => undefined,
        } as unknown as CountryPageConfig,
        slug
      )
      expect(description?.length, String(description)).toBeGreaterThanOrEqual(
        MIN_LENGTH
      )
      expect(description?.length, String(description)).toBeLessThanOrEqual(
        MAX_LENGTH
      )
    }
  )

  it('every hub is in the sitemap, once', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ results: [] }))
    const paths = (await SITEMAP_SECTIONS.core())
      .map(({ url }) => new URL(url).pathname)
      .filter((path) => path.includes('/country/'))
      .sort()
    const hubs = COUNTRIES.flatMap(({ slug }) => [
      `/movies/country/${slug}`,
      `/tv-shows/country/${slug}`,
    ]).sort()
    expect(paths).toEqual(hubs)
  })

  it('every page links to the hubs and to Watch together', () => {
    const footer = readFileSync('components/layouts/footer.tsx', 'utf8')
    expect(footer).toContain('`/movies/country/${COUNTRIES[0].slug}`')
    expect(footer).toContain('`/tv-shows/country/${COUNTRIES[0].slug}`')
    expect(footer).toContain("href: '/watch-together'")
  })

  it('every country has its own code and slug, and both routes exist', () => {
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(COUNTRIES.length)
    expect(new Set(COUNTRIES.map((c) => c.slug)).size).toBe(COUNTRIES.length)
    for (const { code, slug } of COUNTRIES) {
      expect(code).toMatch(/^[A-Z]{2}$/)
      expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/)
    }
    for (const section of ['movies', 'tv-shows'])
      expect(existsSync(`app/${section}/country/[slug]/page.tsx`)).toBe(true)
  })

  it('a title links to the hub of its first country, never to one that is not built', () => {
    expect(countryHub('tv', 'TH')).toEqual({
      name: 'Thailand',
      href: '/tv-shows/country/thailand',
      text: 'Thai TV shows',
    })
    expect(countryHub('movie', 'US')).toBeNull()
    expect(countryHub('movie', undefined)).toBeNull()
  })

  it('a page the Worker writes carries the link', () => {
    const { links } = mediaFacts('tv', {
      id: 330613,
      name: 'The Rules',
      origin_country: ['TH'],
    })
    expect(links).toContainEqual({
      href: '/tv-shows/country/thailand',
      text: 'Thai TV shows',
    })
  })

  it('the detail panel spells the country out and links it', () => {
    const series = seriesExtraInfoFormatter(
      { origin_country: ['TH'] } as SeriesDetails,
      undefined
    )
    const movie = movieExtraInfoFormatter(
      { origin_country: ['US', 'KR'] } as MovieDetails,
      undefined
    )
    expect(series).toContainEqual({
      name: 'Original Country',
      value: 'Thailand',
      href: '/tv-shows/country/thailand',
    })
    expect(movie).toContainEqual({
      name: 'Original Country',
      value: 'United States, South Korea',
    })
  })

  it('the detail panel names the language, as the Worker copy does', () => {
    const language = (rows: { name: string; value?: unknown }[]) =>
      rows.find((row) => row.name === 'Original Language')?.value
    const spoken = [{ iso_639_1: 'th', english_name: 'Thai', name: 'ภาษาไทย' }]
    expect(
      language(
        seriesExtraInfoFormatter(
          {
            original_language: 'th',
            spoken_languages: spoken,
          } as SeriesDetails,
          undefined
        )
      )
    ).toBe('Thai')
    expect(
      language(
        movieExtraInfoFormatter(
          { original_language: 'cn' } as MovieDetails,
          undefined
        )
      )
    ).toBe('CN')
  })

  it('the intro names the new titles, or falls back to the shared line', () => {
    expect(countryIntro('Thai TV shows', ['A', 'B', 'C'], 'Shared.')).toBe(
      'New Thai TV shows include A, B and C. Shared.'
    )
    expect(countryIntro('Thai TV shows', ['A'], 'Shared.')).toBe('Shared.')
  })

  it('the new window runs from four months back to a month ahead', () => {
    expect(newReleaseWindow(Date.UTC(2026, 11, 23))).toEqual({
      from: '2026-08-25',
      to: '2027-01-22',
    })
  })
})
