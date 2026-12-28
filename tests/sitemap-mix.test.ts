import { mixedBuilds, sitemapFacts } from '@/scripts/lib/sitemap-mix.mjs'
import { describe, expect, it } from 'vitest'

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

  // Series got their episodes on another day than the rest changed, and the
  // check called the live sitemap broken (2026-12-28).
  it('lets series pages have a day of their own', () => {
    const facts = sitemapFacts([movies, url('/tv-shows/3', '2026-12-28')])
    expect(facts).toMatchObject({
      seriesDays: ['2026-12-28'],
      otherDays: ['2026-12-22'],
    })
    expect(mixedBuilds(facts)).toBe(false)
  })

  it('sees an older file with another day, or a page two files both list', () => {
    const series = url('/tv-shows/3', '2026-12-28')
    for (const old of ['/tv-shows/4', '/movies/4'])
      expect(
        mixedBuilds(sitemapFacts([movies, series, url(old, '2026-12-01')])),
        old
      ).toBe(true)
    const moved = sitemapFacts([movies, url('/movies/1', '2026-12-22')])
    expect(moved.dupes).toBe(1)
    expect(mixedBuilds(moved)).toBe(true)
  })
})
