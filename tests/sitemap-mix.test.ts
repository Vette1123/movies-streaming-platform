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

  it('sees an older file with another day, or a page two files both list', () => {
    expect(
      mixedBuilds(sitemapFacts([movies, url('/tv-shows/3', '2026-12-01')]))
    ).toBe(true)
    const moved = sitemapFacts([movies, url('/movies/1', '2026-12-22')])
    expect(moved.dupes).toBe(1)
    expect(mixedBuilds(moved)).toBe(true)
  })
})
