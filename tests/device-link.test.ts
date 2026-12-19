import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  DEVICE_LINK_TTL_MS,
  DEVICE_START_LIMIT,
  handleDeviceApprove,
  handleDevicePoll,
  handleDeviceStart,
} from '@/lib/auth/device'
import {
  formatUserCode,
  mintUserCode,
  normaliseUserCode,
} from '@/lib/auth/device-code'
import { bearerOf, createSession, loadSession } from '@/lib/auth/session'
import { sha256Hex } from '@/lib/token'

import { addUser, sqliteD1 } from './helpers/sqlite-d1'

const post = (body: unknown, cookie?: string) =>
  new Request('https://www.reely.space/api/device/x', {
    method: 'POST',
    headers: cookie ? { Cookie: `reely_session=${cookie}` } : {},
    body: JSON.stringify(body),
  })

describe('device codes', () => {
  it('mints codes that survive the trip through a person', () => {
    const code = mintUserCode(new Uint8Array(8).fill(200))
    expect(code).toHaveLength(8)
    expect(normaliseUserCode(formatUserCode(code).toLowerCase())).toBe(code)
    expect(normaliseUserCode(` ${formatUserCode(code)} `)).toBe(code)
  })

  it('refuses what cannot be a code', () => {
    for (const bad of [
      null,
      7,
      '',
      'BCDF',
      'BCDFGHJKL',
      'OOOOIIII',
      "';--AAAA",
    ]) {
      expect(normaliseUserCode(bad)).toBeNull()
    }
  })
})

describe('bearerOf', () => {
  const withAuth = (value?: string) =>
    new Request('https://x.test', {
      headers: value ? { Authorization: value } : {},
    })

  it('reads a bearer token and nothing else', () => {
    expect(bearerOf(withAuth('Bearer abc'))).toBe('abc')
    expect(bearerOf(withAuth('Basic abc'))).toBeNull()
    expect(bearerOf(withAuth('Bearer '))).toBeNull()
    expect(bearerOf(withAuth())).toBeNull()
  })
})

describe('linking a TV', () => {
  let db: D1Database
  let sqlite: ReturnType<typeof sqliteD1>['sqlite']
  let supporter: string
  let free: string

  const start = async () => {
    const response = await handleDeviceStart(post({}), db)
    return response.json() as Promise<{
      deviceCode: string
      userCode: string
      verifyUrl: string
    }>
  }
  const poll = (deviceCode: string) =>
    handleDevicePoll(post({ deviceCode }), db)

  beforeEach(async () => {
    const opened = sqliteD1(
      '0001_accounts.sql',
      '0005_profiles_and_gifts.sql',
      '0013_device_links.sql',
      '0015_pro_until.sql',
      '0018_referral_activation.sql',
      '0019_device_start_ip.sql'
    )
    db = opened.db
    sqlite = opened.sqlite
    addUser(sqlite, 'supporter', 'pro')
    addUser(sqlite, 'free', null)
    supporter = await createSession(db, 'supporter', Date.now())
    free = await createSession(db, 'free', Date.now())
  })

  it('pends, then hands over exactly one working session', async () => {
    const { deviceCode, userCode, verifyUrl } = await start()
    expect(verifyUrl).toBe('reely.space/link')
    expect((await (await poll(deviceCode)).json()).status).toBe('pending')

    const approved = await handleDeviceApprove(
      post({ code: userCode }, supporter),
      db
    )
    expect(approved.status).toBe(200)

    const { status, token } = await (await poll(deviceCode)).json()
    expect(status).toBe('approved')
    const user = await loadSession(db, token, Date.now())
    expect(user?.id).toBe('supporter')

    // Collected once: the row is gone, so a replay gets nothing.
    expect((await poll(deviceCode)).status).toBe(410)
  })

  it('refuses a free account, and leaves the code unclaimed', async () => {
    const { deviceCode, userCode } = await start()
    const refused = await handleDeviceApprove(
      post({ code: userCode }, free),
      db
    )
    expect(refused.status).toBe(402)
    expect((await (await poll(deviceCode)).json()).status).toBe('pending')
  })

  it('refuses anyone not signed in', async () => {
    const { userCode } = await start()
    const refused = await handleDeviceApprove(post({ code: userCode }), db)
    expect(refused.status).toBe(401)
  })

  it('will not let a second account claim a claimed code', async () => {
    const { userCode } = await start()
    await handleDeviceApprove(post({ code: userCode }, supporter), db)
    const again = await handleDeviceApprove(
      post({ code: userCode }, supporter),
      db
    )
    expect(again.status).toBe(404)
  })

  it('treats an expired code as gone on both sides', async () => {
    const { deviceCode, userCode } = await start()
    const real = Date.now
    Date.now = () => real() + DEVICE_LINK_TTL_MS + 1
    try {
      const late = await createSession(db, 'supporter', Date.now())
      expect(
        (await handleDeviceApprove(post({ code: userCode }, late), db)).status
      ).toBe(404)
      expect((await poll(deviceCode)).status).toBe(410)
    } finally {
      Date.now = real
    }
  })
})

