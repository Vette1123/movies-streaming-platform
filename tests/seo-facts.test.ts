import type { MediaSummary } from '@/services/media-summary'
import { RELATED_LIMIT, slimSummary } from '@/services/media-summary'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { episodesAnswer, mediaFacts } from '@/lib/seo-facts'

const movie: MediaSummary = {
  id: 1157186,
  title: 'The Quiet Hour',
  original_title: 'Shizuka na Jikan',
  overview: 'A retired detective returns to the village that made him.',
  tagline: 'Some cases never close.',
  release_date: '2024-03-15',
  runtime: 123,
  status: 'Released',
  original_language: 'ja',
  spoken_languages: [{ iso_639_1: 'ja', english_name: 'Japanese' }],
  genres: [
    { id: 18, name: 'Drama' },
    { id: 53, name: 'Thriller' },
  ],
  production_companies: [{ id: 1, name: 'Toho' }],
  production_countries: [{ iso_3166_1: 'JP', name: 'Japan' }],
  vote_average: 7.25,
  vote_count: 48,
  belongs_to_collection: { id: 999, name: 'The Quiet Collection' },
}

const series: MediaSummary = {
  id: 1399,
  name: 'Game of Thrones',
  overview: 'Seven noble families fight for control of the mythical land.',
  first_air_date: '2011-04-17',
  last_air_date: '2019-05-19',
  in_production: false,
  number_of_seasons: 8,
  number_of_episodes: 73,
  episode_run_time: [60],
  status: 'Ended',
  original_language: 'en',
  spoken_languages: [{ iso_639_1: 'en', english_name: 'English' }],
  genres: [{ id: 18, name: 'Drama' }],
  networks: [{ id: 49, name: 'HBO' }],
  created_by: [
    { id: 1, name: 'David Benioff' },
    { id: 2, name: 'D. B. Weiss' },
  ],
  vote_average: 8.4,
  vote_count: 24000,
}

const factValue = (facts: { label: string; value: string }[], label: string) =>
  facts.find((fact) => fact.label === label)?.value

describe('what people type after a series name', () => {
  // TMDB calls the language "Mandarin", which nobody searches a series by.
  it('names the country, not the spoken language, and counts the episodes', () => {
    const facts = mediaFacts('tv', {
      ...series,
      name: 'Desire in Reverie',
      first_air_date: '2026-12-01',
      last_air_date: '2026-12-08',
      number_of_seasons: 1,
      number_of_episodes: 24,
      origin_country: ['CN'],
      original_language: 'zh',
      spoken_languages: [{ iso_639_1: 'zh', english_name: 'Mandarin' }],
    })
    expect(facts.intro).toContain('is a Chinese drama series (cdrama)')
    expect(facts.answer).toBe(
      'How many episodes are there in total? Desire in Reverie ran for 1 season and 24 episodes, and ended on 8 December 2026.'
    )
  })

  it('has no answer for a film or for a series TMDB has not counted', () => {
    expect(mediaFacts('movie', movie).answer).toBe('')
    expect(
      mediaFacts('tv', {
        ...series,
        number_of_seasons: 2,
        number_of_episodes: 0,
      }).answer
    ).toBe('')
  })
})

