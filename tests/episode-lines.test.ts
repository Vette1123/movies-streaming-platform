import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { readsHtmlOnly } from '@/lib/inline-payload'
import { episodeLines } from '@/lib/seo-facts'

// 2026-12-29: the season reached Bing as JSON inside a <script>, which is not
// text. Bing fetched 5,690 title pages that day and ran our scripts on about 1%.
const BINGBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/136.0.0.0 Safari/537.36'
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'

describe('the opening season as text', () => {
  it('names each episode and its date', () => {
    expect(
      episodeLines([
        { episode_number: 1, name: 'Winter Is Coming', air_date: '2011-04-17' },
        { episode_number: 2, name: ' The  Kingsroad ', air_date: null },
      ])
    ).toEqual([
      'Episode 1: Winter Is Coming, 17 April 2011',
      'Episode 2: The Kingsroad',
    ])
  })

  it('does not say the number twice when TMDB has no real name', () => {
    expect(
      episodeLines([
        { episode_number: 5, name: 'Episode 5', air_date: '2024-03-12' },
        { episode_number: 6, name: '', air_date: '' },
      ])
    ).toEqual(['Episode 5, 12 March 2024', 'Episode 6'])
  })

  it('is empty without episodes', () => {
    expect(episodeLines(undefined)).toEqual([])
    expect(episodeLines([])).toEqual([])
  })

  it('goes to the crawlers that read HTML, never to a browser', () => {
    expect(readsHtmlOnly(BINGBOT)).toBe(true)
    expect(readsHtmlOnly('DuckDuckBot/1.1; (+http://duckduckgo.com)')).toBe(
      true
    )
    expect(readsHtmlOnly(CHROME)).toBe(false)
    expect(readsHtmlOnly(null)).toBe(false)
  })

  it('is written into tail pages, escaped, and into prerendered ones', () => {
    const worker = readFileSync('cloudflare/worker.js', 'utf8')
    expect(worker).toContain('${episodeBlock(meta.episodes)}')
    expect(worker).toMatch(/const episodeBlock = [\s\S]+?escapeHtml\(line\)/)
    expect(worker).toContain('episodes: episodeLines(season?.episodes)')

    const page = readFileSync('app/tv-shows/[id]/(tv-details)/page.tsx', 'utf8')
    // The text has its own limit: a season too long to carry is still named.
    expect(page).toMatch(
      /episodeLines\(\s*openingSeason\?\.episodes\.slice\(0, OPENING_SEASON_MAX\)/
    )
    expect(page).toContain('openingEpisodes={openingEpisodes}')
    expect(page).toContain(
      '{openingSeason && carriesOpeningSeason(seriesDetails.seasons) && ('
    )
    // Outside the aria-hidden skeleton, or a screen reader waits in silence.
    const navigator = readFileSync(
      'components/series/season-navigator.tsx',
      'utf8'
    )
    expect(navigator.indexOf('className="sr-only"')).toBeGreaterThan(0)
    expect(navigator.indexOf('className="sr-only"')).toBeLessThan(
      navigator.indexOf('<div aria-hidden>')
    )
  })

  // Almost every tail id is asked for once, so storing its season only to read
  // it straight back was CPU spent for nobody.
  it('does not go through the cache on its way into a tail page', () => {
    const worker = readFileSync('cloudflare/worker.js', 'utf8')
    const page = worker.slice(
      worker.indexOf('async function handleDetailFallback')
    )
    const body = page.slice(0, page.indexOf('\n}\n'))
    expect(body).toContain('getOpeningSeason(Number(id), title?.seasons)')
    expect(body).not.toContain('seasonPayload(')
  })
})
