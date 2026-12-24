import { beforeEach, describe, expect, it } from 'vitest'

import { createSession } from '@/lib/auth/session'
import { loadDirectory } from '@/lib/community/routes'
import { handleLists, loadPublicList } from '@/lib/lists/routes'
import { loadPublicProfile } from '@/lib/profile/routes'
import { handlePushSubscribe } from '@/lib/push/routes'

import { addUser, sqliteD1 } from './helpers/sqlite-d1'

// What stays reachable when support ends: a published list keeps its page, so
// its owner has to keep the switch. Each of these answered 402 before.

let db: D1Database
let sqlite: ReturnType<typeof sqliteD1>['sqlite']
const cookies: Record<string, string> = {}

const PAST = Date.now() - 1000

beforeEach(async () => {
  const opened = sqliteD1(
    '0001_accounts.sql',
    '0005_profiles_and_gifts.sql',
    '0007_community.sql',
    '0015_pro_until.sql',
    '0018_referral_activation.sql'
  )
  db = opened.db
  sqlite = opened.sqlite
  for (const id of ['pro', 'lapsed', 'other']) {
    addUser(sqlite, id, 'pro')
    cookies[id] = await createSession(db, id, Date.now())
  }
  sqlite.prepare("UPDATE users SET pro_until = ? WHERE id = 'lapsed'").run(PAST)
})

const send = (who: string, path: string, body?: unknown) =>
  new Request(`https://reely.space${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Cookie: `reely_session=${cookies[who]}` },
    body: body ? JSON.stringify(body) : undefined,
  })

const addList = (
  owner: string,
  id: string,
  { published = 1, smart = null as string | null } = {}
) =>
  sqlite
    .prepare(
      `INSERT INTO lists (id, user_id, name, items, published, slug, smart_query, created_at, updated_at)
       VALUES (?, ?, ?, '[]', ?, ?, ?, 1, 1)`
    )
    .run(id, owner, id, published, `${id}-slug`, smart)

const listsOf = async (who: string) =>
  (
    (await (await handleLists(send(who, '/api/lists'), db)).json()) as {
      lists: { id: string; slug: string | null }[]
    }
  ).lists

describe('lists after support ends', () => {
  it('can still be seen, made private and deleted by their owner', async () => {
    addList('lapsed', 'marathon')
    expect(await listsOf('lapsed')).toHaveLength(1)
    expect(await loadPublicList(db, 'marathon-slug')).not.toBeNull()

    const act = async (action: string) =>
      (
        await handleLists(
          send('lapsed', '/api/lists', { action, id: 'marathon' }),
          db
        )
      ).status
    expect(await act('unpublish')).toBe(200)
    expect(await loadPublicList(db, 'marathon-slug')).toBeNull()

    for (const action of ['publish', 'save'])
      expect(await act(action)).toBe(402)
    expect(await loadPublicList(db, 'marathon-slug')).toBeNull()

    expect(await act('delete')).toBe(200)
    expect(await listsOf('lapsed')).toEqual([])
  })

  it('are nobody else’s to take down', async () => {
    addList('pro', 'mine')
    for (const action of ['unpublish', 'delete'])
      await handleLists(
        send('lapsed', '/api/lists', { action, id: 'mine' }),
        db
      )
    expect(await loadPublicList(db, 'mine-slug')).not.toBeNull()
  })
})

describe('alerts, one switch per device', () => {
  const device = (name: string, unsubscribe = false) => ({
    endpoint: `https://push.example/${name}`,
    keys: { p256dh: 'key', auth: 'auth' },
    unsubscribe,
  })
  const post = async (who: string, body: unknown) => {
    const response = await handlePushSubscribe(
      send(who, '/api/push/subscribe', body),
      db
    )
    return { status: response.status, body: await response.json() }
  }

  it('says how many devices are left, so the last one turns the account off', async () => {
    await post('pro', device('phone'))
    await post('pro', device('laptop'))
    expect(await post('pro', device('phone', true))).toEqual({
      status: 200,
      body: { success: true, devices: 1 },
    })
    expect((await post('pro', device('laptop', true))).body).toMatchObject({
      devices: 0,
    })
  })

  it('can be turned off, and not on, after support ends', async () => {
    sqlite
      .prepare("UPDATE push_subs SET user_id = 'lapsed' WHERE user_id = 'pro'")
      .run()
    expect((await post('lapsed', device('phone', true))).status).toBe(200)
    expect((await post('lapsed', device('phone'))).status).toBe(402)
  })
})

describe('the community page', () => {
  const claim = (id: string, open: 0 | 1, created: number) =>
    sqlite
      .prepare(
        'UPDATE users SET handle = ?, profile_public = ?, created_at = ? WHERE id = ?'
      )
      .run(`${id}-handle`, open, created, id)

  it('does not name the owner of a private profile', async () => {
    addList('pro', 'mine')
    claim('pro', 0, 1)
    const { lists } = await loadDirectory(db, Date.now())
    expect(lists).toHaveLength(1)
    expect(JSON.stringify(lists)).not.toContain('pro-handle')
  })

  it('gives its places to supporters, not to profiles that no longer answer', async () => {
    for (let i = 0; i < 20; i++) {
      addUser(sqlite, `old${i}`, 'pro')
      claim(`old${i}`, 1, i)
      sqlite
        .prepare('UPDATE users SET pro_until = ? WHERE id = ?')
        .run(PAST, `old${i}`)
    }
    claim('pro', 1, 1000)
    const { people } = await loadDirectory(db, Date.now())
    expect(people.map((person) => person.handle)).toEqual(['pro-handle'])
  })

  it('knows which lists on a profile update themselves', async () => {
    claim('pro', 1, 1)
    addList('pro', 'mine')
    addList('pro', 'smart', { smart: 'genre=27&mediaType=movie' })
    const profile = await loadPublicProfile(db, 'pro-handle', Date.now())
    expect(
      Object.fromEntries(profile!.lists.map((l) => [l.name, l.smart]))
    ).toEqual({ mine: false, smart: true })
  })
})
