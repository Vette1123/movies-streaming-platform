/**
 * The free-plan budgets, watched from the Worker's own cron.
 *
 * 2026-12-03: 118,369 Worker invocations and Cloudflare mailed "Observability
 * usage at 90% of the daily limit". The hourly GitHub quota watch
 * (.github/workflows/quota-watch.yml) should have caught it, but GitHub ran
 * that "hourly" schedule about once a day, and the one run on 3 Dec fell
 * outside the spike. A Cloudflare cron fires on time, so the alarm lives here:
 * every 30 minutes it projects the last WINDOW_HOURS to a day, for the account
 * as a whole, and mails at ALARM of either budget. Same channel and same D1
 * row table as the relay watchdog (lib/relay-watch.ts).
 *
 * Reads with the CF_USAGE_TOKEN Worker secret: the `reely-usage-watch` user
 * token, Account Analytics Read + Workers Observability Read on this account
 * and nothing else. Without it the watch skips: it never guesses.
 */
import { readOpsRow, writeOpsRow } from './ops-health'
import { ALERT_FROM, type MailBinding } from './relay-watch'

export const USAGE_WATCH_NAME = 'usage-watch'
export const WINDOW_HOURS = 3
export const ALARM = 0.5
/** Free-plan daily ceilings: Worker requests, and Workers Logs events. */
export const LIMITS = { invocations: 100_000, logEvents: 200_000 }
/** While still high, repeat the mail at most this often. */
export const RE_ALERT_MS = 6 * 3600e3
/** The cron runs every 5 minutes; this watch takes the :00 and :30 ticks. */
export const isUsageTick = (scheduledTime: number) =>
  new Date(scheduledTime).getUTCMinutes() % 30 === 0

export type UsageState = 'ok' | 'high'

export interface Usage {
  /** Projected per day from the window. */
  invocations: number
  logEvents: number
  /** Raw window counts per Worker, for the mail. */
  byScript: Record<string, { invocations: number; logEvents: number }>
}

export const perDay = (count: number, hours: number) => (count / hours) * 24

export const classifyUsage = (usage: Usage): UsageState =>
  usage.invocations >= LIMITS.invocations * ALARM ||
  usage.logEvents >= LIMITS.logEvents * ALARM
    ? 'high'
    : 'ok'

export interface UsageDecision {
  notify: boolean
  next: { state: UsageState; since: number; notifiedAt: number }
}

/**
 * Mail when usage turns high, again every RE_ALERT_MS while it stays high,
 * and once when it recovers. The first tick ever records quietly when ok.
 */
export function decideUsage(
  prev: { state: string; since: number; notifiedAt: number } | null,
  state: UsageState,
  now: number
): UsageDecision {
  const changed = prev?.state !== state
  const since = changed ? now : (prev?.since ?? now)
  const notifiedAt = prev?.notifiedAt ?? 0
  const becameHigh = state === 'high' && changed
  const stillHighAndDue = state === 'high' && now - notifiedAt >= RE_ALERT_MS
  const recovered = state === 'ok' && prev?.state === 'high'
  const notify = becameHigh || stillHighAndDue || recovered
  return {
    notify,
    next: { state, since, notifiedAt: notify ? now : notifiedAt },
  }
}

const pct = (value: number, limit: number) =>
  `${Math.round((100 * value) / limit)}%`

export function composeUsageMessage(
  usage: Usage,
  state: UsageState
): { subject: string; text: string } {
  const lines = Object.entries(usage.byScript)
    .sort((a, b) => b[1].invocations - a[1].invocations)
    .map(
      ([name, n]) =>
        `  ${name.padEnd(28)} ${n.invocations} invocations, ${n.logEvents} log events`
    )
  const subject =
    state === 'high'
      ? `Reely: Worker usage past ${ALARM * 100}% of a free daily limit`
      : 'Reely: Worker usage back under the alarm'
  return {
    subject,
    text: [
      `Projected from the last ${WINDOW_HOURS}h, account-wide:`,
      `  invocations ${Math.round(usage.invocations)}/day (${pct(usage.invocations, LIMITS.invocations)} of ${LIMITS.invocations})`,
      `  log events  ${Math.round(usage.logEvents)}/day (${pct(usage.logEvents, LIMITS.logEvents)} of ${LIMITS.logEvents})`,
      '',
      `Last ${WINDOW_HOURS}h by Worker:`,
      ...lines,
      '',
      'Who is calling: `pnpm cf:health 3 --quota`, `pnpm cf:cpu 3`.',
      'Refuse a crawler in config/blocked-crawlers.json (robots.txt + WAF);',
      'sample a loud Worker with observability.head_sampling_rate.',
      '',
      '-- ',
      "Sent by lib/usage-watch.ts from the site's cron.",
    ].join('\n'),
  }
}

