import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createSession } from '@/lib/auth/session'
import { handleSync } from '@/lib/sync/routes'
import type { WatchedItem } from '@/hooks/use-local-storage'

import { addUser, sqliteD1 } from './helpers/sqlite-d1'

/**
 * The real client on several devices, against the real route and the real SQL.
 *
 * Every bug pinned here was invisible with one device or one request: each half
 * was right on its own and the pair lost rows while the panel said "Up to date".
 */

vi.mock('@/lib/analytics', () => ({ trackApiError: vi.fn() }))

const START = Date.parse('2026-12-24T12:00:00Z')
const SECOND = 1000
const MINUTE = 60 * SECOND

let clock = START
const at = (ms: number) => {
  clock = ms
  vi.setSystemTime(ms)
}

/** localStorage with a size, because a full one is one of the cases. */
class Storage {
  data = new Map<string, string>()
  refuses: (key: string) => boolean = () => false
  getItem = (key: string) => this.data.get(key) ?? null
  setItem = (key: string, value: string) => {
    if (this.refuses(key)) throw new Error('QuotaExceededError')
    this.data.set(key, value)
  }
  removeItem = (key: string) => void this.data.delete(key)
}

let db: D1Database
let sqlite: ReturnType<typeof sqliteD1>['sqlite']
let cookie: string
let requests: { changes: number; bytes: number }[] = []
let duringRequest: (() => void) | null = null

/** One browser: its own storage and its own copy of the modules' memory. */
async function browser(storage = new Storage(), clockSkew = 0) {
  const enter = () => {
    vi.stubGlobal('window', {
      localStorage: storage,
      addEventListener: () => {},
    })
  }
  enter()
  vi.resetModules()
  const engine = await import('@/lib/library-sync')
  const stores = await import('@/hooks/use-local-storage')
  const positions = await import('@/lib/playback-positions')

  /** Run on this device's clock, which may be wrong. */
  const here = async <T>(run: () => T | Promise<T>): Promise<T> => {
    enter()
    vi.setSystemTime(clock + clockSkew)
    try {
      return await run()
    } finally {
      vi.setSystemTime(clock)
    }
  }

  const title = (id: number, over: Partial<WatchedItem> = {}): WatchedItem => ({
    id,
    type: 'movie',
    title: `Film ${id}`,
    overview: '',
    backdrop_path: '',
    poster_path: '',
    added_at: new Date(clock + clockSkew).toISOString(),
    modified_at: new Date(clock + clockSkew).toISOString(),
    ...over,
  })

  return {
    storage,
    title,
    clearSyncState: () => here(() => engine.clearSyncState()),
    ids: (key = 'watchlist') =>
      here(() =>
        stores
          .readStore(key)
          .map((item) => item.id)
          .sort((a, b) => a - b)
      ),
    rows: (key: string) =>
      here(() => stores.readStore(key).map(engine.itemKey).sort()),
    write: (items: WatchedItem[], key = 'watchlist') =>
      here(() => stores.writeStore(key, items)),
    add: (id: number, key = 'watchlist') =>
      here(() => stores.writeStore(key, [...stores.readStore(key), title(id)])),
    remove: (id: number, key = 'watchlist') =>
      here(() =>
        stores.writeStore(
          key,
          stores.readStore(key).filter((item) => item.id !== id)
        )
      ),
    watch: (key: string, seconds: number) =>
      here(() => positions.writePosition(key, seconds, 6000)),
    finish: (key: string) => here(() => positions.clearPosition(key)),
    positions: () => here(() => Object.keys(positions.readPositionMap())),
    /** What the hook does: keep going while either side has more. */
    sync: () =>
      here(async () => {
        let result = await engine.syncOnce(stores.writeStore)
        let guard = 0
        while (result.ok && result.more && guard++ < 20) {
          result = await engine.syncOnce(stores.writeStore)
        }
        return result
      }),
    reload: () => browser(storage, clockSkew),
  }
}

