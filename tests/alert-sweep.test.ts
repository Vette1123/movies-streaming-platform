import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { runSweep } from '@/lib/push/sweep'

import {
  CHECKS_PER_DAY,
  LATE_AFTER_MS,
  SENDS_PER_TICK,
  SWEEP_SQL,
  sweepGrade,
} from '../scripts/lib/alert-sweep.mjs'
import { addUser, sqliteD1 } from './helpers/sqlite-d1'

const { get, sendPush } = vi.hoisted(() => ({
  get: vi.fn(),
  sendPush: vi.fn(),
}))
vi.mock('@/lib/fetch-client', () => ({ fetchClient: { get } }))
vi.mock('@/lib/push/vapid', () => ({ sendPush }))

const HOUR = 3_600_000
const NOW = Date.parse('2026-12-30T12:00:00Z')

const database = () =>
  sqliteD1(
    '0001_accounts.sql',
    '0003_media_runtime.sql',
    '0004_watch_providers.sql',
    '0006_alert_pacing.sql',
    '0015_pro_until.sql',
    '0020_sync_received_at.sql'
  )
type Sqlite = ReturnType<typeof database>['sqlite']

const save = (sqlite: Sqlite, userId: string, key: string, savedAt = 0) =>
  sqlite
    .prepare(
      `INSERT INTO sync_items (user_id, store, item_key, payload, updated_at, received_at)
       VALUES (?, 'watchlist', ?, '{}', ?, ?)`
    )
    .run(userId, key, savedAt, savedAt)

const known = (sqlite: Sqlite, key: string, checkedAt: number) =>
  sqlite
    .prepare('INSERT INTO watched_media (media_key, checked_at) VALUES (?, ?)')
    .run(key, checkedAt)

const count = (sqlite: Sqlite, where: string) =>
  Number(
    sqlite
      .prepare(`SELECT count(*) AS n FROM watched_media WHERE ${where}`)
      .get()?.n
  )

/** A supporter with alerts on and one device. */
const follower = (sqlite: Sqlite, id: string) => {
  addUser(sqlite, id, 'pro')
  sqlite
    .prepare(`UPDATE users SET prefs = '{"alerts":true}' WHERE id = ?`)
    .run(id)
  sqlite
    .prepare(
      `INSERT INTO push_subs (id, user_id, endpoint, p256dh, auth, created_at)
       VALUES (?, ?, ?, '', '', 0)`
    )
    .run(`sub-${id}`, id, `https://push.example/${id}`)
}

beforeEach(() => {
  get.mockReset().mockResolvedValue({ title: 'A film', release_date: null })
  sendPush.mockReset().mockResolvedValue('sent')
  vi.stubEnv('VAPID_PUBLIC_KEY', 'public')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'private')
})

describe('the hourly alert sweep reaches every saved title', () => {
  it('adopts all of a list longer than one tick takes', async () => {
    const { db, sqlite } = database()
    addUser(sqlite, 'u', 'pro')
    for (let id = 1; id <= 450; id++) save(sqlite, 'u', `movie:${id}`)

    for (let tick = 0; tick < 3; tick++) await runSweep(db, NOW + tick * HOUR)

    expect(count(sqlite, '1')).toBe(450)
  })

  it('checks every title once before it checks any title twice', async () => {
    const { db, sqlite } = database()
    addUser(sqlite, 'u', 'pro')
    for (let id = 1; id <= 60; id++) save(sqlite, 'u', `movie:${id}`)

    for (let tick = 0; tick < 3; tick++) await runSweep(db, NOW + tick * HOUR)

    expect(count(sqlite, 'checked_at = 0')).toBe(0)
  })

  it('spends no check on a title nobody has saved any more', async () => {
    const { db, sqlite } = database()
    addUser(sqlite, 'u', 'pro')
    for (let id = 1; id <= 25; id++) known(sqlite, `movie:${id}`, 0)
    save(sqlite, 'u', 'movie:900')
    known(sqlite, 'movie:900', 1)

    const { checked } = await runSweep(db, NOW)

    expect(checked).toBe(1)
    expect(get.mock.calls[0][0]).toContain('movie/900')
  })

  it('does not let keys it cannot read hold the front of the queue', async () => {
    const { db, sqlite } = database()
    addUser(sqlite, 'u', 'pro')
    for (let i = 0; i < 25; i++) {
      save(sqlite, 'u', `broken-${i}`)
      known(sqlite, `broken-${i}`, 0)
    }
    save(sqlite, 'u', 'movie:900')
    known(sqlite, 'movie:900', 1)

    await runSweep(db, NOW)
    await runSweep(db, NOW + HOUR)

    expect(count(sqlite, "media_key = 'movie:900' AND checked_at > 1")).toBe(1)
  })
})

