import {
  missingWords,
  pageWords,
  queryGaps,
  wordGaps,
} from '@/scripts/lib/query-gaps.mjs'
import { describe, expect, it } from 'vitest'

const html =
  '<title>The Rules</title><meta name="description" content="A Thai drama in 8 episodes"/>' +
  '<script>const trailer = 1</script><style>.netflix{}</style>' +
  '<p>The Forgotten Concubine&#x27;s <b>Revenge</b> ended on 9 December 2026. Verônica com K</p>' +
  '<p>Spider-Man and X-Men series, movies and comedies, released as ดูหนัง</p>'
const page = pageWords(html)

describe('pageWords', () => {
  it('reads text, title and description, never code or styles', () => {
    for (const word of ['rules', 'thai', 'revenge', 'december'])
      expect(page).toContain(word)
    for (const word of ['trailer', 'netflix', 'const'])
      expect(page).not.toContain(word)
  })
})

describe('missingWords', () => {
  it('names what the page never says and skips filler', () => {
    expect(
      missingWords('when will the rules thai trailer premiere date', page)
    ).toEqual(['trailer', 'premiere', 'date'])
  })

  it('keeps the marks that are part of a letter', () => {
    expect(missingWords('หนังใหม่', page)).toEqual(['หนังใหม่'])
  })

  // The first runs called these gaps on 2027-01-02; the page says every one of them.
  it.each([
    'forgotten concubine revenge',
    'the rules2026',
    'the rules泰剧',
    'veronica com k',
    'rules episode',
    'spiderman serie',
    'xmen movie',
    'comedy releasing',
    'ดูหนัง',
  ])('"%s" is already answered', (query) => {
    expect(missingWords(query, page)).toEqual([])
  })
})

const row = (
  path: string,
  query: string,
  impressions: number,
  position = 8
) => ({
  page: path,
  query,
  impressions,
  position,
})

describe('queryGaps and wordGaps', () => {
  const text = new Map([
    ['/a', page],
    ['/b', pageWords('<p>Gunshot</p>')],
  ])
  const gaps = queryGaps(
    [
      row('/a', 'the rules trailer', 8),
      row('/b', 'gunshot trailer', 3),
      row('/b', 'gunshot netflix', 9),
      row('/b', 'gunshot', 50),
      row('/a', 'rules plot', 40, 71),
      row('/gone', 'anything else', 99),
    ],
    text
  )

  it('groups by page, most seen first, without deep positions and unread pages', () => {
    expect(gaps.map((g) => [g.page, g.impressions])).toEqual([
      ['/b', 12],
      ['/a', 8],
    ])
    expect(gaps[0].queries.map((q) => q.missing)).toEqual([
      ['netflix'],
      ['trailer'],
    ])
  })

  // Bing answers per week: one search came out five times and crowded out the others.
  it('adds up the weeks of one search, with the position weighted by what was seen', () => {
    const [gap] = queryGaps(
      [
        row('/b', 'gunshot plot', 30, 10),
        row('/b', 'gunshot plot', 10, 50),
        row('/b', 'gunshot cast', 1, 41),
      ],
      text
    )
    expect(gap.impressions).toBe(40)
    expect(gap.queries).toEqual([
      { ...row('/b', 'gunshot plot', 40, 20), missing: ['plot'] },
    ])
  })

  it('puts the word most pages lack before the word most searches have', () => {
    expect(wordGaps(gaps)).toEqual([
      {
        word: 'trailer',
        pages: 2,
        impressions: 11,
        example: 'gunshot trailer',
      },
      { word: 'netflix', pages: 1, impressions: 9, example: 'gunshot netflix' },
    ])
  })
})
