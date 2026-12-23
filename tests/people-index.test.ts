import { getPeopleWithPages } from '@/services/people'
import { describe, expect, it } from 'vitest'

import { groupByInitial, initialOf, PORTRAITS } from '@/lib/people-index'

describe('the people hub', () => {
  it('files names by first letter, accents folded, other scripts last', () => {
    expect(initialOf('Élodie Yung')).toBe('E')
    expect(initialOf(' zoe')).toBe('Z')
    expect(initialOf('유아인')).toBe('#')
    const groups = groupByInitial([
      { name: '유아인' },
      { name: 'Bo Li' },
      { name: 'Élodie' },
      { name: 'Ann' },
      { name: 'Bea' },
    ])
    expect(groups.map((g) => [g.initial, g.people.map((p) => p.name)])).toEqual(
      [
        ['A', ['Ann']],
        ['B', ['Bea', 'Bo Li']],
        ['E', ['Élodie']],
        ['#', ['유아인']],
      ]
    )
  })

  // 1.9 KB a portrait and 0.4 KB a name, measured on the built page. Google
  // reads the first 2 MB and drops the rest.
  it('stays under the 2 MB Google reads, with everybody still linked', () => {
    const people = getPeopleWithPages()
    const named = groupByInitial(people.slice(PORTRAITS)).flatMap(
      (group) => group.people
    )
    expect(PORTRAITS + named.length).toBe(people.length)
    expect(PORTRAITS * 1.9 + named.length * 0.4).toBeLessThan(1700)
  })
})