/**
 * /api/device/start is unauthenticated and writes a row. The free-plan WAF
 * allows only one rate-limit rule, so the real per-address budget lives in the
 * handler against the hashed CF-Connecting-IP.
 */
describe('device sign-in start budget', () => {
  let db: D1Database
  let sqlite: ReturnType<typeof sqliteD1>['sqlite']

  const startFrom = (ip?: string, secret?: string) => {
    const headers: Record<string, string> = {}
    if (ip) headers['CF-Connecting-IP'] = ip
    const request = new Request('https://www.reely.space/api/device/start', {
      method: 'POST',
      headers,
    })
    return handleDeviceStart(request, db, secret)
  }

  const rows = () =>
    sqlite
      .prepare('SELECT ip_hash FROM device_links ORDER BY created_at')
      .all() as { ip_hash: string | null }[]

  beforeEach(() => {
    const opened = sqliteD1(
      '0001_accounts.sql',
      '0013_device_links.sql',
      '0019_device_start_ip.sql'
    )
    db = opened.db
    sqlite = opened.sqlite
  })

  it('caps one address at the limit and leaves other addresses alone', async () => {
    const ip = '203.0.113.9'
    for (let i = 0; i < DEVICE_START_LIMIT; i++) {
      expect((await startFrom(ip, 'secret')).status).toBe(200)
    }
    const blocked = await startFrom(ip, 'secret')
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toMatchObject({ success: false })
    expect(rows()).toHaveLength(DEVICE_START_LIMIT)

    expect((await startFrom('203.0.113.10', 'secret')).status).toBe(200)
    expect(rows()).toHaveLength(DEVICE_START_LIMIT + 1)
  })

  it('stores only a keyed hash of the address', async () => {
    const ip = '198.51.100.44'
    expect((await startFrom(ip, 'secret')).status).toBe(200)
    const stored = rows()[0].ip_hash
    expect(stored).toBe(await sha256Hex(`secret:${ip}`))
    expect(stored).not.toBe(await sha256Hex(ip))
    expect(stored).not.toContain(ip)

    await startFrom('198.51.100.45', 'other-secret')
    expect(rows()[1].ip_hash).not.toBe(await sha256Hex(`secret:198.51.100.45`))
  })

  it('frees the budget once the old codes expire', async () => {
    const ip = '203.0.113.11'
    const real = Date.now
    const t0 = real()
    let now = t0
    Date.now = () => now
    try {
      for (let i = 0; i < DEVICE_START_LIMIT; i++) {
        expect((await startFrom(ip, 'secret')).status).toBe(200)
      }
      expect((await startFrom(ip, 'secret')).status).toBe(429)

      now = t0 + DEVICE_LINK_TTL_MS + 1
      expect((await startFrom(ip, 'secret')).status).toBe(200)
      expect(rows()).toHaveLength(1)
    } finally {
      Date.now = real
    }
  })

  it('skips the budget when the address or hashing secret is absent', async () => {
    for (let i = 0; i < DEVICE_START_LIMIT + 2; i++) {
      expect((await startFrom('203.0.113.12')).status).toBe(200)
      expect((await startFrom(undefined, 'secret')).status).toBe(200)
    }
    expect(rows().every((row) => row.ip_hash === null)).toBe(true)
    expect(rows()).toHaveLength((DEVICE_START_LIMIT + 2) * 2)
  })

  it('is covered by the shared free-plan WAF rate-limit rule', () => {
    const waf = readFileSync('scripts/cf-waf-setup.mjs', 'utf8')
    expect(waf).toContain(
      'starts_with(http.request.uri.path, "/api/device/start")'
    )
  })
})
