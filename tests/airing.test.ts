import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  airingLabel,
  episodeCode,
  unairedEpisode,
  unairedEpisodes,
  unairedTarget,
  withEpisode,
} from '@/lib/airing'

// A fixed "now": 2026-09-22T12:00:00Z — noon UTC, mid-day, so floor-to-UTC
// midnight is unambiguous in either direction of a timezone.
const NOW = Date.parse('2026-09-22T12:00:00Z')

describe('airingLabel', () => {
  it('returns null for missing, empty or unparseable dates', () => {
    expect(airingLabel(undefined, NOW, 0)).toBeNull()
    expect(airingLabel(null, NOW, 0)).toBeNull()
    expect(airingLabel('', NOW, 0)).toBeNull()
    expect(airingLabel('not-a-date', NOW, 0)).toBeNull()
  })

  it('returns null for a date that has already passed', () => {
    expect(airingLabel('2026-09-21', NOW, 0)).toBeNull()
    expect(airingLabel('2026-09-22T00:00:00Z', NOW, 0)).not.toBeNull()
  })

  it('flags today and tomorrow as urgent', () => {
    expect(airingLabel('2026-09-22', NOW, 0)).toEqual({
      label: 'Airs today',
      urgent: true,
    })
    expect(airingLabel('2026-09-23', NOW, 0)).toEqual({
      label: 'Airs tomorrow',
      urgent: true,
    })
  })

  it('counts calendar days apart, not a duration', () => {
    // 01:00 UTC tomorrow is only 13 hours away — still "tomorrow" before the
    // floor, and "today" after it once now crosses midnight.
    const justPastMidnight = Date.parse('2026-09-23T01:00:00Z')
    expect(airingLabel('2026-09-23', justPastMidnight, 0)?.label).toBe(
      'Airs today'
    )
    // 23:00 UTC today is 11 hours before midnight — still "today".
    const lateToday = Date.parse('2026-09-22T23:00:00Z')
    expect(airingLabel('2026-09-22', lateToday, 0)?.label).toBe('Airs today')
  })

  it("counts on the visitor's calendar, not UTC's", () => {
    // 00:30Z on the 23rd is 20:30 on the 22nd in New York (EDT, offset 240):
    // tonight's episode is still "today" there, though UTC has moved on.
    const newYorkEvening = Date.parse('2026-09-23T00:30:00Z')
    expect(airingLabel('2026-09-22', newYorkEvening, 240)?.label).toBe(
      'Airs today'
    )
    expect(airingLabel('2026-09-23', newYorkEvening, 240)?.label).toBe(
      'Airs tomorrow'
    )
    // 22:30Z on the 22nd is 01:30 on the 23rd in Cairo (offset -180).
    const cairoNight = Date.parse('2026-09-22T22:30:00Z')
    expect(airingLabel('2026-09-23', cairoNight, -180)?.label).toBe(
      'Airs today'
    )
  })

  it('uses a relative label inside a week and a date beyond it', () => {
    expect(airingLabel('2026-09-24', NOW, 0)).toEqual({
      label: 'Airs in 2 days',
      urgent: false,
    })
    expect(airingLabel('2026-09-29', NOW, 0)).toEqual({
      label: 'Airs in 7 days',
      urgent: false,
    })
    const far = airingLabel('2026-11-15', NOW, 0)
    expect(far?.urgent).toBe(false)
    expect(far?.label).toMatch(/^Airs /)
    expect(far?.label).toContain('November')
  })

  it('reads an ISO timestamp by its date part, ignoring the time-of-day', () => {
    expect(airingLabel('2026-09-22T23:59:59Z', NOW, 0)?.label).toBe(
      'Airs today'
    )
  })
})

describe('episodeCode + withEpisode', () => {
  it('names a regular episode', () => {
    expect(episodeCode({ season_number: 2, episode_number: 5 })).toBe('S2 E5')
  })

  it('gives specials, missing and junk numbers no code', () => {
    expect(episodeCode({ season_number: 0, episode_number: 3 })).toBeNull()
    expect(episodeCode({ season_number: 2, episode_number: 0 })).toBeNull()
    expect(episodeCode({ season_number: 2 })).toBeNull()
    expect(episodeCode({ season_number: 1.5, episode_number: 2 })).toBeNull()
    expect(episodeCode(null)).toBeNull()
  })

  it('leads the label with the code and lowercases what follows', () => {
    expect(withEpisode('Airs tomorrow', 'S2 E5')).toBe('S2 E5 airs tomorrow')
    expect(withEpisode('Airs in 3 days', 'S1 E10')).toBe(
      'S1 E10 airs in 3 days'
    )
    expect(withEpisode('Airs today', null)).toBe('Airs today')
  })
})

describe('unairedEpisode', () => {
  it('holds back an episode dated after today, in a chip that fits a thumb', () => {
    expect(unairedEpisode('2026-09-23', NOW, 0)).toEqual({
      label: 'Airs tomorrow',
      urgent: true,
    })
    expect(unairedEpisode('2026-09-29', NOW, 0)?.label).toBe('Airs in 7 days')
    expect(unairedEpisode('2026-09-30', NOW, 0)?.label).toBe('Airs Sep 30')
  })

  it('names the year only when it is not this one', () => {
    expect(unairedEpisode('2027-01-05', NOW, 0)?.label).toBe('Airs Jan 5, 2027')
  })

  // It may be out already: the date is the US premiere and the hour is unknown.
  it('leaves an episode airing today playable', () => {
    expect(unairedEpisode('2026-09-22', NOW, 0)).toBeNull()
  })

  it('leaves aired, undated and broken dates alone', () => {
    expect(unairedEpisode('2026-09-21', NOW, 0)).toBeNull()
    expect(unairedEpisode(null, NOW, 0)).toBeNull()
    expect(unairedEpisode('not-a-date', NOW, 0)).toBeNull()
  })

  // Starting an episode ticks every earlier one, so a tap on E8 of an unfinished
  // season recorded E5, E6 and E7 as watched before they existed.
  it('gives an unaired card an answer to a tap, and nothing to start', () => {
    const card = readFileSync('components/series/episodes.tsx', 'utf8')
    expect(card).toContain(
      'onClick={unaired ? () => sayWhenItAirs(number, unaired) : onPlay}'
    )
  })
})

