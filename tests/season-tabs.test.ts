import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { Season } from '@/types/series-details'
import {
  episodesShownAtFirst,
  seasonMeta,
  seasonPlaceholder,
  seasonTabsOf,
  stepTab,
} from '@/lib/season-tabs'

const season = (n: number, name: string, count = 10): Season => ({
  air_date: `20${10 + n}-01-01`,
  episode_count: count,
  id: n,
  name,
  overview: '',
  poster_path: null,
  season_number: n,
  vote_average: 0,
})

describe('seasonTabsOf', () => {
  it('drops the specials and numbers custom names', () => {
    const tabs = seasonTabsOf([
      season(0, 'Specials'),
      season(1, 'Season 1', 7),
      season(2, 'Book Two: Earth', 20),
    ])
    expect(tabs.map((tab) => tab.label)).toEqual(['Season 1', 'Season 2'])
    expect(tabs[1]).toMatchObject({ season: 2, episodeCount: 20 })
  })

  it('survives a payload with no seasons', () => {
    expect(seasonTabsOf(undefined)).toEqual([])
  })
})

describe('stepTab', () => {
  it('wraps the arrows and jumps on Home/End', () => {
    expect(stepTab(4, 'ArrowRight', 5)).toBe(0)
    expect(stepTab(0, 'ArrowLeft', 5)).toBe(4)
    expect(stepTab(2, 'Home', 5)).toBe(0)
    expect(stepTab(2, 'End', 5)).toBe(4)
  })

  it('leaves every other key to the browser', () => {
    expect(stepTab(1, 'Enter', 5)).toBeNull()
    expect(stepTab(1, 'Tab', 5)).toBeNull()
    expect(stepTab(0, 'ArrowRight', 0)).toBeNull()
  })
})

describe('seasonMeta', () => {
  it('says how many episodes and which year', () => {
    expect(seasonMeta(seasonTabsOf([season(1, 'Season 1', 7)])[0])).toBe(
      '7 episodes · 2011'
    )
    expect(seasonMeta(seasonTabsOf([season(2, 'Season 2', 1)])[0])).toBe(
      '1 episode · 2012'
    )
    expect(seasonMeta(undefined)).toBe('')
  })
})

describe('episodesShownAtFirst', () => {
  it('opens an ordinary season whole', () => {
    expect(episodesShownAtFirst(13, -1)).toBe(13)
    expect(episodesShownAtFirst(16, -1)).toBe(16)
  })

  it('folds a long season, but never past the episode you are on', () => {
    expect(episodesShownAtFirst(24, -1)).toBe(12)
    expect(episodesShownAtFirst(24, 19)).toBe(23)
    expect(episodesShownAtFirst(24, 22)).toBe(24)
  })
})

// The placeholder was eight cards for every season. A ten-episode one grew by
// 274px on a phone when its list landed, so a refresh lower down jumped.
describe('seasonPlaceholder', () => {
  it('stands in for the cards the list will open on', () => {
    expect(seasonPlaceholder(10)).toEqual({ cards: 10, showAll: false })
    expect(seasonPlaceholder(24)).toEqual({ cards: 12, showAll: true })
    expect(seasonPlaceholder(24, 20)).toEqual({ cards: 23, showAll: true })
  })

  it('never draws nothing, and guesses when the length is unknown', () => {
    expect(seasonPlaceholder(0).cards).toBe(1)
    expect(seasonPlaceholder(undefined).cards).toBe(8)
  })

  it('shares its geometry with the real card', () => {
    const source = readFileSync('components/series/episodes.tsx', 'utf8')
    for (const box of [
      'EPISODE_GRID',
      'EPISODE_CARD',
      'STILL_BOX',
      'TEXT_COLUMN',
      'TITLE_TEXT',
      'OVERVIEW_TEXT',
    ])
      // The definition, the card and the placeholder.
      expect(source.split(box).length - 1, box).toBe(3)
  })

  it('lets the still fill its card once the text sits under it', () => {
    const source = readFileSync('components/series/episodes.tsx', 'utf8')
    expect(source).toMatch(/max-w-\[45%\][^']*sm:w-full sm:max-w-none/)
  })

  it('puts the still above the text when a large font leaves no room', () => {
    const source = readFileSync('components/series/episodes.tsx', 'utf8')
    expect(source).toMatch(/EPISODE_GRID =\s*'@container /)
    expect(source).toMatch(/EPISODE_CARD = '[^']*@max-\[12rem\]:flex-col/)
    expect(source).toMatch(/STILL_BOX =\s*'[^']*@max-\[12rem\]:max-w-none/)
  })
})