export interface UsageWatchEnv {
  DB?: D1Database
  ALERT_EMAIL?: MailBinding
  ALERT_EMAIL_TO?: string
  CF_USAGE_TOKEN?: string
  CF_ACCOUNT_ID?: string
}

async function cfJson(
  fetcher: typeof fetch,
  token: string,
  url: string,
  body: unknown
) {
  const res = await fetcher(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${url.split('/v4/')[1]} ${res.status}`)
  return (await res.json()) as Record<string, unknown>
}

/** The window's counts from Cloudflare, projected to a day. */
export async function readUsage(
  token: string,
  account: string,
  now: number,
  fetcher: typeof fetch = fetch
): Promise<Usage> {
  const from = now - WINDOW_HOURS * 3600e3
  const iso = (ms: number) => new Date(ms).toISOString()
  const [gql, logs] = await Promise.all([
    cfJson(fetcher, token, 'https://api.cloudflare.com/client/v4/graphql', {
      query: `query{viewer{accounts(filter:{accountTag:"${account}"}){w: workersInvocationsAdaptive(limit:100,filter:{datetime_geq:"${iso(from)}",datetime_leq:"${iso(now)}"}){dimensions{scriptName} sum{requests}}}}}`,
    }),
    cfJson(
      fetcher,
      token,
      `https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`,
      {
        queryId: 'usage-watch',
        timeframe: { from, to: now },
        view: 'calculations',
        parameters: {
          calculations: [{ operator: 'count' }],
          groupBys: [{ type: 'string', value: '$metadata.service' }],
          limit: 50,
        },
      }
    ),
  ])
  type GqlRow = {
    dimensions: { scriptName: string }
    sum: { requests: number }
  }
  type LogRow = { value: number; groups?: { value: string }[] }
  const gqlRows = (
    gql as { data?: { viewer?: { accounts?: { w?: GqlRow[] }[] } } }
  ).data?.viewer?.accounts?.[0]?.w
  const logRows = (
    logs as { result?: { calculations?: { aggregates?: LogRow[] }[] } }
  ).result?.calculations?.[0]?.aggregates
  if (!gqlRows || !logRows) throw new Error('usage query returned no rows')

  const byScript: Usage['byScript'] = {}
  const entry = (name: string) =>
    (byScript[name] ??= { invocations: 0, logEvents: 0 })
  for (const r of gqlRows)
    entry(r.dimensions.scriptName).invocations += r.sum.requests
  for (const r of logRows)
    entry(r.groups?.[0]?.value ?? '?').logEvents += r.value
  const total = (key: 'invocations' | 'logEvents') =>
    Object.values(byScript).reduce((sum, n) => sum + n[key], 0)
  return {
    invocations: perDay(total('invocations'), WINDOW_HOURS),
    logEvents: perDay(total('logEvents'), WINDOW_HOURS),
    byScript,
  }
}

export async function runUsageWatch(
  env: UsageWatchEnv,
  now: number = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<Record<string, unknown>> {
  const { DB: db, CF_USAGE_TOKEN: token, CF_ACCOUNT_ID: account } = env
  if (!db || !token || !account) return { skipped: 'no db, token or account' }

  const usage = await readUsage(token, account, now, fetcher)
  const state = classifyUsage(usage)
  const prev = await readOpsRow(db, USAGE_WATCH_NAME)
  const decision = decideUsage(prev, state, now)
  const summary = {
    state,
    invocations: Math.round(usage.invocations),
    logEvents: Math.round(usage.logEvents),
  }
  if (!decision.notify) {
    if (!prev || prev.state !== state)
      await writeOpsRow(db, USAGE_WATCH_NAME, decision.next)
    return { ...summary, notified: false }
  }
  const to = env.ALERT_EMAIL_TO?.trim()
  if (!env.ALERT_EMAIL || !to)
    return { ...summary, notified: false, reason: 'no mail' }
  // The row advances only after the send, so a failed send retries next tick.
  await env.ALERT_EMAIL.send({
    from: ALERT_FROM,
    to,
    ...composeUsageMessage(usage, state),
  })
  await writeOpsRow(db, USAGE_WATCH_NAME, decision.next)
  return { ...summary, notified: true }
}
