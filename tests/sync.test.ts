import { describe, expect, it } from 'vitest'

import {
  acknowledge,
  applyChanges,
  applyResumeRows,
  collectChanges,
  collectResumeChanges,
  itemKey,
  SYNCED_STORES,
  takeBatch,
} from '@/lib/library-sync'
import { MAX_CHANGES, MAX_SYNC_BYTES } from '@/lib/sync/limits'
import { MAX_PULL_ROWS, normaliseChanges, pullPage } from '@/lib/sync/routes'
import type { WatchedItem } from '@/hooks/use-local-storage'

const NOW = Date.parse('2026-08-15T12:00:00Z')

const item = (over: Partial<WatchedItem> = {}): WatchedItem =>
  ({
    id: 1399,
    type: 'series',
    title: 'Game of Thrones',
    added_at: new Date(NOW - 1000).toISOString(),
    modified_at: new Date(NOW - 1000).toISOString(),
    ...over,
  }) as WatchedItem

describe('normaliseChanges (server side)', () => {
  it('clamps a client clock running fast', () => {
    const [change] = normaliseChanges(
      [
        {
          store: 'watchlist',
          key: 'series:1399',
          payload: { id: 1399 },
          updated_at: NOW + 3 * 60 * 60 * 1000,
        },
      ],
      NOW
    )
    // Otherwise a device three hours ahead pins its version of every item as
    // permanently newest and no other device can ever win again.
    expect(change.updated_at).toBe(NOW)
  })

  it('serialises an object payload and keeps a string one', () => {
    const [fromObject] = normaliseChanges(
      [
        {
          store: 'history',
          key: 'movie:1',
          payload: { id: 1 },
          updated_at: NOW,
        },
      ],
      NOW
    )
    expect(fromObject.payload).toBe('{"id":1}')

    const [fromString] = normaliseChanges(
      [
        {
          store: 'history',
          key: 'movie:1',
          payload: '{"id":1}',
          updated_at: NOW,
        },
      ],
      NOW
    )
    expect(fromString.payload).toBe('{"id":1}')
  })

  it('keeps a null payload as a tombstone', () => {
    const [change] = normaliseChanges(
      [
        {
          store: 'completed',
          key: 'series:1:1:1',
          payload: null,
          updated_at: NOW,
        },
      ],
      NOW
    )
    expect(change.payload).toBeNull()
  })

  it('drops everything malformed rather than failing the batch', () => {
    const changes = normaliseChanges(
      [
        null,
        'nope',
        { store: 'not-a-store', key: 'k', updated_at: NOW },
        { store: 'watchlist', key: '', updated_at: NOW },
        { store: 'watchlist', key: 'x'.repeat(65), updated_at: NOW },
        { store: 'watchlist', key: 'k', updated_at: 'soon' },
        { store: 'watchlist', key: 'k', updated_at: 0 },
        {
          store: 'watchlist',
          key: 'k',
          payload: 'x'.repeat(5000),
          updated_at: NOW,
        },
        // The one good row.
        { store: 'watchlist', key: 'movie:1', payload: null, updated_at: NOW },
      ],
      NOW
    )
    expect(changes).toHaveLength(1)
    expect(changes[0].key).toBe('movie:1')
  })

  it('caps a batch at 500 rather than accepting an unbounded one', () => {
    const many = Array.from({ length: 900 }, (_, i) => ({
      store: 'watchlist',
      key: `movie:${i}`,
      payload: null,
      updated_at: NOW,
    }))
    expect(normaliseChanges(many, NOW)).toHaveLength(500)
  })

  it('refuses a string that is not JSON, which would break the public profile', () => {
    expect(
      normaliseChanges(
        [{ store: 'reviews', key: 'movie:1', payload: 'x', updated_at: NOW }],
        NOW
      )
    ).toEqual([])
  })

  it('returns nothing for input that is not an array', () => {
    expect(normaliseChanges(null, NOW)).toEqual([])
    expect(normaliseChanges({ store: 'watchlist' }, NOW)).toEqual([])
  })
})