describe('mediaFacts', () => {
  it('writes a sentence no other title could produce', () => {
    expect(mediaFacts('movie', movie).intro).toBe(
      'The Quiet Hour is a Japanese drama and thriller movie released on 15 March 2024, running 2h 3m.'
    )
  })

  it('describes a finished series by its run, not its release date', () => {
    expect(mediaFacts('tv', series).intro).toBe(
      'Game of Thrones is an English drama series that ran from 2011 to 2019, across 8 seasons and 73 episodes, on HBO.'
    )
  })

  it('keeps the FULL synopsis, not the meta description cut', () => {
    expect(mediaFacts('movie', movie).overview).toBe(movie.overview)
  })

  it('lists the facts a detail page shows', () => {
    const { facts } = mediaFacts('movie', movie)
    expect(factValue(facts, 'Release date')).toBe('15 March 2024')
    expect(factValue(facts, 'Runtime')).toBe('2h 3m')
    expect(factValue(facts, 'Genres')).toBe('Drama, Thriller')
    expect(factValue(facts, 'Language')).toBe('Japanese')
    expect(factValue(facts, 'Rating')).toBe('7.3/10 from 48 TMDB votes')
    expect(factValue(facts, 'Original title')).toBe('Shizuka na Jikan')
  })

  it('counts one vote as one vote', () => {
    const { facts } = mediaFacts('movie', { ...movie, vote_count: 1 })
    expect(factValue(facts, 'Rating')).toBe('7.3/10 from 1 TMDB vote')
  })

  it('reports no rating rather than 0.0/10 when TMDB has no votes', () => {
    const unrated = mediaFacts('movie', { ...movie, vote_count: 0 })
    expect(unrated.rating).toBeNull()
    expect(factValue(unrated.facts, 'Rating')).toBeUndefined()
  })

  it('links only hubs that exist', () => {
    const { links } = mediaFacts('movie', movie)
    expect(links.map((link) => link.href)).toEqual([
      '/movies/genre/drama',
      '/movies/genre/thriller',
      '/movies/year/2024',
      '/collection/999',
    ])
  })

  it('does not link a year hub that was never built', () => {
    const old = mediaFacts('movie', { ...movie, release_date: '1974-05-01' })
    expect(old.links.some((link) => link.href.includes('/year/'))).toBe(false)
  })

  it('links tv genres to the tv hubs', () => {
    expect(mediaFacts('tv', series).links[0].href).toBe('/tv-shows/genre/drama')
  })

  it('gives schema.org a duration it accepts', () => {
    expect(mediaFacts('movie', movie).duration).toBe('PT2H3M')
    expect(mediaFacts('tv', series).duration).toBe('PT1H')
  })

  it('survives a payload with almost nothing in it', () => {
    const bare = mediaFacts('movie', { id: 5, title: 'Untitled Thing' })
    expect(bare.intro).toBe('Untitled Thing is a movie.')
    expect(bare.facts).toEqual([])
    expect(bare.links).toEqual([])
    expect(bare.duration).toBe('')
  })
})

// GSC, 2026-11-12: 14,677 tail pages "Crawled - currently not indexed". Each
// linked out to two genre hubs and nothing else, so no tail page passed a
// crawler on to the next title and none was linked to by its neighbours.
describe('related titles on a tail page', () => {
  const raw = {
    ...movie,
    recommendations: {
      results: [
        { id: 11, title: 'Neighbour One', release_date: '2019-01-02' },
        { id: movie.id, title: 'The Quiet Hour' },
        { id: 12, title: '  ', release_date: '2020-01-01' },
        { id: 13, title: 'Adult Thing', adult: true },
        { id: 11, title: 'Neighbour One again' },
        { id: 14, name: 'A Series Name', first_air_date: '' },
        ...Array.from({ length: 20 }, (_, i) => ({
          id: 100 + i,
          title: `Filler ${i}`,
        })),
      ],
    },
  }

  it('keeps a short, clean list and drops the raw payload', () => {
    const slim = slimSummary(raw)
    expect(slim).not.toHaveProperty('recommendations')
    expect(slim.related).toHaveLength(RELATED_LIMIT)
    expect(slim.related?.slice(0, 2)).toEqual([
      { id: 11, title: 'Neighbour One', year: '2019' },
      { id: 14, title: 'A Series Name', year: '' },
    ])
  })

  it('has an empty list when TMDB recommends nothing', () => {
    expect(slimSummary({ ...movie }).related).toEqual([])
  })

  it('links each one under the right section', () => {
    const facts = mediaFacts('tv', {
      ...series,
      related: [
        { id: 5, title: 'Rome', year: '2005' },
        { id: 6, title: 'Undated', year: '' },
      ],
    })
    expect(facts.related).toEqual([
      { href: '/tv-shows/5', text: 'Rome (2005)' },
      { href: '/tv-shows/6', text: 'Undated' },
    ])
    expect(mediaFacts('movie', movie).related).toEqual([])
  })

  it('is printed in the Worker body', () => {
    const worker = readFileSync('cloudflare/worker.js', 'utf8')
    expect(worker).toContain('${relatedBlock(meta.detail)}')
  })
})

