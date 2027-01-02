import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { byReleaseDate, collectionIntro } from '@/lib/collection-intro'
import { scoreText } from '@/lib/media'

/**
 * GSC filed 24 /collection/<id> pages as "Crawled - currently not indexed"
 * (2026-11-27): each carried the name, TMDB's one-line overview and a poster
 * grid. The intro states what the franchise holds, from the parts already fetched.
 */
const part = (
  title: string,
  release_date: string,
  vote_average = 0,
  vote_count = 0
) => ({ title, release_date, vote_average, vote_count })

describe('the franchise page', () => {
  it('lists films in release order, an undated one last', () => {
    const films = [
      part('Undated', ''),
      part('Second', '2003-05-15'),
      part('First', '1999-03-31'),
    ]
    expect(films.sort(byReleaseDate).map((f) => f.title)).toEqual([
      'First',
      'Second',
      'Undated',
    ])
  })

  // TMDB sends 0 for "nobody has voted"; the chip printed "0.0".
  it('never prints a score nobody gave', () => {
    expect(scoreText(0)).toBeNull()
    expect(scoreText(null)).toBeNull()
    expect(scoreText(Number.NaN)).toBeNull()
    expect(scoreText(8)).toBe('8.0')
  })

  // GSC, 2026-12-22: 25 of 56 franchise pages crawled and not indexed. A film's
  // name was only in its poster's alt text, on a page about those films.
  it('prints each film name as text, and says it is a collection page', () => {
    const view = readFileSync(
      'components/collection/collection-view.tsx',
      'utf8'
    )
    expect(view).toMatch(/<h2[^>]*>\s*\{film\.title\}/)
    expect(view).toContain('<FilmCaption film={movie} />')
    expect(view).toContain('collectionPageJsonLd({')
  })
})

describe('collectionIntro', () => {
  it('names the span, the first and latest film, and the best rated', () => {
    expect(
      collectionIntro('The Matrix Collection', [
        part('The Matrix Reloaded', '2003-05-15', 7.0, 11000),
        part('The Matrix', '1999-03-31', 8.2, 26000),
        part('The Matrix Resurrections', '2021-12-16', 6.4, 6000),
        part('The Matrix Revolutions', '2003-11-05', 6.7, 9000),
      ])
    ).toBe(
      'The Matrix Collection spans 4 movies from 1999 to 2021, ' +
        'starting with The Matrix and ending with The Matrix Resurrections. ' +
        'The best rated on TMDB is The Matrix at 8.2/10. ' +
        "They are listed below in release order with their ratings. Each movie's page has its cast and where to watch it."
    )
  })

  it('reads naturally for one film, or several in one year', () => {
    expect(collectionIntro('Solo Saga', [part('Solo', '2018-05-15')])).toBe(
      'Solo Saga holds 1 movie so far, Solo (2018). ' +
        'It is listed below with its rating. Its own page has the cast and where to watch it.'
    )
    expect(
      collectionIntro('Twins', [
        part('A', '2020-01-01'),
        part('B', '2020-06-01'),
      ])
    ).toContain('spans 2 movies from 2020, starting with A and ending with B.')
  })

  // Air Bud Returns is dated 2027, and the page said it was already released.
  it('does not call an announced film released', () => {
    expect(
      collectionIntro('Air Bud Collection', [
        part('Air Bud', '1997-08-01'),
        part('Air Bud Returns', '2027-01-22'),
      ])
    ).not.toContain('released')
  })

  it('skips a rating nobody voted on, and an undated sequel cannot be the latest', () => {
    const text = collectionIntro('Saga', [
      part('One', '2010-01-01', 9.9, 3),
      part('Two', '2012-01-01'),
      part('Three', ''),
    ])
    expect(text).toContain(
      'spans 3 movies from 2010 to 2012, starting with One and ending with Two.'
    )
    expect(text).not.toContain('best rated')
  })

  it('falls back to a plain line when no part has a date or there are no parts', () => {
    expect(collectionIntro('Saga', [part('X', ''), part('Y', '')])).toBe(
      "Saga holds 2 movies. They are listed below with their ratings. Each movie's page has its cast and where to watch it."
    )
    expect(collectionIntro('Empty', [])).toBe('')
    expect(
      collectionIntro('Saga', [part('Solo', '2018-05-15'), part('Next', '')])
    ).toContain('Saga holds 2 movies, starting with Solo (2018).')
  })
})
