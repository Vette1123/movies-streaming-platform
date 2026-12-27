import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { isInstallQuiet } from '@/lib/install-nudge'
import type { SeriesProgress } from '@/hooks/use-series-progress'
import { SliderHorizontalListLoader } from '@/components/loaders/slider-horizontal-list-loader'
import { ContinueWatching } from '@/components/series/continue-watching'

// Things that arrive late must land in space already held for them.

const progress = {
  resume: { season: 1, episode: 2, isNext: false },
  completedCount: 1,
  totalEpisodes: 73,
  percent: 1,
  isFinished: false,
  isReady: true,
} as SeriesProgress

const lines = (props: { episodeName?: string; namePending?: boolean }) =>
  renderToStaticMarkup(
    createElement(ContinueWatching, { progress, ...props })
  ).match(/<p\b/g)?.length ?? 0

describe('the resume block', () => {
  // It sits in a bottom-anchored column, so one late line pushed the title and
  // everything over it 28px up the screen, 3.9 seconds in.
  it('is as tall while the episode name loads as once it lands', () => {
    expect(lines({ namePending: true })).toBe(
      lines({ episodeName: 'The Kingsroad' })
    )
  })

  it('leaves no blank line when no name is coming', () => {
    expect(lines({})).toBe(lines({ episodeName: 'The Kingsroad' }) - 1)
  })
})

describe('the rail placeholder', () => {
  const html = renderToStaticMarkup(createElement(SliderHorizontalListLoader))
  const cells = html.match(/class="[^"]*aspect-2\/3[^"]*"/g) ?? []

  it('is the size of the poster it stands in for, at every width', () => {
    const rail = readFileSync('components/main-page/static-rail.tsx', 'utf8')
    const [, size] = rail.match(/'(w-40 [^']*2xl:w-\[\d+px\])'/) ?? []
    expect(size).toBeTruthy()
    expect(cells.length).toBeGreaterThan(0)
    for (const width of size.split(' ').filter((name) => /w-/.test(name)))
      expect(cells[0]).toContain(width)
  })

  it('puts no padding round a poster: 24px a rail, six rails down the page', () => {
    const [, track] = html.split('gap-6 overflow-hidden">')
    expect(track).not.toMatch(/\bp[xytblr]?-\d/)
  })
})

describe('the floating install bar', () => {
  it('stays off the pages it covers', () => {
    for (const path of ['/reels', '/support', '/support/thanks', '/tv'])
      expect(isInstallQuiet(path), path).toBe(true)
  })

  it('still shows on /tv-shows, which only starts like /tv', () => {
    for (const path of ['/', '/tv-shows', '/tv-shows/1399', '/movies', null])
      expect(isInstallQuiet(path), String(path)).toBe(false)
  })
})
