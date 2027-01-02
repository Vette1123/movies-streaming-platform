import { describe, expect, it } from 'vitest'

import type { SeriesDetails } from '@/types/series-details'
import {
  buildTitleProse,
  formatRuntime,
  seriesProse,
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
    expect(t).toContain('has 8 seasons and 73 episodes so far.')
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
    expect(t).toContain(
      'The next episode is S1 E9, and its release date is 28 December 2026.'
    )
    expect(t).not.toContain('more episodes may follow')
    expect(
      text(buildTitleProse({ ...running, status: 'Ended' }))
    ).not.toContain('next episode')
  })

  // 111 pages and 2,034 searches read on 2026-12-27: series pages were found by
  // "chinese drama" (104 impressions), "cdrama" (84) and "how many episodes"
  // (59), and said none of the three.
  it('names the kind of drama and answers how many episodes there are', () => {
    const cdrama: TitleProseInput = {
      kind: 'tv',
      id: 319087,
      title: 'Desire in Reverie',
      date: '2026-12-01',
      endDate: '2026-12-08',
      genres: ['Drama'],
      countries: ['CN'],
      network: 'Tencent Video',
      status: 'Ended',
      seasons: 1,
      episodes: 24,
      today: '2026-12-27',
    }
    const t = text(buildTitleProse(cdrama))
    expect(t).toContain('a Chinese drama TV series (cdrama)')
    expect(t).toContain('1 December 2026 on Tencent Video')
    expect(t).toContain(
      'How many episodes are there in total? Desire in Reverie ran for 1 season and 24 episodes, and ended on 8 December 2026.'
    )
    // "this city never sleeps hkdrama": Bing, 2027-01-02.
    expect(
      text(
        buildTitleProse({ ...cdrama, countries: ['HK'], network: 'TVB Jade' })
      )
    ).toContain('a Hong Kong drama TV series (hkdrama)')
    const thai = text(buildTitleProse({ ...cdrama, countries: ['TH'] }))
    expect(thai).toContain('a Thai drama TV series')
    expect(thai).not.toContain('(')
    const anime = {
      ...cdrama,
      countries: ['JP'],
      genres: ['Animation', 'Drama'],
    }
    expect(text(buildTitleProse(anime))).not.toContain('jdrama')
  })

  it('never puts a title that is not out yet in the past', () => {
    const today = '2026-12-27'
    for (const id of [0, 1, 2]) {
      const film = text(
        buildTitleProse({ ...movie, id, date: '2027-01-05', today })
      )
      expect(film).toContain('Its release date is 5 January 2027')
      expect(film).not.toMatch(/Released on|came out|released on/)
      const show = text(
        buildTitleProse({
          ...tv,
          id,
          date: '2027-01-05',
          endDate: '',
          status: 'In Production',
          seasons: 1,
          episodes: 12,
          today,
        })
      )
      expect(show).toContain('Its release date is 5 January 2027')
      expect(show).toContain('is listed with 1 season and 12 episodes.')
      expect(show).not.toMatch(/First aired|premiered|so far|ran for/)
    }
  })

  // TMDB files a series as "Returning" before its first episode has aired.
  it('does not call a series returning, or counted so far, before it starts', () => {
    const soon = text(
      buildTitleProse({
        ...tv,
        date: '2027-01-04',
        status: 'Returning Series',
        today: '2026-12-27',
      })
    )
    expect(soon).not.toContain('still returning')
    const undated = text(
      buildTitleProse({ ...tv, date: '', endDate: '', status: 'Planned' })
    )
    expect(undated).toContain('is listed with 8 seasons and 73 episodes.')
  })

  it('says once that a series was cancelled, and when it stopped', () => {
    const t = text(buildTitleProse({ ...tv, status: 'Canceled' }))
    expect(t).toContain('It was cancelled after its last episode on')
    expect(t.match(/cancelled/g)).toHaveLength(1)
    const uncounted = text(
      buildTitleProse({ ...tv, status: 'Canceled', seasons: 0, episodes: 0 })
    )
    expect(uncounted).toContain('cancelled')
  })

  it("writes TMDB's joined genres as words, not with an ampersand", () => {
    const genres = ['Action & Adventure', 'Sci-Fi & Fantasy', 'Animation']
    const t = text(buildTitleProse({ ...tv, genres }))
    expect(t).toContain('action-adventure, sci-fi fantasy and animated')
    expect(t).not.toContain('&')
  })

  // Brooklyn Nine-Nine lists [NBC, FOX] and premiered on FOX.
  it('names the premiere network only when there is one to name', () => {
    const show = (...networks: string[]) =>
      text(
        seriesProse(
          {
            id: 48891,
            name: 'Brooklyn Nine-Nine',
            first_air_date: '2013-09-17',
            networks: networks.map((name) => ({ name })),
          } as unknown as SeriesDetails,
          undefined,
          [],
          []
        )
      )
    expect(show('NBC', 'FOX')).not.toContain('NBC')
    expect(show('HBO')).toContain('17 September 2013 on HBO')
  })

  it('gives a film its release date and country, whatever the wording', () => {
    for (const id of [0, 1, 2]) {
      const t = text(buildTitleProse({ ...movie, id, countries: ['JP'] }))
      expect(t).toContain('15 October 1999')
      expect(t).toContain('a Japanese drama and thriller film')
    }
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
