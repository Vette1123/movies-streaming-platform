import { describe, expect, it } from 'vitest'

import { yearIntro } from '@/lib/year-intro'

describe('yearIntro', () => {
  const line = 'Ranked by votes.'

  it('names the top five, so no two years read alike', () => {
    expect(
      yearIntro('1999', 'movies', ['A', 'B', 'C', 'D', 'E', 'F'], line)
    ).toBe(
      'The most voted movies of 1999 are A, B, C, D and E. Ranked by votes.'
    )
  })

  it('keeps the plain line when the build got no list', () => {
    expect(yearIntro('2027', 'series', [], line)).toBe(line)
    expect(yearIntro('2027', 'series', ['Only One'], line)).toBe(line)
  })
})