const serverRows = () =>
  sqlite
    .prepare('SELECT item_key, payload, updated_at FROM sync_items')
    .all() as { item_key: string; payload: string | null; updated_at: number }[]

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at(START)
  const opened = sqliteD1(
    '0001_accounts.sql',
    '0005_profiles_and_gifts.sql',
    '0015_pro_until.sql',
    '0018_referral_activation.sql',
    '0020_sync_received_at.sql'
  )
  db = opened.db
  sqlite = opened.sqlite
  addUser(sqlite, 'me', 'pro')
  cookie = await createSession(db, 'me', START)
  requests = []
  duringRequest = null

  vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
    const body = String(init.body)
    requests.push({
      changes: JSON.parse(body).changes.length,
      bytes: new TextEncoder().encode(body).length,
    })
    // The server has its own clock, whatever the device thinks, and no two
    // requests from one device share a moment on it.
    const deviceTime = Date.now()
    clock += 30
    vi.setSystemTime(clock)
    const response = await handleSync(
      new Request('https://reely.space/api/sync', {
        method: 'POST',
        headers: { Cookie: `reely_session=${cookie}` },
        body,
      }),
      db
    )
    vi.setSystemTime(deviceTime)
    duringRequest?.()
    duringRequest = null
    return response
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a library bigger than one request', () => {
  it('arrives whole on another device', async () => {
    const phone = await browser()
    const many = Array.from({ length: 1300 }, (_, i) => phone.title(i + 1))
    await phone.write(many)
    expect((await phone.sync()).ok).toBe(true)
    expect(serverRows()).toHaveLength(1300)

    const laptop = await browser()
    await laptop.sync()
    expect(await laptop.ids()).toHaveLength(1300)
  })

  it('stays under the byte cap when the text is Arabic', async () => {
    const phone = await browser()
    const overview = 'قصة طويلة عن مدينة '.repeat(45)
    await phone.write(
      Array.from({ length: 400 }, (_, i) => phone.title(i + 1, { overview }))
    )
    expect((await phone.sync()).ok).toBe(true)
    expect(Math.max(...requests.map((r) => r.bytes))).toBeLessThanOrEqual(
      256 * 1024
    )
    expect(serverRows()).toHaveLength(400)
  })

  it('pulls past one page, even when many rows arrived together', async () => {
    const phone = await browser()
    // 4,900 rows, 500 to a request: the 2,000-row page cuts inside a push.
    await phone.write(
      Array.from({ length: 2450 }, (_, i) => phone.title(i + 1))
    )
    await phone.write(
      Array.from({ length: 2450 }, (_, i) => phone.title(i + 1)),
      'watchedItems'
    )
    await phone.sync()
    const laptop = await browser()
    await laptop.sync()
    expect(await laptop.ids()).toHaveLength(2450)
    expect(await laptop.ids('watchedItems')).toHaveLength(2450)
  })
})

describe('a change that arrives late', () => {
  it('reaches a device that synced between the edit and the push', async () => {
    const phone = await browser()
    const laptop = await browser()
    await phone.sync()
    await laptop.sync()

    // Saved on a plane. The laptop goes on syncing at home.
    await phone.add(550)
    at(START + 60 * MINUTE)
    await laptop.sync()
    at(START + 61 * MINUTE)
    await phone.sync()

    at(START + 62 * MINUTE)
    await laptop.sync()
    expect(await laptop.ids()).toEqual([550])
  })

  it('is seen by a pull that overlapped the write', async () => {
    const laptop = await browser()
    await laptop.sync()
    // Stamped before the laptop's cursor was issued, committed after it.
    sqlite
      .prepare(
        `INSERT INTO sync_items
           (user_id, store, item_key, payload, updated_at, received_at)
         VALUES ('me', 'watchlist', 'movie:7', ?, ?, ?)`
      )
      .run(JSON.stringify(laptop.title(7)), START - 200, START - 200)
    at(START + 20 * SECOND)
    await laptop.sync()
    expect(await laptop.ids()).toEqual([7])
  })
})