describe('unairedEpisodes', () => {
  const season = (number: number, ...dates: (string | null)[]) =>
    dates.map((air_date, index) => ({
      season_number: number,
      episode_number: index + 1,
      air_date,
    }))
  const labels = (episodes: ReturnType<typeof season>) =>
    [...unairedEpisodes(episodes, NOW, 0)].map(([n, { label }]) => [n, label])

  // TMDB 290897 on 2027-01-02: E6 said "Airs tomorrow", E7 to E12 had no date
  // and played, and a real person started E12.
  it('holds back undated episodes after one still to air', () => {
    expect(labels(season(1, '2026-09-21', '2026-09-23', null, null))).toEqual([
      [2, 'Airs tomorrow'],
      [3, 'No date yet'],
      [4, 'No date yet'],
    ])
  })

  it('believes a later episode that is out over one odd date', () => {
    expect(
      labels(season(1, '2026-09-01', '2026-12-01', null, '2026-09-15'))
    ).toEqual([[2, expect.any(String)]])
  })

  it('keeps an undated episode playable when nothing says otherwise', () => {
    expect(labels(season(1, null, null))).toEqual([])
    expect(labels(season(1, '2026-09-21', null))).toEqual([])
    expect(labels(season(1, '2026-09-22', null))).toEqual([])
    expect(labels(season(1, '2026-09-23', '2026-09-20', null))).toEqual([
      [1, 'Airs tomorrow'],
    ])
  })

  it('leaves undated specials alone: season 0 has no airing order', () => {
    expect(labels(season(0, '2026-09-23', null))).toEqual([
      [1, 'Airs tomorrow'],
    ])
  })
})

describe('unairedTarget', () => {
  const running = {
    status: 'Returning Series',
    next_episode_to_air: {
      air_date: '2026-09-23',
      season_number: 2,
      episode_number: 6,
    },
  }
  const label = (season: number, episode: number, series: object = running) =>
    unairedTarget(series, { season, episode }, [], NOW, 0)?.label ?? null

  // TMDB 290897 on 2027-01-02: "next" was E5, out that day, and E6 was not.
  it('asks the season list first, on the day an episode airs', () => {
    const today = {
      next_episode_to_air: {
        air_date: '2026-09-22',
        season_number: 1,
        episode_number: 5,
      },
    }
    const list = ['2026-09-22', '2026-09-23'].map((air_date, index) => ({
      season_number: 1,
      episode_number: index + 5,
      air_date,
    }))
    const held = (episode: number) =>
      unairedTarget(today, { season: 1, episode }, list, NOW, 0)?.label ?? null
    expect(held(5)).toBeNull()
    expect(held(6)).toBe('Airs tomorrow')
    expect(label(1, 6, today)).toBeNull()
  })

  it('plays everything before the next episode to air, and specials', () => {
    expect(label(2, 5)).toBeNull()
    expect(label(1, 20)).toBeNull()
    expect(label(0, 9)).toBeNull()
  })

  it('holds the next episode back, and names it for the ones behind it', () => {
    expect(label(2, 6)).toBe('Airs tomorrow')
    expect(
      unairedTarget(running, { season: 2, episode: 7 }, [], NOW, 0)
    ).toMatchObject({ label: 'Airs tomorrow', behind: 'S2 E6' })
    expect(
      unairedTarget(running, { season: 3, episode: 1 }, [], NOW, 0)
    ).toMatchObject({ behind: 'S2 E6' })
  })

  it('plays when the date has come, is missing, or the show has ended', () => {
    const airing = (air_date: string | null) => ({
      ...running,
      next_episode_to_air: { ...running.next_episode_to_air, air_date },
    })
    expect(label(2, 6, airing('2026-09-22'))).toBeNull()
    expect(label(2, 6, airing(null))).toBeNull()
    expect(label(2, 6, { ...running, status: 'Ended' })).toBeNull()
    expect(label(2, 6, { next_episode_to_air: null })).toBeNull()
  })

  // Both ways a series starts by itself or from the hero go through the check,
  // before the play is counted or written to the watch history.
  it('guards the hero button and the autoplay of the next episode', () => {
    const button = readFileSync('components/play-button.tsx', 'utf8')
    // Season 0 is a real season: `||` asked about season 1 instead.
    expect(button).toContain('target?.season ?? (')
    const guard = button.indexOf('sayWhenItAirs(episode, unaired)')
    expect(guard).toBeGreaterThan(0)
    expect(guard).toBeLessThan(button.indexOf('trackMediaPlayed({'))
    const hero = readFileSync('components/series/details-hero.tsx', 'utf8')
    expect(hero).toContain(
      'if (unairedTarget(series, target, targetSeason)) return'
    )
    // The season of what the button will start. It was the resume episode's, so
    // a shared link to tomorrow's episode had no list to ask and played.
    expect(hero).toContain('useSeasonEpisodes(series?.id, playTarget?.season)')
  })
})
