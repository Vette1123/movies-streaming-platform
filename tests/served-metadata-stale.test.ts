import { describe, expect, it } from 'vitest'

import { headIsStale } from '@/hooks/use-served-metadata'

// Next's metadata outlet commits after hydration. When a tail page's data was
// already in hand (inlined for Googlebot) our head went in first and Next's
// generic title and a second og:title went on top (2026-12-03, workerd).
const want = {
  canonical: 'https://www.reely.space/movies/1359867',
  documentTitle: 'The Christmas Charade (2024) | Reely',
  ogTitle: 'The Christmas Charade (2024)',
}
const served = {
  documentTitle: want.documentTitle,
  ogTitles: [want.ogTitle],
  canonicals: [want.canonical],
}

describe('served head staleness', () => {
  it('is current once our writes are the last ones', () => {
    expect(headIsStale(served, want)).toBe(false)
  })

  it('is stale after Next writes the generic title and a second og:title', () => {
    expect(
      headIsStale(
        {
          documentTitle: 'Reely — Movie & TV Show Tracker',
          ogTitles: [want.ogTitle, 'Reely — Movie & TV Show Tracker'],
          canonicals: [want.canonical],
        },
        want
      )
    ).toBe(true)
  })

  it('is stale when the homepage canonical comes back', () => {
    expect(
      headIsStale(
        { ...served, canonicals: [want.canonical, 'https://www.reely.space/'] },
        want
      )
    ).toBe(true)
  })

  it('checks only the canonical before the data arrives', () => {
    expect(
      headIsStale(
        { ...served, documentTitle: 'Reely — Movie & TV Show Tracker' },
        { canonical: want.canonical }
      )
    ).toBe(false)
  })
})
