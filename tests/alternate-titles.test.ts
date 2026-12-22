import { describe, expect, it } from 'vitest'

import { alternateTitles } from '@/lib/alternate-titles'
import { personJsonLd } from '@/lib/structured-data'
import { buildTitleProse } from '@/lib/title-prose'

const raw = {
  results: [
    { iso_3166_1: 'BG', title: 'Хартиената къща' },
    { iso_3166_1: 'BR', title: 'La Casa de Papel' },
    { iso_3166_1: 'US', title: 'Money Heist', type: '' },
    { iso_3166_1: 'US', title: 'Paper House', type: '' },
    { iso_3166_1: 'US', title: 'The Outcasts', type: 'Working title' },
    { iso_3166_1: 'TR', title: 'Kağıt Ev', type: 'translate' },
    { iso_3166_1: 'GB', title: 'Y Tŷ Papur' },
    { iso_3166_1: 'FR', title: '  ' },
  ],
}

describe('alternateTitles', () => {
  it('puts the original first, then one name per market, never the page title', () => {
    expect(alternateTitles('Money Heist', 'La casa de papel', raw)).toEqual([
      'La casa de papel',
      'Paper House',
      'Хартиената къща',
      'Y Tŷ Papur',
    ])
  })

  it('stops at six and survives a title with none', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      iso_3166_1: `X${i}`,
      title: `Name ${i}`,
    }))
    expect(alternateTitles('A', 'A', { titles: many })).toHaveLength(6)
    expect(alternateTitles('A', 'A')).toEqual([])
    expect(alternateTitles('A', null, { titles: [] })).toEqual([])
  })
})

describe('names as they really arrive', () => {
  it('drops a shorthand but keeps a short name in another script', () => {
    const titles = [
      { iso_3166_1: 'US', title: 'BB' },
      { iso_3166_1: 'JP', title: '怪物' },
    ]
    expect(alternateTitles('Monster', '', { titles })).toEqual(['怪物'])
  })

  it('separates names that hold commas with semicolons', () => {
    const [first] = buildTitleProse({
      kind: 'movie',
      id: 429,
      title: 'The Good, the Bad and the Ugly',
      aka: ['Il buono, il brutto, il cattivo', 'O Bom, o Mau e o Feio'],
    }).paragraphs
    expect(first).toContain(
      'also known as Il buono, il brutto, il cattivo; O Bom, o Mau e o Feio.'
    )
  })
})

describe('where the other names are printed', () => {
  const base = { kind: 'tv', id: 71446, title: 'Money Heist' } as const

  it('is one sentence of a prerendered page, and absent when there are none', () => {
    const [first] = buildTitleProse({
      ...base,
      aka: ['La casa de papel', 'Paper House'],
    }).paragraphs
    expect(first).toContain(
      'It is also known as La casa de papel and Paper House.'
    )
    expect(buildTitleProse(base).paragraphs.join(' ')).not.toContain(
      'also known'
    )
  })
})

describe('personJsonLd', () => {
  it('ties the page to the person on TMDB and IMDb, with their other names', () => {
    const node = personJsonLd({
      id: 287,
      name: 'Brad Pitt',
      imdbId: 'nm0000093',
      alternateNames: ['Brad Pitt', 'Бред Питт'],
    })
    expect(node.sameAs).toEqual([
      'https://www.themoviedb.org/person/287',
      'https://www.imdb.com/name/nm0000093/',
    ])
    expect(node.alternateName).toEqual(['Бред Питт'])
  })

  it('claims no IMDb page it was not given', () => {
    const node = personJsonLd({ id: 1, name: 'Jo', imdbId: '' })
    expect(node.sameAs).toEqual(['https://www.themoviedb.org/person/1'])
    expect(node).not.toHaveProperty('alternateName')
  })
})