describe('more devices than one tick can ring', () => {
  const release = (sqlite: Sqlite, id: number) => {
    known(sqlite, `movie:${id}`, 0)
    get.mockResolvedValue({ title: 'A film', release_date: '2026-12-30' })
  }

  it('rings the ones left out last time first', async () => {
    const { db, sqlite } = database()
    for (let i = 0; i < 30; i++) {
      const id = `u${String(i).padStart(2, '0')}`
      follower(sqlite, id)
      save(sqlite, id, 'movie:1')
    }
    release(sqlite, 1)
    expect((await runSweep(db, NOW)).pushed).toBe(20)

    for (let i = 0; i < 30; i++) {
      save(sqlite, `u${String(i).padStart(2, '0')}`, 'movie:2')
    }
    release(sqlite, 2)
    await runSweep(db, NOW + HOUR)

    expect(new Set(sendPush.mock.calls.map(([to]) => to)).size).toBe(30)
  })

  it('asks for a large audience in one bound value: D1 takes 100', async () => {
    const { db, sqlite } = database()
    for (let i = 0; i < 130; i++) {
      follower(sqlite, `u${i}`)
      save(sqlite, `u${i}`, 'movie:1')
    }
    release(sqlite, 1)
    const most = { bound: 0 }
    const counting = {
      batch: db.batch.bind(db),
      prepare: (sql: string) => {
        const statement = db.prepare(sql)
        return {
          all: () => statement.all(),
          run: () => statement.run(),
          bind: (...args: unknown[]) => {
            most.bound = Math.max(most.bound, args.length)
            return statement.bind(...args)
          },
        }
      },
    } as unknown as D1Database

    expect((await runSweep(counting, NOW)).pushed).toBe(20)
    expect(most.bound).toBeLessThanOrEqual(100)
  })
})

describe('pnpm cf:health says when the sweep falls behind', () => {
  const row = (sqlite: Sqlite) => {
    const late = NOW - LATE_AFTER_MS
    return sqlite.prepare(SWEEP_SQL).get(late, late) as {
      titles: number
      late: number
      devices: number
    }
  }

  it('counts what was saved over a day ago and not checked since', () => {
    const { sqlite } = database()
    addUser(sqlite, 'u', 'pro')
    save(sqlite, 'u', 'movie:1', NOW - 48 * HOUR) // never adopted
    save(sqlite, 'u', 'movie:2', NOW - 48 * HOUR) // checked too long ago
    known(sqlite, 'movie:2', NOW - 30 * HOUR)
    save(sqlite, 'u', 'movie:3', NOW - 48 * HOUR) // fine
    known(sqlite, 'movie:3', NOW - HOUR)
    save(sqlite, 'u', 'movie:4', NOW - HOUR) // saved an hour ago: not late yet

    expect(row(sqlite)).toEqual({ titles: 4, late: 2, devices: 0 })
  })

  it('counts nothing on an empty site', () => {
    expect(row(database().sqlite)).toEqual({ titles: 0, late: 0, devices: 0 })
  })

  it('fails on a late title and warns before a limit is reached', () => {
    const fine = { titles: 11, late: 0, devices: 0 }
    expect(sweepGrade(fine)).toBe(true)
    expect(sweepGrade({ ...fine, late: 1 })).toBe(false)
    expect(sweepGrade({ ...fine, titles: CHECKS_PER_DAY * 0.6 })).toBe('warn')
    expect(sweepGrade({ ...fine, devices: SENDS_PER_TICK + 1 })).toBe('warn')
  })

  it('grades against the limits the sweep really runs with', () => {
    const source = readFileSync('lib/push/sweep.ts', 'utf8')
    const constant = (name: string) =>
      Number(source.match(new RegExp(`const ${name} = (\\d+)`))?.[1])
    expect(CHECKS_PER_DAY).toBe(constant('CHECK_PER_TICK') * 24)
    expect(SENDS_PER_TICK).toBe(constant('MAX_SENDS'))
  })
})
