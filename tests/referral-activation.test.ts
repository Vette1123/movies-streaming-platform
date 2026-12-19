import { beforeEach, describe, expect, it } from 'vitest'

import { createSession } from '@/lib/auth/session'
import { isEntitled } from '@/lib/billing/entitlement'
import {
  activateReferral,
  handleGifts,
  MAX_REFERRAL_MONTHS,
  REFERRALS_PER_MONTH,
  stampReferrer,
} from '@/lib/billing/gifts'
import { extendedEnd, MONTH_MS } from '@/lib/billing/months'
import { ticketDenial } from '@/lib/pro/ticket-access'

import { addUser, sqliteD1 } from './helpers/sqlite-d1'

const NOW = Date.parse('2026-12-17T12:00:00Z')
const INVITE = 'inv_aaaaaaaaaa'

const withCookie = (body: unknown, cookie: string, url = '/api/gifts') =>
  new Request(`https://www.reely.space${url}`, {
    method: 'POST',
    headers: {
      Cookie: `reely_session=${cookie}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

const getGifts = (cookie: string) =>
  new Request('https://www.reely.space/api/gifts', {
    headers: { Cookie: `reely_session=${cookie}` },
  })

/**
 * Referral months are entitlement, and a Google account costs nothing. These
 * tests pin the rule that an empty sign-up counts for nobody and that the
 * payout is exactly once per activated threshold, capped.
 */
describe('referral activation', () => {
  let db: D1Database
  let sqlite: ReturnType<typeof sqliteD1>['sqlite']
  let referrerCookie: string

  beforeEach(async () => {
    const opened = sqliteD1(
      '0001_accounts.sql',
      '0005_profiles_and_gifts.sql',
      '0011_invite_codes.sql',
      '0014_player_trials.sql',
      '0015_pro_until.sql',
      '0018_referral_activation.sql'
    )
    db = opened.db
    sqlite = opened.sqlite
    addUser(sqlite, 'referrer', null)
    sqlite
      .prepare('UPDATE users SET invite_code = ? WHERE id = ?')
      .run(INVITE, 'referrer')
    referrerCookie = await createSession(db, 'referrer', NOW)
  })

  const addReferred = (id: string) => {
    addUser(sqlite, id, null)
    return id
  }

  const monthsAwarded = (id = 'referrer') =>
    Number(
      (
        sqlite
          .prepare('SELECT referral_months_awarded FROM users WHERE id = ?')
          .get(id) as { referral_months_awarded: number }
      ).referral_months_awarded
    )

  const endsAt = (id = 'referrer') =>
    sqlite.prepare('SELECT sub_ends_at FROM users WHERE id = ?').get(id) as {
      sub_ends_at: number | null
    }

  it('stamps the link on sign-up without counting or paying yet', async () => {
    for (let i = 0; i < REFERRALS_PER_MONTH; i++) {
      const id = addReferred(`friend-${i}`)
      expect(await stampReferrer(db, id, INVITE)).toBe('referrer')
    }

    const referrer = sqlite
      .prepare('SELECT grants, sub_ends_at FROM users WHERE id = ?')
      .get('referrer') as { grants: string | null; sub_ends_at: number | null }
    expect(referrer.sub_ends_at).toBeNull()
    expect(monthsAwarded()).toBe(0)

    const overview = await (
      await handleGifts(getGifts(referrerCookie), db)
    ).json()
    expect(overview.referrals).toBe(0)
    expect(overview.pendingReferrals).toBe(REFERRALS_PER_MONTH)
    expect(overview.earned).toBe(0)
  })

  it('refuses self-referral and ignores a cookie naming nobody', async () => {
    expect(await stampReferrer(db, 'referrer', INVITE)).toBeNull()
    expect(await stampReferrer(db, 'referrer', 'inv_zzzzzzzzzz')).toBeNull()
    expect(await stampReferrer(db, 'referrer', null)).toBeNull()
    const row = sqlite
      .prepare('SELECT referred_by FROM users WHERE id = ?')
      .get('referrer') as { referred_by: string | null }
    expect(row.referred_by).toBeNull()
  })

  it('counts a referral once, no matter how often activation is called', async () => {
    const friend = addReferred('friend')
    await stampReferrer(db, friend, INVITE)

    const first = await activateReferral(db, friend, NOW)
    expect(first.activated).toBe(true)
    const second = await activateReferral(db, friend, NOW + 1000)
    expect(second).toEqual({ activated: false, monthsGranted: 0 })

    const overview = await (
      await handleGifts(getGifts(referrerCookie), db)
    ).json()
    expect(overview.referrals).toBe(1)
    expect(overview.pendingReferrals).toBe(0)
  })

  it('pays one month on the third activated friend, not the second', async () => {
    const friends = ['a', 'b', 'c', 'd', 'e', 'f']
    for (const id of friends) {
      addReferred(id)
      await stampReferrer(db, id, INVITE)
    }

    expect((await activateReferral(db, 'a', NOW)).monthsGranted).toBe(0)
    expect((await activateReferral(db, 'b', NOW)).monthsGranted).toBe(0)
    expect(endsAt().sub_ends_at).toBeNull()

    const third = await activateReferral(db, 'c', NOW)
    expect(third.monthsGranted).toBe(1)
    expect(monthsAwarded()).toBe(1)
    expect(endsAt().sub_ends_at).toBe(NOW + MONTH_MS)
    expect(
      isEntitled(
        sqlite
          .prepare('SELECT * FROM users WHERE id = ?')
          .get('referrer') as never,
        NOW
      )
    ).toBe(true)

    // 4 and 5 are not a new threshold; 6 pays a second month on top.
    expect((await activateReferral(db, 'd', NOW)).monthsGranted).toBe(0)
    expect((await activateReferral(db, 'e', NOW)).monthsGranted).toBe(0)
    const sixth = await activateReferral(db, 'f', NOW)
    expect(sixth.monthsGranted).toBe(1)
    expect(monthsAwarded()).toBe(2)
    expect(endsAt().sub_ends_at).toBe(extendedEnd(NOW + MONTH_MS, 1, NOW))
  })

  it('pays a threshold crossed by two racing activations only once', async () => {
    for (const id of ['a', 'b', 'c']) {
      addReferred(id)
      await stampReferrer(db, id, INVITE)
    }
    await activateReferral(db, 'a', NOW)
    await activateReferral(db, 'b', NOW)
    const [first, second] = await Promise.all([
      activateReferral(db, 'c', NOW),
      activateReferral(db, 'c', NOW + 1),
    ])
    expect(first.monthsGranted + second.monthsGranted).toBe(1)
    expect(monthsAwarded()).toBe(1)
  })

  it('stops paying at the cap however many accounts activate', async () => {
    const total = (MAX_REFERRAL_MONTHS + 2) * REFERRALS_PER_MONTH
    for (let i = 0; i < total; i++) {
      const id = `f-${i}`
      addReferred(id)
      await stampReferrer(db, id, INVITE)
      await activateReferral(db, id, NOW)
    }
    expect(monthsAwarded()).toBe(MAX_REFERRAL_MONTHS)
    expect(endsAt().sub_ends_at).toBe(NOW + MAX_REFERRAL_MONTHS * MONTH_MS)

    const overview = await (
      await handleGifts(getGifts(referrerCookie), db)
    ).json()
    expect(overview.earned).toBe(MAX_REFERRAL_MONTHS)
    expect(overview.referrals).toBe(total)
  })

  it('lets a free account activate through /api/gifts without a session error', async () => {
    const friend = addReferred('friend')
    await stampReferrer(db, friend, INVITE)
    const cookie = await createSession(db, friend, NOW)

    const response = await handleGifts(
      withCookie({ action: 'activate' }, cookie),
      db
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      success: true,
      activated: true,
    })
    expect(
      (await (await handleGifts(getGifts(referrerCookie), db)).json()).referrals
    ).toBe(1)

    const again = await handleGifts(
      withCookie({ action: 'activate' }, cookie),
      db
    )
    expect(await again.json()).toMatchObject({ activated: false })
  })

  it('activates a referral when the new account mints a playback ticket', async () => {
    // Three friends so the third mint pays the referrer.
    const friends = ['a', 'b', 'c']
    for (const id of friends) {
      addReferred(id)
      await stampReferrer(db, id, INVITE)
    }
    for (const id of friends.slice(0, 2)) {
      const cookie = await createSession(db, id, NOW)
      expect(
        await ticketDenial(db, {
          bearer: null,
          cookie,
          ip: '203.0.113.7',
          secret: 'secret',
          media: 'movie:550',
          now: NOW,
        })
      ).toBeNull()
    }
    expect(monthsAwarded()).toBe(0)

    const third = await createSession(db, 'c', NOW)
    expect(
      await ticketDenial(db, {
        bearer: null,
        cookie: third,
        ip: '203.0.113.7',
        secret: 'secret',
        media: 'movie:550',
        now: NOW,
      })
    ).toBeNull()
    expect(monthsAwarded()).toBe(1)
    expect(endsAt().sub_ends_at).toBe(NOW + MONTH_MS)
  })
})
