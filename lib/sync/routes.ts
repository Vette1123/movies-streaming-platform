/**
 * The synced library: watchlist, watch history, per-episode completion, and
 * resume points, kept the same on every device someone signs in on.
 *
 * The hard part of any sync is not the transport, it is what happens when two
 * devices disagree. The rule here is **last write wins, per item**, with
 * tombstones for deletes — which is the correct model for this data: every item
 * is independent, edits are rare, and the worst a wrong merge can do is put a
 * title back in a watchlist, not lose work.
 *
 * One endpoint does both directions. A separate pull would double the request
 * count against the 100k/day cap for no benefit, and the client always wants
 * both halves at once anyway.
 */

import { loadSession, sessionCookieOf } from '@/lib/auth/session'
import { isEntitled } from '@/lib/billing/entitlement'
import { activateReferral } from '@/lib/billing/gifts'

import { MAX_CHANGES, MAX_SYNC_BYTES } from './limits'

/**
 * The stores, as an allowlist. `store` lands in a primary key, so an unbounded
 * value would let a client write unlimited distinct rows under one account —
 * the cheapest possible way to fill someone else's database.
 */
export const SYNC_STORES = [
  'watchlist',
  'history',
  'completed',
  'resume',
  // Your own score and note per title. Same row shape as the rest; see the
  // rating/note fields on WatchedItem.
  'reviews',
  // "Not interested" — titles to keep out of recommendations and rails.
  //
  // It rides the ordinary per-title sync rather than a table of its own, which
  // also means lib/foryou/routes.ts excludes it for free: readLibrary() adds
  // EVERY key from EVERY store to its exclusion set, so a hidden title stops
  // being recommended the moment it syncs, with no change there at all.
  'hidden',
]

/** Per pull. Far above any realistic delta between two visits. */
export const MAX_PULL_ROWS = 2000
/**
 * How far behind "now" the cursor a client gets back is.
 *
 * A row is stamped when its request starts and is readable when its write
 * commits. A pull that lands between the two would store a cursor past a row it
 * never saw. Re-reading the last few seconds is free, because applying a row
 * twice changes nothing; missing one is permanent.
 */
const SETTLE_MS = 10_000
const MAX_KEY_LENGTH = 64
/** One item's JSON. A WatchedItem with a long overview is ~1 KB. */
const MAX_PAYLOAD_LENGTH = 4096

export interface SyncChange {
  store: string
  key: string
  /** The item's JSON, or null for a tombstone. */
  payload: string | null
  updated_at: number
}

/**
 * Validate and clamp one batch of incoming changes.
 *
 * Pure, and separated from the SQL for exactly that reason: this is where every
 * hostile or merely broken input is dealt with, and it is the part worth
 * testing exhaustively.
 *
 * `updated_at` is the CLIENT's clock. A device running three hours fast would
 * otherwise pin its version of every item as permanently newest — no later edit
 * from any other device could ever win. Clamping to server-now bounds that to
 * whatever skew exists within one request.
 */
export function normaliseChanges(input: unknown, now: number): SyncChange[] {
  if (!Array.isArray(input)) return []
  const out: SyncChange[] = []

  for (const raw of input.slice(0, MAX_CHANGES)) {
    if (!raw || typeof raw !== 'object') continue
    const change = raw as Record<string, unknown>

    const store = change.store
    const key = change.key
    if (typeof store !== 'string' || !SYNC_STORES.includes(store)) continue
    if (typeof key !== 'string' || !key || key.length > MAX_KEY_LENGTH) continue

    let payload: string | null = null
    if (change.payload !== null && change.payload !== undefined) {
      // Accept an object and serialise it here, so the client never has to
      // double-encode and the column always holds one shape.
      const encoded =
        typeof change.payload === 'string'
          ? change.payload
          : JSON.stringify(change.payload)
      if (typeof encoded !== 'string' || encoded.length > MAX_PAYLOAD_LENGTH) {
        continue
      }
      // The public profile runs json_extract over this column, and one row that
      // is not JSON makes that whole query throw.
      if (typeof change.payload === 'string' && !isJson(encoded)) continue
      payload = encoded
    }

    const stamp = Number(change.updated_at)
    if (!Number.isFinite(stamp) || stamp <= 0) continue

    out.push({ store, key, payload, updated_at: Math.min(stamp, now) })
  }

  return out
}

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

interface PulledRow {
  store: string
  item_key: string
  payload: string | null
  updated_at: number
  received_at: number
}

/**
 * What one pull hands over, and where the next one starts.
 *
 * A full page stops before its last `received_at`, because the rows of one push
 * share that value and the cut may have fallen in the middle of them. The next
 * page then starts on the whole group.
 */