describe('collectChanges (client side)', () => {
  const stores = SYNCED_STORES as unknown as { key: string; store: string }[]
  const read = (contents: Record<string, WatchedItem[]>) => (key: string) =>
    contents[key] ?? []

  it('sends everything on a first run and NO tombstones', () => {
    const changes = collectChanges(
      stores,
      read({ watchlist: [item()] }),
      {},
      NOW
    )
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ store: 'watchlist', key: 'series:1399' })
    // The rule that makes signing in on a second device safe: an empty mirror
    // means "never uploaded", not "everything was deleted".
    expect(changes.some((change) => change.payload === null)).toBe(false)
  })

  it('sends nothing when nothing changed', () => {
    const saved = item()
    const mirror = {
      watchlist: { [itemKey(saved)]: Date.parse(saved.modified_at!) },
    }
    expect(
      collectChanges(stores, read({ watchlist: [saved] }), mirror, NOW)
    ).toEqual([])
  })

  it('sends a row with no readable date once, not on every sync', () => {
    const undated = item({ added_at: '', modified_at: '' })
    const mirror = {}
    const first = collectChanges(
      stores,
      read({ watchlist: [undated] }),
      mirror,
      NOW
    )
    expect(first).toHaveLength(1)
    acknowledge(mirror, first)
    expect(
      collectChanges(stores, read({ watchlist: [undated] }), mirror, NOW + 1)
    ).toEqual([])
  })

  it('sends a tombstone once a mirror exists', () => {
    const mirror = { watchlist: { 'series:1399': NOW - 5000 } }
    const changes = collectChanges(stores, read({}), mirror, NOW)
    expect(changes).toEqual([
      {
        store: 'watchlist',
        key: 'series:1399',
        payload: null,
        updated_at: NOW,
      },
    ])
    // Taken by the server, so it is sent once rather than forever.
    acknowledge(mirror, changes)
    expect(collectChanges(stores, read({}), mirror, NOW + 1)).toEqual([])
  })
})

describe('takeBatch', () => {
  const change = (i: number, payload: WatchedItem | null = null) => ({
    store: 'watchlist',
    key: `movie:${i}`,
    payload,
    updated_at: NOW,
  })

  it('stops at the number of rows the server will read', () => {
    const many = Array.from({ length: 900 }, (_, i) => change(i))
    const batch = takeBatch(many)
    expect(batch).toHaveLength(MAX_CHANGES)
    expect(normaliseChanges(batch, NOW)).toHaveLength(MAX_CHANGES)
  })

  it('counts bytes, so two-byte letters do not go over the cap', () => {
    const overview = 'م'.repeat(1000)
    const many = Array.from({ length: 400 }, (_, i) =>
      change(i, item({ id: i, overview }))
    )
    const batch = takeBatch(many)
    expect(batch.length).toBeGreaterThan(0)
    expect(
      new TextEncoder().encode(JSON.stringify({ since: NOW, changes: batch }))
        .length
    ).toBeLessThanOrEqual(MAX_SYNC_BYTES)
  })

  it('always moves at least one row, or the rest would wait for ever', () => {
    const huge = change(1, item({ overview: 'x'.repeat(MAX_SYNC_BYTES) }))
    expect(takeBatch([huge, change(2)])).toHaveLength(1)
  })
})

describe('pullPage', () => {
  const row = (i: number, received_at: number) => ({
    store: 'watchlist',
    item_key: `movie:${i}`,
    payload: null,
    updated_at: NOW,
    received_at,
  })

  it('leaves the cursor a little behind the clock when there is no more', () => {
    const page = pullPage([row(1, NOW - 5)], NOW)
    expect(page.more).toBe(false)
    expect(page.cursor).toBeLessThan(NOW)
    expect(page.cursor).toBeGreaterThan(NOW - 60_000)
  })

  it('ends a full page before a push it may have cut in two', () => {
    const rows = Array.from({ length: MAX_PULL_ROWS }, (_, i) =>
      row(i, i < MAX_PULL_ROWS - 10 ? 1000 + i : NOW)
    )
    const page = pullPage(rows, NOW)
    expect(page.more).toBe(true)
    expect(page.rows).toHaveLength(MAX_PULL_ROWS - 10)
    expect(page.cursor).toBeLessThan(NOW)
  })
})

