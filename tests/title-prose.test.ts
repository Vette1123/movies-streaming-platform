import { describe, expect, it } from 'vitest'

import {
  buildTitleProse,
  formatRuntime,
  MIN_VOTES,
  type TitleProseInput,
} from '@/lib/title-prose'

const movie: TitleProseInput = {
  kind: 'movie',
  id: 550,
  title: 'Fight Club',
  date: '1999-10-15',
  genres: ['Drama', 'Thriller'],
  runtime: 139,
  makers: ['David Fincher'],
  cast: [
    { name: 'Edward Norton', character: 'The Narrator' },
    { name: 'Brad Pitt', character: 'Tyler Durden' },
    { name: 'Helena Bonham Carter', character: 'Marla Singer' },
  ],
  voteAverage: 8.4,
  voteCount: 29000,
  status: 'Released',
  collection: 'Fight Club Collection',
  related: [
    { id: 550, title: 'Fight Club' },
    { id: 680, title: 'Pulp Fiction' },
    { id: 13, title: 'Forrest Gump' },
    { id: 807, title: 'Se7en' },
    { id: 807, title: 'Se7en' },
  ],
}

const tv: TitleProseInput = {
  kind: 'tv',
  id: 1399,
  title: 'Game of Thrones',
  date: '2011-04-17',
  endDate: '2019-05-19',
  genres: ['Sci-Fi & Fantasy', 'Drama'],
  makers: ['David Benioff', 'D. B. Weiss'],
  cast: [{ name: 'Emilia Clarke', character: 'Daenerys Targaryen' }],
  voteAverage: 8.5,
  voteCount: 25000,
  status: 'Ended',
  seasons: 8,
  episodes: 73,
}

const text = (p: ReturnType<typeof buildTitleProse>) => p.paragraphs.join(' ')

describe('buildTitleProse', () => {
  it('writes a full movie page from the data it has', () => {
    const p = buildTitleProse(movie)
    const t = text(p)
    expect(t).toContain('Fight Club')
    expect(t).toContain('1999')
    expect(t).toContain('drama and thriller')
    expect(t).toContain('David Fincher')
    expect(t).toContain('2 hours 19 minutes')
    expect(t).toContain('Edward Norton as The Narrator')
    expect(t).toContain('8.4 out of 10')
    expect(t).toContain('29,000')
    expect(t).toContain('Fight Club Collection')
    expect(p.paragraphs).toHaveLength(3)
  })

  it('links three other titles, never itself or a repeat', () => {
    const p = buildTitleProse(movie)
    expect(p.related.map((r) => r.href)).toEqual([
      '/movies/680',
      '/movies/13',
      '/movies/807',
    ])
    expect(p.relatedLead).toContain('Fight Club')
  })

  it('reads as a series: span, seasons and episodes, tv links', () => {
    const p = buildTitleProse({
      ...tv,
      related: [{ id: 1, title: 'House of the Dragon' }],
    })
    const t = text(p)
    expect(t).toContain('TV series')
    expect(t).toContain('David Benioff and D. B. Weiss')
    expect(t).toContain('8 seasons and 73 episodes')
    expect(t).toMatch(/2011/)
    expect(t).toMatch(/2019/)
    expect(t).not.toMatch(/directed by/)
    expect(p.related[0].href).toBe('/tv-shows/1')
  })

  it('says a running series is still going', () => {
    const t = text(
      buildTitleProse({
        ...tv,
        id: 1400,
        status: 'Returning Series',
        endDate: '',
      })
    )
    expect(t).toContain('has aired since 2011')
    expect(t).toContain('still returning')
  })

  // Bing sends people to series that are airing now, and "episode 9 release
  // date" is what they typed; the page only said more episodes may follow.
  it('names the next episode and its date once TMDB has dated it', () => {
    const running = {
      ...tv,
      status: 'Returning Series',
      nextEpisode: { code: 'S1 E9', date: '2026-12-28' },
    }
    const t = text(buildTitleProse(running))
    expect(t).toContain('The next episode, S1 E9, is due on 28 December 2026.')
    expect(t).not.toContain('more episodes may follow')
    expect(
      text(buildTitleProse({ ...running, status: 'Ended' }))
    ).not.toContain('next episode')
  })

  it('survives sparse data with no broken sentence', () => {
    const p = buildTitleProse({ kind: 'movie', id: 7, title: 'Obscure' })
    const t = text(p)
    expect(t).toBe('Obscure is a film.')
    expect(p.related).toEqual([])
    expect(p.relatedLead).toBe('')
    expect(t).not.toMatch(/undefined|null|NaN|,\s*\.|\s\./)
  })

  it('drops the cast sentence when nobody is billed', () => {
    const p = buildTitleProse({ ...movie, cast: [] })
    expect(text(p)).not.toContain('Edward Norton')
  })

  it('names cast without roles when no character is known', () => {
    const t = text(
      buildTitleProse({
        ...movie,
        cast: [{ name: 'A One' }, { name: 'B Two' }],
      })
    )
    expect(t).toContain('A One and B Two')
    expect(t).not.toMatch(/[a-z] as [A-Z]/)
  })

  it('suppresses the score below the vote threshold', () => {
    const t = text(
      buildTitleProse({ ...movie, voteCount: MIN_VOTES - 1, voteAverage: 9.9 })
    )
    expect(t).not.toContain('9.9')
    expect(t).not.toContain('TMDB')
    const shown = text(
      buildTitleProse({ ...movie, voteCount: MIN_VOTES, voteAverage: 6.3 })
    )
    expect(shown).toContain('6.3 out of 10')
  })

  it('varies wording across ids but stays stable for one id', () => {
    const variants = new Set(
      [1, 2, 3, 4, 5, 6].map((id) => text(buildTitleProse({ ...movie, id })))
    )
    expect(variants.size).toBeGreaterThan(2)
    expect(text(buildTitleProse(movie))).toBe(text(buildTitleProse(movie)))
  })
})

describe('formatRuntime', () => {
  it('formats hours and minutes, and empties on nothing', () => {
    expect(formatRuntime(60)).toBe('1 hour')
    expect(formatRuntime(45)).toBe('45 minutes')
    expect(formatRuntime(0)).toBe('')
    expect(formatRuntime(undefined)).toBe('')
  })
})
