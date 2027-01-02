import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  boardRows,
  firstOf,
  hiddenBecause,
  ownFrames,
} from '../scripts/lib/board-filters.mjs'
import {
  areaOf,
  areaReach,
  areaTables,
  neverFired,
  FLEET_MIN_PEOPLE,
  silentFleets,
  serverFaults,
  whatToDo,
} from '../scripts/lib/usage-report.mjs'

describe('error board filters', () => {
  const row = { id: 'a', last_seen: '2026-10-20T10:00:00Z' }

  it('hides closed issues and ledger fixes until a fresh event after the grace day', () => {
    expect(hiddenBecause(row, 'resolved', {})).toBe('resolved')
    expect(hiddenBecause(row, 'active', {})).toBeNull()
    expect(hiddenBecause(row, 'active', { a: { fixedOn: '2026-10-20' } })).toBe(
      'fixed-in-ledger'
    )
    // Seen two days after the fix: a regression, so it shows again.
    const regression = { id: 'a', last_seen: '2026-10-22T10:00:00Z' }
    expect(
      hiddenBecause(regression, 'active', { a: { fixedOn: '2026-10-20' } })
    ).toBeNull()
  })

  it('counts every hidden row by reason', () => {
    const rows = [
      { id: 'a', last_seen: '2026-10-20T00:00:00Z' },
      { id: 'b', last_seen: '2026-10-20T00:00:00Z' },
      { id: 'c', last_seen: '2026-10-20T00:00:00Z' },
    ]
    const status = new Map([
      ['a', 'resolved'],
      ['b', 'active'],
    ])
    const { shown, hidden } = boardRows(rows, status, {})
    expect(shown.map((r: { id: string }) => r.id)).toEqual(['b', 'c'])
    expect(hidden).toEqual({ resolved: 1 })
  })

  it('reads HogQL JSON-text arrays and keeps only our own frames', () => {
    expect(firstOf('["TypeError","x"]')).toBe('TypeError')
    const list = JSON.stringify([
      {
        stacktrace: {
          frames: [
            { source: 'chrome-extension://x/inject.js', line: 1 },
            {
              source: 'https://www.reely.space/_next/static/chunks/a.js',
              line: 9,
              resolved_name: 'play',
            },
          ],
        },
      },
    ])
    expect(ownFrames(list)).toEqual(['_next/static/chunks/a.js:9 play'])
  })
})

