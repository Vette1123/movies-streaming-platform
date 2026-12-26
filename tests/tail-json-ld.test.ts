import { describe, expect, it } from 'vitest'

import { tailTitleJsonLd } from '@/lib/json-ld'
import { movieJsonLd, tvSeriesJsonLd } from '@/lib/structured-data'

const SITE = 'https://www.reely.space'

// A tail id (served by the Worker) and a prerendered id must describe the
// same entity with the same properties. They drifted once: the Worker's
// TVSeries carried `datePublished`, no `startDate`, no `@id`, no `inLanguage`.
const PARITY_KEYS = [
  '@type',
  '@id',
  'url',
  'name',
  'alternateName',
  'inLanguage',
  'datePublished',
  'dateCreated',
  'startDate',
  'endDate',
  'countryOfOrigin',
  'numberOfSeasons',
  'numberOfEpisodes',
  'genre',
  'sameAs',
  'actor',
  'director',
  'creator',
]

const pick = (node: Record<string, unknown>) =>
  Object.fromEntries(PARITY_KEYS.map((key) => [key, node[key]]))

describe('tail-id title JSON-LD', () => {
  it('a movie matches the prerendered Movie node', () => {
    const tail = tailTitleJsonLd({
      type: 'movie',
      id: 550,
      name: 'Fight Club',
      alternateNames: ['El club de la lucha'],
      canonical: `${SITE}/movies/550`,
      description: 'An insomniac office worker starts a fight club.',
      genres: ['Drama'],
      released: '1999-10-15',
      originalLanguage: 'en',
      imdbId: 'tt0137523',
      cast: ['Edward Norton', 'Brad Pitt'],
      directors: ['David Fincher'],
    })
    const baked = movieJsonLd({
      id: 550,
      title: 'Fight Club',
      alternateNames: ['El club de la lucha'],
      releaseDate: '1999-10-15',
      genres: ['Drama'],
      originalLanguage: 'en',
      imdbId: 'tt0137523',
      cast: ['Edward Norton', 'Brad Pitt'],
      directors: ['David Fincher'],
    })
    expect(tail.actor).toHaveLength(2)
    expect(tail.alternateName).toEqual(['El club de la lucha'])
    expect(pick(tail)).toEqual(pick(baked))
    expect(tail.dateCreated).toBe('1999-10-15')
  })

  it('a series uses startDate, its own @id and its own language', () => {
    const tail = tailTitleJsonLd({
      type: 'tv',
      id: 1396,
      name: 'Breaking Bad',
      alternateNames: ['Totál Szívás'],
      canonical: `${SITE}/tv-shows/1396`,
      description: 'A chemistry teacher turns to making meth.',
      genres: ['Drama'],
      released: '2008-01-20',
      status: 'Ended',
      lastAired: '2013-09-29',
      countries: ['KR'],
      seasons: 5,
      episodes: 62,
      originalLanguage: 'en',
      cast: ['Bryan Cranston'],
      creators: ['Vince Gilligan'],
    })
    const baked = tvSeriesJsonLd({
      id: 1396,
      name: 'Breaking Bad',
      alternateNames: ['Totál Szívás'],
      firstAirDate: '2008-01-20',
      status: 'Ended',
      lastAirDate: '2013-09-29',
      countries: ['KR'],
      numberOfSeasons: 5,
      numberOfEpisodes: 62,
      genres: ['Drama'],
      originalLanguage: 'en',
      cast: ['Bryan Cranston'],
      creators: ['Vince Gilligan'],
    })
    expect(pick(tail)).toEqual(pick(baked))
    expect(tail.creator).toHaveLength(1)
    expect(tail.startDate).toBe('2008-01-20')
    expect(tail.numberOfEpisodes).toBe(62)
    expect(tail.endDate).toBe('2013-09-29')
    expect(tail.countryOfOrigin).toEqual({
      '@type': 'Country',
      name: 'South Korea',
    })
    expect(tail.datePublished).toBeUndefined()
  })

  it('files a non-English title under its own language', () => {
    const tail = tailTitleJsonLd({
      type: 'movie',
      id: 129,
      name: 'Spirited Away',
      canonical: `${SITE}/movies/129`,
      description: 'A girl wanders into a world of spirits.',
      originalLanguage: 'ja',
    })
    expect(tail.inLanguage).toBe('ja')
  })

  // Until 2026-12-26 every running series carried its latest episode as endDate.
  it('gives a series that is still running no end date', () => {
    const status = 'Returning Series'
    const baked = tvSeriesJsonLd({
      id: 1,
      name: 'A',
      status,
      lastAirDate: '2026-12-20',
    })
    const tail = tailTitleJsonLd({
      type: 'tv',
      id: 1,
      name: 'A',
      canonical: `${SITE}/tv-shows/1`,
      description: '',
      status,
      lastAired: '2026-12-20',
    })
    expect(baked.endDate).toBeUndefined()
    expect(tail.endDate).toBeUndefined()
  })

  // TMDB's own codes, not ISO ones: "cn" is Cantonese and "xx" is no language.
  it('never publishes a language code that is not one', () => {
    const language = (originalLanguage: string) => [
      movieJsonLd({ id: 1, title: 'A', originalLanguage }).inLanguage,
      tvSeriesJsonLd({ id: 1, name: 'A', originalLanguage }).inLanguage,
      tailTitleJsonLd({
        type: 'tv',
        id: 1,
        name: 'A',
        canonical: `${SITE}/tv-shows/1`,
        description: '',
        originalLanguage,
      }).inLanguage,
    ]
    expect(language('cn')).toEqual(['yue', 'yue', 'yue'])
    expect(language('xx')).toEqual([undefined, undefined, undefined])
    expect(language('ja')).toEqual(['ja', 'ja', 'ja'])
  })
})
