import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  withoutEpisodes,
  type EpisodeCompletionMeta,
} from '@/hooks/use-completed-media'
import type { WatchedItem } from '@/hooks/use-local-storage'
import { tabRow } from '@/components/series/selector'

const item = (over: Partial<WatchedItem>): WatchedItem => ({
  id: 1399,
  type: 'series',
  title: 'Game of Thrones',
  overview: '',
  backdrop_path: '',
  poster_path: '',
  season: 1,
  episode: 1,
  added_at: '2026-12-28T00:00:00.000Z',
  modified_at: '2026-12-28T00:00:00.000Z',
  ...over,
})
const meta = (episode: number): EpisodeCompletionMeta => ({
  showId: 1399,
  season: 1,
  episode,
  seriesName: 'Game of Thrones',
  overview: '',
  backdrop_path: '',
  poster_path: '',
})

// Playing episode 10 ticks the nine before it. The Undo takes back those nine
// and nothing else.
describe('undoing the episodes a jump ticked', () => {
  it('removes only the named episodes of that show and season', () => {
    const kept = [
      item({ episode: 3 }),
      item({ season: 2, episode: 1 }),
      item({ id: 1396, episode: 1 }),
      // A film can carry the same number as a series.
      item({ type: 'movie', season: undefined, episode: undefined }),
    ]
    const ticked = [item({ episode: 1 }), item({ episode: 2 })]
    expect(withoutEpisodes([...ticked, ...kept], [meta(1), meta(2)])).toEqual(
      kept
    )
  })

  it('offers it for a jump, not for somebody watching in order', () => {
    const list = readFileSync('components/series/episodes.tsx', 'utf8')
    expect(list).toMatch(
      /if \(ticked\.length > 1\) \{\s*toast\([\s\S]*?unmarkEpisodes\(ticked\)/
    )
  })

  it('reads the list as it is when Undo is pressed', () => {
    const hook = readFileSync('hooks/use-completed-media.ts', 'utf8')
    expect(hook).toContain(
      'setCompletedItems((current) => withoutEpisodes(current, metas))'
    )
  })
})

// 67 seasons wrapped into seven rows on a wide screen.
describe('the season tabs of a very long show', () => {
  it('stop growing past 24 seasons, and only then', () => {
    expect(tabRow(24)).not.toContain('max-h-')
    expect(tabRow(67)).toContain('sm:max-h-46')
  })

  it('are as tall while loading as they are after', () => {
    expect(
      readFileSync('components/series/season-navigator.tsx', 'utf8')
    ).toContain("cn(tabRow(tabs.length), 'animate-pulse')")
  })
})

describe('the episode list for a keyboard or a remote', () => {
  const list = readFileSync('components/series/episodes.tsx', 'utf8')

  // pointer-events-none stops a mouse only: Enter on a card of the season just
  // left played it and saved it under the season just picked.
  it('cannot play a card of the season just left', () => {
    expect(list).toContain('inert={isSeasonStale}')
  })

  it('keeps its place when a pressed button leaves the page', () => {
    expect(list).toMatch(/const showAll = [\s\S]*?querySelector\('button'\)/)
    expect(list).toMatch(/const showFewer = [\s\S]*?tab\?\.focus\(/)
    // An episode that has not aired has no button but the one that goes.
    expect(list).toMatch(
      /button !== event\.currentTarget[\s\S]*?\(other \?\? card\)\?\.focus\(\)[\s\S]*?onReveal\(\)/
    )
    expect(list).toMatch(/<li\s+key=\{episode\.id\}\s+tabIndex=\{-1\}/)
  })
})