describe('deletes', () => {
  it('are sent once, even from a device whose clock runs slow', async () => {
    const phone = await browser(new Storage(), -30 * MINUTE)
    await phone.add(550)
    await phone.sync()
    at(START + MINUTE)
    await phone.remove(550)
    await phone.sync()
    requests = []
    at(START + 2 * MINUTE)
    await phone.sync()
    at(START + 3 * MINUTE)
    await phone.sync()
    expect(requests.map((r) => r.changes)).toEqual([0, 0])
  })

  it('made while a request is in the air are not undone by its answer', async () => {
    const phone = await browser()
    await phone.add(550)
    duringRequest = () => void phone.remove(550)
    await phone.sync()
    expect(await phone.ids()).toEqual([])
    at(START + MINUTE)
    await phone.sync()
    const laptop = await browser()
    await laptop.sync()
    expect(await laptop.ids()).toEqual([])
  })

  it('do not remove a title saved again since', async () => {
    const phone = await browser()
    const laptop = await browser()
    await phone.add(550)
    await phone.sync()
    await laptop.sync()
    at(START + MINUTE)
    await laptop.remove(550)
    await laptop.sync()

    // The phone has the delete waiting on the server, 600 older rows to send
    // first, and the film saved again after it.
    at(START + 2 * MINUTE)
    await phone.write([
      ...Array.from({ length: 600 }, (_, i) => phone.title(i + 1000)),
      phone.title(550),
    ])
    await phone.sync()
    expect(await phone.ids()).toContain(550)
    at(START + 3 * MINUTE)
    await laptop.sync()
    expect(await laptop.ids()).toContain(550)
  })
})

describe('one show, part-way through on two devices', () => {
  const upTo = (episode: number) => ({
    type: 'series' as const,
    season: 1,
    episode,
  })

  it('is one row everywhere, the episode played last', async () => {
    const phone = await browser()
    const laptop = await browser()
    await phone.write([phone.title(1399, upTo(3))], 'watchedItems')
    at(START + 5 * MINUTE)
    await laptop.write([laptop.title(1399, upTo(5))], 'watchedItems')

    for (const [minute, device] of [
      [6, phone],
      [7, laptop],
      [8, phone],
      [9, laptop],
    ] as const) {
      at(START + minute * MINUTE)
      await device.sync()
    }

    expect(await phone.rows('watchedItems')).toEqual(['series:1399:1:5'])
    expect(await laptop.rows('watchedItems')).toEqual(['series:1399:1:5'])
    // And the server, which feeds the stats and the public profile.
    expect(serverRows().filter((row) => row.payload !== null)).toHaveLength(1)
  })

  it('keeps every episode that was ticked off, and a film with the same id', async () => {
    const phone = await browser()
    const laptop = await browser()
    await phone.write([phone.title(1399, upTo(3))], 'completedItems')
    await laptop.write([laptop.title(1399, upTo(5))], 'completedItems')
    await phone.write([phone.title(1399)], 'watchedItems')
    await laptop.write([laptop.title(1399, upTo(5))], 'watchedItems')
    await phone.sync()
    await laptop.sync()
    await phone.sync()

    expect(await phone.rows('completedItems')).toEqual([
      'series:1399:1:3',
      'series:1399:1:5',
    ])
    expect(await phone.rows('watchedItems')).toEqual([
      'movie:1399',
      'series:1399:1:5',
    ])
  })
})

