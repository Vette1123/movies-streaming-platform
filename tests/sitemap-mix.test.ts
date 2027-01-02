import { mixedBuilds, sitemapFacts } from '@/scripts/lib/sitemap-mix.mjs'
import { describe, expect, it } from 'vitest'

import * as ledger from '@/lib/sitemap-ledger'

const url = (path: string, day?: string) =>
  `<url><loc>https://x.test${path}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`

const core = url('/') + url('/movies')
const movies = url('/movies/1', '2026-12-22') + url('/person/2', '2026-12-22')

describe('sitemapFacts', () => {
  it('is quiet when every file is from one build, dateless list pages included', () => {
    const facts = sitemapFacts([core, movies])
    expect(facts).toMatchObject({ titles: 2, undated: 0, dupes: 0 })
    expect(mixedBuilds(facts)).toBe(false)
  })

  it('sees an older file that has no dates', () => {
    const facts = sitemapFacts([movies, url('/tv-shows/3')])
    expect(facts.undated).toBe(1)
    expect(mixedBuilds(facts)).toBe(true)
  })

  // Series got a day of their own on 2026-12-28 and franchises on 2027-01-02,
  // and each time the check called the live sitemap broken.
  it('lets every kind of page have a day of its own', () => {
    const facts = sitemapFacts([
      movies,
      url('/tv-shows/3', '2026-12-28'),
      url('/collection/4', '2027-01-02'),
    ])
    expect(facts.days).toEqual({
      'films and people': ['2026-12-22'],
      series: ['2026-12-28'],
      franchises: ['2027-01-02'],
    })
    expect(mixedBuilds(facts)).toBe(false)
    const typed = Object.keys(ledger).filter((k) =>
      k.endsWith('PAGES_CHANGED_AT')
    )
    expect(typed).toHaveLength(Object.keys(facts.days).length)
  })

  it('sees an older file with another day, or a page two files both list', () => {
    const series =
      url('/tv-shows/3', '2026-12-28') + url('/collection/4', '2027-01-02')
    for (const old of ['/tv-shows/4', '/movies/4', '/collection/5'])
      expect(
        mixedBuilds(sitemapFacts([movies, series, url(old, '2026-12-01')])),
        old
      ).toBe(true)
    const moved = sitemapFacts([movies, url('/movies/1', '2026-12-22')])
    expect(moved.dupes).toBe(1)
    expect(mixedBuilds(moved)).toBe(true)
  })
})
