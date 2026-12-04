import { describe, expect, it } from 'vitest'

import {
  classifyUsage,
  decideUsage,
  isUsageTick,
  RE_ALERT_MS,
  runUsageWatch,
  type Usage,
} from '@/lib/usage-watch'

/**
 * 2026-12-03: 118,369 invocations, Cloudflare's "Observability usage at 90%"
 * email, and no alarm of ours, because GitHub ran the hourly quota watch about
 * once a day. This watch runs on the Worker's own cron and must mail at 50%.
 */
const usage = (invocations: number, logEvents: number): Usage => ({
  invocations,
  logEvents,
  byScript: {},
})

describe('classifyUsage', () => {
  it('is high at half of either free daily limit', () => {
    expect(classifyUsage(usage(49_999, 99_999))).toBe('ok')
    expect(classifyUsage(usage(50_000, 0))).toBe('high')
    expect(classifyUsage(usage(0, 100_000))).toBe('high')
    // 3 Dec, projected from its busiest hours.
    expect(classifyUsage(usage(118_369, 118_694))).toBe('high')
  })
})

describe('decideUsage', () => {
  const T = 1_000_000_000
  it('records ok quietly, mails on high, repeats only after RE_ALERT_MS', () => {
    expect(decideUsage(null, 'ok', T).notify).toBe(false)
    const high = decideUsage(
      { state: 'ok', since: 0, notifiedAt: 0 },
      'high',
      T
    )
    expect(high.notify).toBe(true)
    expect(decideUsage(high.next, 'high', T + RE_ALERT_MS - 1).notify).toBe(
      false
    )
    expect(decideUsage(high.next, 'high', T + RE_ALERT_MS).notify).toBe(true)
    expect(decideUsage(high.next, 'ok', T + 1).notify).toBe(true)
  })
})

describe('isUsageTick', () => {
  it('takes the :00 and :30 ticks of the 5-minute cron', () => {
    expect(isUsageTick(Date.UTC(2026, 11, 4, 9, 30))).toBe(true)
    expect(isUsageTick(Date.UTC(2026, 11, 4, 10, 0))).toBe(true)
    expect(isUsageTick(Date.UTC(2026, 11, 4, 10, 5))).toBe(false)
  })
})

function fakeDb() {
  let row: { state: string; since: number; notified_at: number } | null = null
  return {
    get row() {
      return row
    },
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => (/^select/i.test(sql) ? row : null),
            run: async () => {
              row = {
                state: String(args[1]),
                since: Number(args[2]),
                notified_at: Number(args[3]),
              }
              return { success: true }
            },
          }
        },
      }
    },
  } as unknown as D1Database & { readonly row: { state: string } | null }
}

/** Cloudflare answering with `requests` invocations and `events` log events over the 3h window. */
const cloudflare = (requests: number, events: number) =>
  (async (url: string) =>
    Response.json(
      String(url).endsWith('/graphql')
        ? {
            data: {
              viewer: {
                accounts: [
                  {
                    w: [
                      {
                        dimensions: { scriptName: 'movies-streaming-platform' },
                        sum: { requests },
                      },
                    ],
                  },
                ],
              },
            },
          }
        : {
            result: {
              calculations: [
                {
                  aggregates: [
                    {
                      value: events,
                      groups: [{ value: 'movies-streaming-platform' }],
                    },
                  ],
                },
              ],
            },
          }
    )) as unknown as typeof fetch

describe('runUsageWatch', () => {
  const env = (db: D1Database, sent: { subject: string }[]) => ({
    DB: db,
    CF_USAGE_TOKEN: 't',
    CF_ACCOUNT_ID: 'a',
    ALERT_EMAIL_TO: 'owner@example.com',
    ALERT_EMAIL: { send: async (m: { subject: string }) => void sent.push(m) },
  })

  it('mails once when a 3h window projects past half the cap', async () => {
    const db = fakeDb()
    const sent: { subject: string }[] = []
    const now = Date.UTC(2026, 11, 3, 12, 0)
    // 15,000 in 3h is 120,000/day: the 3 Dec shape.
    const first = await runUsageWatch(
      env(db, sent),
      now,
      cloudflare(15_000, 15_000)
    )
    expect(first).toMatchObject({ state: 'high', notified: true })
    expect(sent[0].subject).toMatch(/past 50%/)
    await runUsageWatch(env(db, sent), now + 1800e3, cloudflare(15_000, 15_000))
    expect(sent).toHaveLength(1)
    expect(db.row?.state).toBe('high')
  })

  it('stays quiet on a normal day', async () => {
    const db = fakeDb()
    const sent: { subject: string }[] = []
    const result = await runUsageWatch(
      env(db, sent),
      Date.now(),
      cloudflare(3_000, 1_500)
    )
    expect(result).toMatchObject({ state: 'ok', notified: false })
    expect(sent).toHaveLength(0)
  })

  it('skips without a token rather than guessing', async () => {
    const result = await runUsageWatch(
      { DB: fakeDb() },
      Date.now(),
      cloudflare(0, 0)
    )
    expect(result).toEqual({ skipped: 'no db, token or account' })
  })
})
