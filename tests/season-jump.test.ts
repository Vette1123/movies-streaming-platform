import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { seasonEpisodesQuery } from '@/hooks/use-season-episodes'

const SERIES = 1399
const seasonOne = [{ id: 1, episode_number: 2, name: 'The Kingsroad' }]

/** Season 1 is on screen, then the list is asked for season 3. */
function openSeasonThree(keepPrevious: boolean) {
  const client = new QueryClient()
  client.setQueryData(['season-episodes', SERIES, '1'], seasonOne)
  const observer = new QueryObserver(
    client,
    seasonEpisodesQuery(SERIES, '1', keepPrevious)
  )
  const stop = observer.subscribe(() => {})
  observer.setOptions(seasonEpisodesQuery(SERIES, '3', keepPrevious))
  const { data, isLoading, isPlaceholderData } = observer.getCurrentResult()
  stop()
  client.clear()
  return { data, isLoading, isPlaceholderData }
}

// 2026-12-28: season 1 travels in the page, so it was there before the season a
// returning viewer had stopped in. Its cards stood under "Season 3", dimmed,
// with "Continue" on S1E2.
describe('the season list while another season loads', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is empty when the page jumped there by itself', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    expect(openSeasonThree(false)).toEqual({
      data: undefined,
      isLoading: true,
      isPlaceholderData: false,
    })
  })

  it('keeps the old season, marked stale, when a tab was pressed', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    expect(openSeasonThree(true)).toEqual({
      data: seasonOne,
      isLoading: false,
      isPlaceholderData: true,
    })
  })

  it('only a pressed tab counts as picked', () => {
    const handler = readFileSync('hooks/use-episode-handler.ts', 'utf8')
    expect(handler).toContain(
      'useSeasonEpisodes(seriesID, selectedSeason, picked)'
    )
    expect(handler.match(/setPicked\(true\)/g)).toHaveLength(1)
    expect(handler).toMatch(
      /const selectSeason = [\s\S]*?setPicked\(true\)[\s\S]*?\}, \[\]\)/
    )
  })
})