describe('playback positions', () => {
  it('are not sent again when nothing moved', async () => {
    const phone = await browser()
    await phone.watch('movie:550', 1200)
    await phone.sync()
    requests = []
    at(START + 20 * SECOND)
    await phone.sync()
    expect(requests.map((r) => r.changes)).toEqual([0])
  })

  it('finished on one device are finished on the other', async () => {
    const phone = await browser()
    const laptop = await browser()
    await phone.watch('movie:550', 1200)
    await phone.sync()
    await laptop.sync()
    expect(await laptop.positions()).toEqual(['movie:550'])
    at(START + MINUTE)
    await phone.finish('movie:550')
    await phone.sync()
    at(START + 2 * MINUTE)
    await laptop.sync()
    expect(await laptop.positions()).toEqual([])
  })
})

describe('a browser with no room left', () => {
  it('says so, and never turns what it could not keep into deletes', async () => {
    const phone = await browser()
    await phone.write([phone.title(1), phone.title(2)])
    await phone.sync()

    const laptop = await browser()
    laptop.storage.refuses = (key) => key === 'watchlist'
    expect(await laptop.sync()).toMatchObject({ ok: false, full: true })

    // The next visit starts from what storage really holds, which is nothing.
    const again = await laptop.reload()
    at(START + MINUTE)
    await again.sync()
    again.storage.refuses = () => false
    at(START + 2 * MINUTE)
    await again.sync()

    expect(serverRows().filter((row) => row.payload === null)).toEqual([])
    expect(await again.ids()).toEqual([1, 2])
  })
})

describe('one browser, two accounts', () => {
  it('gives the second one its own library after a sign-out mid-sync', async () => {
    const shared = await browser()
    addUser(sqlite, 'you', 'pro')
    sqlite
      .prepare(
        `INSERT INTO sync_items
           (user_id, store, item_key, payload, updated_at, received_at)
         VALUES ('you', 'watchlist', 'movie:900', ?, ?, ?)`
      )
      .run(
        JSON.stringify(shared.title(900)),
        START - 60 * MINUTE,
        START - 60 * MINUTE
      )

    // Signed out while the first account's answer is still on its way.
    duringRequest = () => void shared.clearSyncState()
    await shared.sync()

    cookie = await createSession(db, 'you', clock)
    at(START + MINUTE)
    await shared.sync()
    expect(await shared.ids()).toEqual([900])
  })
})

describe('coming from the engine before 2026-12-24', () => {
  it('sends what the old one only claimed to have sent, and keeps deletes', async () => {
    const storage = new Storage()
    const phone = await browser(storage)
    const stamp = START - 60 * MINUTE
    const old = [1, 2].map((id) =>
      phone.title(id, {
        added_at: new Date(stamp).toISOString(),
        modified_at: new Date(stamp).toISOString(),
      })
    )
    // Title 3 was removed a moment ago. None of the three is on the server.
    storage.setItem('watchlist', JSON.stringify(old))
    storage.setItem(
      'reely_sync_mirror',
      JSON.stringify({
        watchlist: { 'movie:1': stamp, 'movie:2': stamp, 'movie:3': stamp },
      })
    )
    storage.setItem('reely_sync_since', String(START - MINUTE))
    sqlite
      .prepare(
        `INSERT INTO sync_items
           (user_id, store, item_key, payload, updated_at, received_at)
         VALUES ('me', 'watchlist', 'movie:3', ?, ?, 1),
                ('me', 'watchlist', 'movie:4', ?, ?, 2)`
      )
      .run(
        JSON.stringify(phone.title(3)),
        stamp,
        JSON.stringify(phone.title(4)),
        stamp
      )

    const updated = await phone.reload()
    await updated.sync()
    // 4 arrived late and was never pulled; 3 stays removed.
    expect(await updated.ids()).toEqual([1, 2, 4])
    const live = serverRows().filter((row) => row.payload !== null)
    expect(live.map((row) => row.item_key).sort()).toEqual([
      'movie:1',
      'movie:2',
      'movie:4',
    ])
    expect(storage.getItem('reely_sync_mirror')).toBeNull()
  })
})
