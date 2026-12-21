import { describe, expect, it } from 'vitest'

import type { Movie } from '@/types/movie-result'
import { personCredits } from '@/lib/person-credits'

const credit = (id: number, votes: number, extra: object = {}) =>
  ({ id, vote_count: votes, media_type: 'movie', ...extra }) as Movie

const ids = (credits: Movie[]) => credits.map((c) => `${c.media_type}-${c.id}`)

describe('personCredits', () => {
  // /person/947 listed Saturday Night Live and none of the films he scored.
  it('leads a composer with the films scored, not the shows visited', () => {
    const credits = personCredits(
      {
        cast: [
          credit(1, 90_000, {
            media_type: 'tv',
            genre_ids: [10767],
            character: 'Self - Musical Guest',
          }),
          credit(2, 500, { character: 'Self' }),
        ],
        crew: [
          credit(3, 100, { department: 'Sound', job: 'Music' }),
          credit(4, 40_000, { department: 'Sound', job: 'Music' }),
          credit(5, 70_000, { department: 'Production', job: 'Producer' }),
        ],
      },
      'Sound',
      24
    )
    expect(ids(credits)).toEqual(['movie-4', 'movie-3', 'movie-5', 'movie-2'])
  })

  it('drops an actor’s chat-show visits but keeps a host’s own show', () => {
    const talk = { media_type: 'tv', genre_ids: [10767] }
    const cast = [
      credit(1, 9000, { ...talk, character: 'Self' }),
      credit(2, 100, { character: 'Tyler' }),
      credit(3, 800, { ...talk, character: 'Self - Host' }),
    ]
    expect(ids(personCredits({ cast }, 'Acting', 2))).toEqual([
      'tv-3',
      'movie-2',
    ])
  })

  it('falls back to visits rather than an empty page', () => {
    const cast = [credit(1, 9, { genre_ids: [10767], character: 'Self' })]
    expect(personCredits({ cast }, 'Acting', 24)).toHaveLength(1)
  })

  it('keeps a movie and a series that share an id, and one row per title', () => {
    const cast = [
      credit(7, 10),
      credit(7, 9, { media_type: 'tv' }),
      credit(7, 10),
    ]
    expect(ids(personCredits({ cast }, 'Acting', 24))).toEqual([
      'movie-7',
      'tv-7',
    ])
  })
})