describe('applyChanges', () => {
  const existing = item({ modified_at: new Date(NOW).toISOString() })

  it('returns the SAME array reference when nothing came back, so nothing re-renders', () => {
    const items = [existing]
    expect(applyChanges(items, [])).toBe(items)
    expect(
      applyChanges(items, [
        // Older than what is held: applied to nothing, so still no new array.
        {
          store: 'watchlist',
          key: itemKey(existing),
          payload: JSON.stringify(existing),
          updated_at: NOW - 1,
        },
      ])
    ).toBe(items)
  })

  it('adds an item the server has and this device does not', () => {
    const incoming = [
      {
        store: 'watchlist',
        key: 'movie:550',
        payload: JSON.stringify(
          item({ id: 550, type: 'movie', title: 'Fight Club' })
        ),
        updated_at: NOW,
      },
    ]
    const merged = applyChanges([], incoming)
    expect(merged).toHaveLength(1)
    expect(merged[0].id).toBe(550)
  })

  it('keeps the newer of the two versions', () => {
    const older = JSON.stringify(
      item({
        title: 'Stale',
        modified_at: new Date(NOW - 60_000).toISOString(),
      })
    )
    const merged = applyChanges(
      [existing],
      [
        {
          store: 'watchlist',
          key: itemKey(existing),
          payload: older,
          updated_at: NOW - 60_000,
        },
      ]
    )
    expect(merged[0].title).toBe(existing.title)
  })

  it('applies a tombstone', () => {
    const merged = applyChanges(
      [existing],
      [
        {
          store: 'watchlist',
          key: itemKey(existing),
          payload: null,
          updated_at: NOW + 1,
        },
      ]
    )
    expect(merged).toEqual([])
  })

  it('drops a row whose key disagrees with its payload', () => {
    const merged = applyChanges(
      [],
      [
        {
          store: 'watchlist',
          key: 'movie:999',
          payload: JSON.stringify(item()),
          updated_at: NOW,
        },
      ]
    )
    expect(merged).toEqual([])
  })

  it('survives a corrupt row without losing the rest of the batch', () => {
    const merged = applyChanges(
      [],
      [
        {
          store: 'watchlist',
          key: 'movie:1',
          payload: '{not json',
          updated_at: NOW,
        },
        {
          store: 'watchlist',
          key: 'movie:550',
          payload: JSON.stringify(item({ id: 550, type: 'movie' })),
          updated_at: NOW,
        },
      ]
    )
    expect(merged).toHaveLength(1)
  })
})

describe('itemKey', () => {
  it('is the title for a title and the episode for an episode', () => {
    expect(itemKey(item())).toBe('series:1399')
    expect(itemKey(item({ season: 2, episode: 5 }))).toBe('series:1399:2:5')
  })
})

// ---------------------------------------------------------------------------
// Playback positions, synced as the `resume` store. The failure modes here are
// cross-device and invisible in any single-device test: a position that never
// leaves the phone it was made on, or a "watched to the end" that resurrects
// itself from another device.
// ---------------------------------------------------------------------------

const position = (seconds: number, at: number) =>
  JSON.stringify({
    position_seconds: seconds,
    updated_at: new Date(at).toISOString(),
  })

describe('collectResumeChanges', () => {
  const stored = (seconds: number, at: number) => ({
    position_seconds: seconds,
    updated_at: new Date(at).toISOString(),
  })

  it('uploads what is newer than the mirror', () => {
    const changes = collectResumeChanges(
      { 'movie:550': stored(1200, NOW) },
      {},
      NOW
    )
    // Empty mirror = first run: uploads everything, invents no tombstones.
    expect(changes).toEqual([
      {
        store: 'resume',
        key: 'movie:550',
        payload: stored(1200, NOW),
        updated_at: NOW,
      },
    ])
  })

  it('tombstones a position the player cleared, but only after first run', () => {
    const previous = { 'movie:550': NOW - 1000 }
    const changes = collectResumeChanges({}, previous, NOW)
    expect(changes).toEqual([
      { store: 'resume', key: 'movie:550', payload: null, updated_at: NOW },
    ])
    expect(collectResumeChanges({}, {}, NOW)).toEqual([])
  })

  it('skips rows with unreadable stamps without declaring them deleted', () => {
    const previous = { 'movie:550': NOW }
    expect(
      collectResumeChanges(
        { 'movie:550': { position_seconds: 5, updated_at: 'not a date' } },
        previous,
        NOW
      )
    ).toEqual([])
  })
})

describe('applyResumeRows', () => {
  it('applies a pulled position and keeps the newer of two', () => {
    const map = { 'movie:550': JSON.parse(position(100, NOW - 5000)) }
    const merged = applyResumeRows(map, [
      {
        store: 'resume',
        key: 'movie:550',
        payload: position(1400, NOW),
        updated_at: NOW,
      },
    ])
    expect(merged['movie:550'].position_seconds).toBe(1400)

    const stale = applyResumeRows(merged, [
      {
        store: 'resume',
        key: 'movie:550',
        payload: position(50, NOW - 9000),
        updated_at: NOW - 9000,
      },
    ])
    expect(stale['movie:550'].position_seconds).toBe(1400)
  })

  it('removes on tombstone — finished on one device is finished everywhere', () => {
    const merged = applyResumeRows(
      { 'tv:1396:1:4': JSON.parse(position(600, NOW)) },
      [{ store: 'resume', key: 'tv:1396:1:4', payload: null, updated_at: NOW }]
    )
    expect(merged).toEqual({})
  })

  it('survives a corrupt row without losing the batch', () => {
    const merged = applyResumeRows({}, [
      {
        store: 'resume',
        key: 'movie:1',
        payload: '{not json',
        updated_at: NOW,
      },
      {
        store: 'resume',
        key: 'movie:550',
        payload: position(30, NOW),
        updated_at: NOW,
      },
    ])
    expect(Object.keys(merged)).toEqual(['movie:550'])
  })
})