export function pullPage(
  rows: PulledRow[],
  now: number
): { rows: PulledRow[]; more: boolean; cursor: number } {
  if (rows.length < MAX_PULL_ROWS) {
    return { rows, more: false, cursor: now - SETTLE_MS }
  }
  const last = rows[rows.length - 1].received_at
  const whole = rows.filter((row) => row.received_at < last)
  // ponytail: a page holding ONE value cannot be cut, so what follows it would
  // be skipped. One push is at most MAX_CHANGES rows, a quarter of a page.
  const page = whole.length > 0 ? whole : rows
  return { rows: page, more: true, cursor: page[page.length - 1].received_at }
}

/** The body, or null if it is over the cap. See hmac-webhook.ts for the shape. */
async function readJsonBounded(request: Request): Promise<unknown> {
  if (Number(request.headers.get('Content-Length')) > MAX_SYNC_BYTES)
    return null
  const text = await request.text()
  if (text.length > MAX_SYNC_BYTES) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store',
    },
  })

/**
 * POST /api/sync — push and pull in one round trip.
 *
 * Request:  { since: <epoch ms>, changes: [{ store, key, payload, updated_at }] }
 * Response: { now, changes: [...] }
 *
 * `now` is what the client stores as its next `since`. It is a cursor over
 * `received_at`, not a clock reading: see `pullPage`.
 */
export async function handleSync(
  request: Request,
  db: D1Database
): Promise<Response> {
  const now = Date.now()
  const user = await loadSession(db, sessionCookieOf(request), now)
  if (!user) return json({ success: false, error: 'Not signed in' }, 401)

  // Sync is what support buys. 402 rather than 403 so the client can tell
  // "you need to support this" apart from "you are not allowed", and show the
  // right card instead of an error.
  if (!isEntitled(user, now)) {
    return json(
      { success: false, error: 'Library sync is a supporter feature.' },
      402
    )
  }

  const body = await readJsonBounded(request)
  if (body === null) return json({ success: false, error: 'Bad request' }, 400)

  const input = body as { since?: unknown; changes?: unknown }
  const since = Number(input.since)
  // From the start means every row, including one written before `received_at`
  // existed, which holds 0.
  const cursor = Number.isFinite(since) && since > 0 ? since : -1
  const changes = normaliseChanges(input.changes, now)

  if (changes.length > 0) {
    // One round trip regardless of how many items moved. The WHERE on the
    // conflict clause is the merge rule itself: an older write loses, so a
    // delayed request from a device that has been offline cannot undo newer
    // edits made since. A row sent again unchanged is not a write either: it
    // would move `received_at` and send the row back out to every device.
    const statement = db.prepare(
      `INSERT INTO sync_items
         (user_id, store, item_key, payload, updated_at, received_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, store, item_key) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at,
         received_at = excluded.received_at
       WHERE excluded.updated_at > sync_items.updated_at
          OR (excluded.updated_at = sync_items.updated_at
              AND excluded.payload IS NOT sync_items.payload)`
    )
    await db.batch(
      changes.map((change) =>
        statement.bind(
          user.id,
          change.store,
          change.key,
          change.payload,
          change.updated_at,
          now
        )
      )
    )

    // A real title written to the synced library is this account doing
    // something. The session row already carries the referral columns, so the
    // common case (not referred, or already counted) costs nothing extra.
    if (
      user.referred_by !== null &&
      user.referral_activated_at === null &&
      changes.some((change) => change.payload !== null)
    ) {
      try {
        await activateReferral(db, user.id, now)
      } catch (error) {
        // A referral is a bonus, never a reason a sync fails.
        console.error('sync: could not activate referral', String(error))
      }
    }
  }

  // Everything that ARRIVED after the client's cursor, including tombstones — a
  // delete that only exists as an absent row would be resurrected by the next
  // device that still holds the item.
  const pulled = await db
    .prepare(
      `SELECT store, item_key, payload, updated_at, received_at
       FROM sync_items
       WHERE user_id = ? AND received_at > ?
       ORDER BY received_at ASC
       LIMIT ${MAX_PULL_ROWS}`
    )
    .bind(user.id, cursor)
    .all<PulledRow>()

  const page = pullPage(pulled.results ?? [], now)

  return json({
    success: true,
    now: page.cursor,
    // Truncated pulls are honest about it: the client immediately syncs again
    // from where this page stopped rather than believing it is up to date.
    more: page.more,
    changes: page.rows.map((row) => ({
      store: row.store,
      key: row.item_key,
      payload: row.payload,
      updated_at: row.updated_at,
    })),
  })
}