// Search Console, 90 days to 2026-12-19: 566 of the top 1,000 queries asked for
// a cast. A tail page was titled "Cast, Trailer & Where to Watch" and its HTML
// named nobody.
describe('cast on a tail page', () => {
  const person = (id: number, name: string, character: string, order: number) =>
    ({ id, name, character, order }) as never
  const slim = slimSummary({
    ...movie,
    credits: {
      id: movie.id,
      cast: [
        person(2, 'Second Billed', '', 1),
        person(1, 'First Billed', 'The Detective', 0),
        ...Array.from({ length: 20 }, (_, i) =>
          person(10 + i, `Extra ${i}`, 'Villager', 2 + i)
        ),
      ],
      crew: [
        { id: 5, name: 'Dana Director', job: 'Director' } as never,
        { id: 6, name: 'Greta Grip', job: 'Grip' } as never,
      ],
    },
  })

  it('keeps ten names in billing order and drops the raw credits', () => {
    expect(slim).not.toHaveProperty('credits')
    expect(slim.cast).toHaveLength(10)
    expect(slim.directors).toEqual(['Dana Director'])
    expect(mediaFacts('movie', slim).cast.slice(0, 2)).toEqual([
      { id: 1, text: 'First Billed as The Detective' },
      { id: 2, text: 'Second Billed' },
    ])
  })

  it('names the other titles once, beside the original', () => {
    const named = slimSummary({
      ...movie,
      alternative_titles: {
        titles: [
          { iso_3166_1: 'JP', title: 'Shizuka na Jikan' },
          { iso_3166_1: 'FR', title: "L'heure calme" },
        ],
      },
    })
    expect(named).not.toHaveProperty('alternative_titles')
    const { facts } = mediaFacts('movie', named)
    expect(factValue(facts, 'Original title')).toBe('Shizuka na Jikan')
    expect(factValue(facts, 'Also known as')).toBe("L'heure calme")
  })

  it('names the director as a fact, and nothing when TMDB has none', () => {
    expect(factValue(mediaFacts('movie', slim).facts, 'Director')).toBe(
      'Dana Director'
    )
    expect(mediaFacts('movie', movie).cast).toEqual([])
    expect(
      factValue(mediaFacts('movie', movie).facts, 'Director')
    ).toBeUndefined()
  })

  it('is printed in the Worker body', () => {
    const worker = readFileSync('cloudflare/worker.js', 'utf8')
    expect(worker).toContain('castBlock(title, detail.cast)')
  })
})

// One toLocaleString loads the locale engine: timed in Node, the first page went
// from 2ms to 24ms for the comma in "15,762" (2026-12-27).
it('groups thousands without loading the locale engine', () => {
  const locale = vi.spyOn(Number.prototype, 'toLocaleString')
  const said = (episodes: number) =>
    episodesAnswer({ title: 'X', firstAired: '1999-08-16', episodes })
  expect(said(15762)).toContain('has 15,762 episodes')
  expect(said(1234567)).toContain('has 1,234,567 episodes')
  expect(said(999)).toContain('has 999 episodes')
  expect(said(1)).toContain('has 1 episode so far')
  mediaFacts('tv', { ...series, number_of_seasons: 21 })
  expect(locale).not.toHaveBeenCalled()
  locale.mockRestore()
})

describe('episode dates on a page the Worker writes', () => {
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const airing = (nextDay: string, status = 'Returning Series') =>
    mediaFacts('tv', {
      ...series,
      status,
      last_episode_to_air: {
        air_date: '2026-12-21',
        season_number: 1,
        episode_number: 8,
      },
      next_episode_to_air: {
        air_date: nextDay,
        season_number: 1,
        episode_number: 9,
      },
    }).facts

  it('gives the next and the latest episode', () => {
    const facts = airing(day(3))
    expect(factValue(facts, 'Next episode')).toMatch(/^S1 E9, \d+ \w+ \d{4}$/)
    expect(factValue(facts, 'Latest episode')).toBe('S1 E8, 21 December 2026')
  })

  it('never calls a past episode, or one of an ended show, the next one', () => {
    expect(factValue(airing(day(-1)), 'Next episode')).toBeUndefined()
    expect(factValue(airing(day(3), 'Ended'), 'Next episode')).toBeUndefined()
  })
})