describe('usage report', () => {
  const tables = areaTables(
    readFileSync(path.join(__dirname, '..', 'lib', 'analytics.ts'), 'utf8')
  )

  it('reads both area tables out of lib/analytics.ts', () => {
    expect(tables.eventArea.media_played).toBe('playback')
    expect(tables.featureArea.match_night).toBe('social')
    expect(areaOf({ event: 'feature_used', feature: 'mood' }, tables)).toBe(
      'discover'
    )
  })

  it('reach is the max over an area, as a share of active people', () => {
    const reach = areaReach(
      [
        { event: 'media_played', people: 30, people_before: 20 },
        { event: 'player_failed', people: 10, people_before: 5 },
      ],
      tables,
      100,
      100
    )
    expect(reach).toEqual([
      {
        area: 'playback',
        people: 30,
        before: 20,
        share: 0.3,
        share_before: 0.2,
      },
    ])
  })

  it('lists events nobody sent', () => {
    const unseen = neverFired([{ event: 'media_played', people: 3 }], tables)
    expect(unseen).toContain('watchlist_added')
    expect(unseen).not.toContain('media_played')
  })

  it('ranks actions and names the number behind each', () => {
    const todo = whatToDo({
      reach: [],
      activation: { new_people: 100, rate: 0.1 },
      player: [{ source: 'x', plays: 20, failures: 15 }],
      support: { cta: 12, checkout: 0 },
      rage: [{ route: '/movies', c: 30, people: 6 }],
    })
    expect(todo).toHaveLength(4)
    expect(todo[0]).toContain('10% of 100')
    expect(todo[1]).toContain('"x" failed 15 times')
  })

  // 2026-11-16..22: `silent` (a painted frame waiting for its own play button)
  // was booked as a failure, and the default read 18% failing on 7% stalls.
  it('does not blame a server for frames that were only silent', () => {
    const todo = whatToDo({
      reach: [],
      activation: { new_people: 0, rate: 0 },
      player: [{ source: 'a', plays: 40, failures: 20, silent: 16 }],
      support: { cta: 0, checkout: 0 },
      rage: [],
    })
    expect(todo).toEqual([])
  })

  // "activation" is first_play/first_core_use: once per browser, never for a
  // browser seen before the latch. Its reach shrinks with the new-browser pool,
  // so it read 12% -> 6% while the real play rate held at 25% (2026-11-22).
  // The activation-rate rule above is the measure of that funnel.
  // The rescue server was blamed twice (vidlink 2026-11-17, vidfast 2026-12-22)
  // because the viewers hopped onto it were missing from the denominator.
  it('counts the viewers switched onto a server as loads of it', () => {
    const vidfast = { source: 'vidfast.vc', plays: 14, failures: 15 }
    expect(serverFaults(vidfast).rate).toBe(1)
    expect(serverFaults({ ...vidfast, switched: 46 })).toEqual({
      faults: 15,
      loads: 60,
      rate: 0.25,
    })
    expect(
      whatToDo({
        reach: [],
        activation: { new_people: 0, rate: 0 },
        player: [{ ...vidfast, switched: 46 }],
        support: { cta: 0, checkout: 0 },
        rage: [],
      })
    ).toEqual([])
  })

  it('states a failing server as a share of loads, never above 100%', () => {
    const [line] = whatToDo({
      reach: [],
      activation: { new_people: 0, rate: 0 },
      player: [{ source: 'v', plays: 4, failures: 13 }],
      support: { cta: 0, checkout: 0 },
      rage: [],
    })
    expect(line).toContain('(100%)')
  })

  it('does not read the latched activation area, or fewer failures, as broken', () => {
    const todo = whatToDo({
      reach: [
        { area: 'activation', share_before: 0.12, share: 0.06 },
        { area: 'health', share_before: 0.1, share: 0.03 },
      ],
      activation: { new_people: 0, rate: 0 },
      player: [],
      support: { cta: 0, checkout: 0 },
      rage: [],
    })
    expect(todo).toEqual([])
  })

  it('does not blame a server for titles that have no stream yet', () => {
    // 2026-11-10: the house player "failed" 13 times against 11 plays, and 10
    // of those were fresh theatrical releases the provider does not carry.
    const todo = whatToDo({
      reach: [],
      activation: { new_people: 0, rate: 0 },
      player: [{ source: 'reely', plays: 11, failures: 13, no_stream: 10 }],
      support: { cta: 0, checkout: 0 },
      rage: [],
    })
    expect(todo).toEqual([])
  })

  // 2027-01-02: two farms had counted as people since September and November.
  // A group with no press at all is named, before any area is blamed.
  it('names a browser build that never pressed anything, first', () => {
    const build = {
      os: 'Windows',
      browser: 'Chrome',
      version: '146',
      screen: '1920x1080',
    }
    const fleets = silentFleets([
      { ...build, people: 211, acted: 0 },
      { ...build, version: '158', people: 57, acted: 32 },
      { ...build, version: '151', people: FLEET_MIN_PEOPLE - 1, acted: 0 },
    ])
    expect(fleets.map((fleet) => fleet.version)).toEqual(['146'])
    const todo = whatToDo({
      reach: [
        {
          area: 'search',
          people: 20,
          before: 60,
          share_before: 0.21,
          share: 0.09,
        },
      ],
      activation: { new_people: 0, rate: 0 },
      player: [],
      support: { cta: 0, checkout: 0 },
      rage: [],
      fleets,
    })
    expect(todo[0]).toContain('211 "people" on Windows Chrome 146')
    expect(todo[1]).toContain('"search" reach fell')
    expect(todo).toHaveLength(2)
  })

  // 2027-01-02: Bing readers doubled the detail pages. Browse went from 17% to
  // 10% of active people with 50 people before and 53 after.
  it('does not call an area broken when as many people used it', () => {
    const todo = whatToDo({
      reach: [
        {
          area: 'browse',
          people: 53,
          before: 50,
          share_before: 0.17,
          share: 0.1,
        },
      ],
      activation: { new_people: 0, rate: 0 },
      player: [],
      support: { cta: 0, checkout: 0 },
      rage: [],
    })
    expect(todo).toEqual([])
  })

  it('does not call two people hammering a control a hotspot', () => {
    const todo = whatToDo({
      reach: [],
      activation: { new_people: 0, rate: 0 },
      player: [],
      support: { cta: 0, checkout: 0 },
      rage: [{ route: '/movies', c: 124, people: 2 }],
    })
    expect(todo).toEqual([])
  })
})

describe('query runner', () => {
  it('asks PostHog for live numbers, not its cache', async () => {
    const { runNode } = await import('../scripts/lib/posthog.mjs')
    const real = globalThis.fetch
    let body: { refresh?: string } = {}
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
      body = JSON.parse(init.body)
      return new Response(JSON.stringify({ results: [[1]], columns: ['n'] }))
    }) as unknown as typeof fetch
    try {
      await runNode(
        { host: 'https://x', project: '1', key: 'k' },
        { kind: 'HogQLQuery', query: 'SELECT 1' }
      )
    } finally {
      globalThis.fetch = real
    }
    // 'async' serves a cached result for hours; tiles and --check read stale rows.
    expect(body.refresh).toBe('force_async')
  })
})
