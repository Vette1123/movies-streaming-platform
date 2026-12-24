'use client'

/**
 * The library sync engine: three localStorage stores kept the same on every
 * device an account is signed in on.
 *
 * The app itself is untouched by this. Every hook, card and page still reads and
 * writes localStorage exactly as it did before an account existed, which is what
 * keeps the site fully working for the (large) majority of visitors who never
 * sign in. This module observes those stores, ships what changed, and applies
 * what came back.
 *
 * Deletes are the part that needs care. A store is an array, so a removed item
 * is simply absent — indistinguishable from an item this device has never seen.
 * A MIRROR of the last synced state is therefore kept alongside: what is in the
 * mirror and no longer in the store was deleted here, and becomes a tombstone.
 * Without it, deleting a title on your phone would have it reappear from your
 * laptop forever.
 */
import { trackApiError } from '@/lib/analytics'
import {
  readPositionMap,
  writePositionMap,
  type PlaybackPosition,
} from '@/lib/playback-positions'
import { MAX_CHANGES, MAX_SYNC_BYTES } from '@/lib/sync/limits'
import {
  isStoreSaved,
  readStore,
  subscribeStore,
  titleKey,
  type WatchedItem,
} from '@/hooks/use-local-storage'

/** localStorage key → the server-side store name. */
// `label` lives here rather than next to the panel that prints it: the account
// page counts one tile per synced store, and a store added without a label
// rendered a card with no number and no words in it. One table, so a new store
// cannot be half-added again.
export const SYNCED_STORES = [
  { key: 'watchlist', store: 'watchlist', label: 'Saved titles' },
  { key: 'watchedItems', store: 'history', label: 'Watch history' },
  { key: 'completedItems', store: 'completed', label: 'Episodes ticked off' },
  { key: 'reviews', store: 'reviews', label: 'Ratings and notes' },
  { key: 'hiddenItems', store: 'hidden', label: 'Titles you hid' },
] as const

/**
 * The mirror and the cursor, in ONE key so they are saved together or not at
 * all: a cursor that moved without its mirror skips rows for good.
 */
const STATE_KEY = 'reely_sync_state'
/** Where they lived until 2026-12-24. Read once, by `readState`. */
const OLD_MIRROR_KEY = 'reely_sync_mirror'
const OLD_CURSOR_KEY = 'reely_sync_since'

/**
 * The playback-position store, synced as `resume`.
 *
 * Same mirror/diff/tombstone rules as every array store, but the rows come
 * from a MAP (`reely:playback`) rather than an array of WatchedItem, so it is
 * handled beside them with its own read/apply adapters and never appears in
 * SYNCED_STORES — nothing in the app reads positions through that table.
 */
const RESUME_STORE = 'resume'

/**
 * The identity of one row.
 *
 * A title appears once per store, except in `completedItems`, where one row is
 * one episode. A history row names the episode it is up to, so the same show has
 * a different key on two devices: see `newestPerTitle`. The watchlist's own key
 * is deliberately `series:1399` rather than
 * a bare id, because that is exactly the string the alert sweep matches against
 * (`lib/push/sweep.ts`) — one shape, matched in one place.
 */
export function itemKey(item: WatchedItem): string {
  const base = `${item.type}:${item.id}`
  if (item.season === undefined || item.episode === undefined) return base
  return `${base}:${item.season}:${item.episode}`
}

/**
 * When this row last changed, as epoch millis.
 *
 * A row with no readable date counts as the oldest there is. "Now" made it newer
 * than its own mirror on every single sync, so it was uploaded for ever.
 */
export function itemStamp(item: WatchedItem): number {
  const stamp = Date.parse(item.modified_at || item.added_at || '')
  return Number.isFinite(stamp) ? stamp : 1
}

/** Per store: the stamp of every row the server is known to hold from here. */
type Mirror = Record<string, Record<string, number>>

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

interface SyncState {
  mirror: Mirror
  since: number
}

/**
 * What this device last agreed with the server.
 *
 * The old engine recorded rows it had not delivered (everything past the first
 * 500) and moved its cursor past rows it was never given (anything edited
 * earlier than it arrived). Neither shows from here, so a device coming from it
 * starts over ONCE: every stamp drops to zero, which sends each row again, and
 * the cursor goes back to the start. The keys are kept, because they are what
 * turns a title removed here into a delete instead of a title to pull back.
 */
function readState(): SyncState {
  const state = readJson<SyncState | null>(STATE_KEY, null)
  if (state?.mirror) return state

  const mirror: Mirror = {}
  for (const [store, rows] of Object.entries(
    readJson<Mirror>(OLD_MIRROR_KEY, {})
  )) {
    mirror[store] = Object.fromEntries(Object.keys(rows).map((id) => [id, 0]))
  }
  return { mirror, since: 0 }
}

/** False when storage is full or blocked, and then nothing was recorded. */
function writeState(state: SyncState): boolean {
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state))
    window.localStorage.removeItem(OLD_MIRROR_KEY)
    window.localStorage.removeItem(OLD_CURSOR_KEY)
    return true
  } catch {
    return false
  }
}

export interface OutboundChange {
  store: string
  key: string
  /**
   * The item itself, or null for a tombstone. Array stores send WatchedItem;
   * the position store sends a PlaybackPosition. The server serialises either.
   */
  payload: WatchedItem | PlaybackPosition | null
  updated_at: number
}

/**
 * What changed here since the last sync.
 *
 * Only a row in the mirror can become a delete, and that is the rule that makes
 * signing in on a second device safe: this device has never uploaded anything,
 * so everything the SERVER holds is missing from its store — and treating
 * "missing locally" as "deleted" would wipe the library it just signed in to
 * find.
 */
export function collectChanges(
  stores: { key: string; store: string }[],
  read: (key: string) => WatchedItem[],
  mirror: Mirror,
  now: number
): OutboundChange[] {
  const changes: OutboundChange[] = []

  for (const { key, store } of stores) {
    const previous = mirror[store] ?? {}
    const held = new Set<string>()

    for (const item of read(key)) {
      const id = itemKey(item)
      const stamp = itemStamp(item)
      held.add(id)
      if (previous[id] === undefined || previous[id] < stamp) {
        changes.push({ store, key: id, payload: item, updated_at: stamp })
      }
    }

    for (const id of Object.keys(previous)) {
      if (held.has(id)) continue
      changes.push({ store, key: id, payload: null, updated_at: now })
    }
  }

  return changes
}

const encoder = new TextEncoder()

/** Room for `{"since":…,"changes":[…]}` around the rows. */
const ENVELOPE_BYTES = 1024

/**
 * As many changes as one request may carry, from the front.
 *
 * Measured in bytes and not characters: the server's cap is on the body, and an
 * Arabic overview is two bytes a letter. Always at least one, so a row that is
 * too big on its own is the server's to refuse and cannot stall the rest.
 */
export function takeBatch(changes: OutboundChange[]): OutboundChange[] {
  let bytes = ENVELOPE_BYTES
  let count = 0
  for (const change of changes) {
    bytes += encoder.encode(JSON.stringify(change)).length + 1
    if (count > 0 && (count === MAX_CHANGES || bytes > MAX_SYNC_BYTES)) break
    count++
  }
  return changes.slice(0, count)
}

/**
 * Record in the mirror what the server just took, and nothing else.
 *
 * A delete leaves the mirror. Keeping it there would make the next diff find a
 * row "missing here" again and send the same delete on every sync, each with a
 * newer stamp than whatever another device had put back since.
 */
export function acknowledge(mirror: Mirror, sent: OutboundChange[]): void {
  for (const { store, key, payload, updated_at } of sent) {
    const rows = (mirror[store] ??= {})
    if (payload === null) delete rows[key]
    else rows[key] = updated_at
  }
}

export interface InboundChange {
  store: string
  key: string
  /** JSON, or null for a tombstone. */
  payload: string | null
  updated_at: number
}

/**
 * True when a pulled change would undo something done here that the server has
 * not been told yet: a big push goes out in batches, and people carry on
 * clicking while a request is in the air.
 *
 * `sent` is the stamp in the mirror, `held` the stamp of the row on this device.
 */
function undoesUnsentChange(
  change: InboundChange,
  sent: number | undefined,
  held: number | undefined
): boolean {
  // Removed here, still in the mirror: the delete has not gone out.
  if (change.payload !== null) return held === undefined && sent !== undefined
  // Edited or added here since: a delete that is older than that loses.
  return held !== undefined && held > (sent ?? 0) && held > change.updated_at
}

/**
 * Record in the mirror what was just pulled, so the very next diff does not read
 * a pulled row as a local creation and send it straight back.
 *
 * Only a row that is really here now. A corrupt one was skipped, and a mirror
 * entry with no row behind it is a delete. Never lowered: a device whose clock
 * runs fast gets its own row back with the server's earlier stamp, and would
 * take its copy for a new edit.
 */
function recordPulled(
  rows: Record<string, number>,
  incoming: InboundChange[],
  isHeld: (key: string) => boolean
): void {
  for (const change of incoming) {
    if (change.payload === null) {
      delete rows[change.key]
    } else if (isHeld(change.key)) {
      rows[change.key] = Math.max(rows[change.key] ?? 0, change.updated_at)
    }
  }
}

/**
 * Apply what the server sent to one store's array.
 *
 * Pure, and returns the same reference when nothing changed, so a sync that
 * pulls nothing re-renders nothing.
 */
export function applyChanges(
  items: WatchedItem[],
  incoming: InboundChange[]
): WatchedItem[] {
  if (incoming.length === 0) return items

  const byKey = new Map(items.map((item) => [itemKey(item), item]))
  let dirty = false

  for (const change of incoming) {
    if (change.payload === null) {
      if (byKey.delete(change.key)) dirty = true
      continue
    }
    try {
      const parsed = JSON.parse(change.payload) as WatchedItem
      // A payload whose key disagrees with the row it arrived under would put an
      // item where nothing can find it again. Drop it rather than store it.
      if (itemKey(parsed) !== change.key) continue
      const existing = byKey.get(change.key)
      if (existing && itemStamp(existing) >= change.updated_at) continue
      byKey.set(change.key, parsed)
      dirty = true
    } catch {
      // A corrupt row from an older client. Skipping it is strictly better than
      // failing the whole sync it arrived in.
    }
  }

  if (!dirty) return items
  return [...byKey.values()]
}

const playedLater = (item: WatchedItem, rival: WatchedItem): boolean => {
  const gap = itemStamp(item) - itemStamp(rival)
  return gap === 0 ? itemKey(item) > itemKey(rival) : gap > 0
}

/**
 * Watch history holds one row per title. Two devices part-way through the same
 * show send two, and both used to stay: two cards, and every later play moved
 * only the first. The one played last wins, by key on a tie, so that every
 * device keeps the same one.
 */
export function newestPerTitle(items: WatchedItem[]): WatchedItem[] {
  const newest = new Map<string, WatchedItem>()
  for (const item of items) {
    const rival = newest.get(titleKey(item))
    if (!rival || playedLater(item, rival)) newest.set(titleKey(item), item)
  }
  if (newest.size === items.length) return items
  return items.filter((item) => newest.get(titleKey(item)) === item)
}

const positionStamp = (position: PlaybackPosition | undefined): number =>
  Date.parse(position?.updated_at || '')

/**
 * Diff the local position map against the mirror — same rules as
 * `collectChanges`, map-shaped: a key present locally and newer than the
 * mirror is an upload; present in the mirror only (the player cleared it) is
 * a tombstone; an empty mirror has nothing to turn into one, so signing in on a
 * second device cannot wipe the positions it just pulled.
 *
 * Pure: the caller owns reading and writing the localStorage map.
 */
export function collectResumeChanges(
  positions: Record<string, PlaybackPosition>,
  previous: Record<string, number>,
  now: number
): OutboundChange[] {
  const changes: OutboundChange[] = []

  for (const [key, position] of Object.entries(positions)) {
    const stamp = positionStamp(position)
    // A row we cannot date is not a deleted row: it is left out of the upload,
    // and the check below finds it still here.
    if (!Number.isFinite(stamp)) continue
    if (previous[key] === undefined || previous[key] < stamp) {
      changes.push({
        store: RESUME_STORE,
        key,
        // The object itself, like every array store sends — the server
        // serialises outbound payloads in one place.
        payload: position,
        updated_at: stamp,
      })
    }
  }

  for (const key of Object.keys(previous)) {
    if (key in positions) continue
    changes.push({ store: RESUME_STORE, key, payload: null, updated_at: now })
  }

  return changes
}

/**
 * Apply pulled position rows to one map. Last write wins per key, by the
 * row's own stamp; a tombstone removes the entry so "watched to the end" on
 * one device clears it everywhere. Returns the same reference when nothing
 * changed, like `applyChanges`.
 */
export function applyResumeRows(
  map: Record<string, PlaybackPosition>,
  incoming: InboundChange[]
): Record<string, PlaybackPosition> {
  let dirty = false

  for (const change of incoming) {
    if (change.payload === null) {
      if (change.key in map) {
        delete map[change.key]
        dirty = true
      }
      continue
    }
    try {
      const parsed = JSON.parse(change.payload) as PlaybackPosition
      const stamp = Date.parse(parsed.updated_at || '')
      if (
        !Number.isFinite(stamp) ||
        typeof parsed.position_seconds !== 'number'
      ) {
        continue
      }
      const existing = map[change.key]
      if (
        existing &&
        Date.parse(existing.updated_at || '') >= change.updated_at
      ) {
        continue
      }
      map[change.key] = parsed
      dirty = true
    } catch {
      // A corrupt row from an older client. Skipping it beats failing the sync.
    }
  }

  return dirty ? map : { ...map }
}

/**
 * `full` is the browser refusing to save: what was pulled is on screen and gone
 * on the next load, so it is not a sync that worked.
 */
export type SyncStatus = 'idle' | 'syncing' | 'error' | 'full'

interface SyncResult {
  ok: boolean
  /** True when either side still has rows this round trip could not carry. */
  more: boolean
  /** True when this browser has no room to keep what it was given. */
  full?: boolean
}

/**
 * One round trip: push everything that changed here, apply everything that
 * changed elsewhere.
 *
 * Exported so the account page can offer a "sync now" that is the same code path
 * as the automatic one, rather than a second implementation that drifts.
 */
export async function syncOnce(
  write: (key: string, items: WatchedItem[]) => void
): Promise<SyncResult> {
  // Module-scoped, not per-caller: the layout drives sync for the whole app, and
  // the account page's "sync now" is a second `useLibrarySync` on the same page.
  // Two overlapping runs would each diff against a mirror the other is about to
  // replace and upload the same rows twice. Joining the run in flight is both
  // correct and one request cheaper.
  if (inFlightSync) return inFlightSync
  inFlightSync = runSync(write)
    .then((result) => {
      notifySyncSettled(result.ok)
      return result
    })
    .finally(() => {
      inFlightSync = null
    })
  return inFlightSync
}

let inFlightSync: Promise<SyncResult> | null = null

/**
 * Fired after every sync attempt settles — success or failure.
 *
 * This is what makes pro data feel live: a surface that reads from the server
 * (the home queue) cannot learn about a change it did not make until the sync
 * that carried it has landed. Anything that needs to re-read after that moment
 * subscribes here rather than guessing at timers.
 */
const settledListeners = new Set<(ok: boolean) => void>()

export function subscribeSyncSettled(
  listener: (ok: boolean) => void
): () => void {
  settledListeners.add(listener)
  return () => {
    settledListeners.delete(listener)
  }
}

function notifySyncSettled(ok: boolean): void {
  // A snapshot: a listener may unsubscribe itself while the Set is being walked.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const listener of [...settledListeners]) {
    try {
      listener(ok)
    } catch {
      // A broken listener must never break the sync it observed.
    }
  }
}

/**
 * Which sync relationship a run belongs to. Signing out, deleting the account or
 * clearing the device ends it, and an answer still in the air belongs to the old
 * one: writing it down would tell the next account that its library is already
 * here.
 */
let relationship = 0

async function runSync(
  write: (key: string, items: WatchedItem[]) => void
): Promise<SyncResult> {
  const now = Date.now()
  const started = relationship
  const { mirror: before, since } = readState()

  const changes = [
    ...collectChanges(
      SYNCED_STORES as unknown as { key: string; store: string }[],
      readStore,
      before,
      now
    ),
    // Positions ride the same round trip on a longer fuse (see
    // use-library-sync's debounce), but they are one diff like everything else.
    ...collectResumeChanges(readPositionMap(), before[RESUME_STORE] ?? {}, now),
  ]
  const sent = takeBatch(changes)

  let response: Response
  try {
    response = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ since, changes: sent }),
    })
  } catch {
    trackApiError({
      source: 'library_sync',
      message: 'network failure',
      expected: true,
    })
    return { ok: false, more: false }
  }

  if (!response.ok) {
    trackApiError({
      source: 'library_sync',
      message: `sync failed: ${response.status}`,
      status: response.status,
    })
    return { ok: false, more: false }
  }

  const data = (await response.json().catch(() => null)) as {
    success?: boolean
    now?: number
    more?: boolean
    changes?: InboundChange[]
  } | null
  if (!data?.success || started !== relationship) {
    return { ok: false, more: false }
  }

  // Read again: another tab may have synced while this one was waiting.
  const { mirror } = readState()
  const saved = structuredClone(mirror)
  acknowledge(mirror, sent)

  const inbound = data.changes ?? []
  let full = false

  for (const { key, store } of SYNCED_STORES) {
    const rows = (mirror[store] ??= {})
    const incoming = inbound.filter((change) => change.store === store)
    if (incoming.length > 0) {
      const items = readStore(key)
      const held = new Map(
        items.map((item) => [itemKey(item), itemStamp(item)])
      )
      const forStore = incoming.filter(
        (change) =>
          !undoesUnsentChange(change, rows[change.key], held.get(change.key))
      )
      const merged = applyChanges(items, forStore)
      const kept = store === 'history' ? newestPerTitle(merged) : merged
      if (kept !== items) write(key, kept)
      // From `merged`: a row dropped for a newer one goes in the mirror, and the
      // next sync deletes it everywhere.
      const nowHeld = new Set(merged.map(itemKey))
      recordPulled(rows, forStore, (id) => nowHeld.has(id))
    }

    // The mirror may only name rows that will still be here after a reload. One
    // that is not is read as deleted, and the delete goes to every device.
    if (!isStoreSaved(key)) {
      mirror[store] = saved[store] ?? {}
      full = true
    }
  }

  // The map store applies beside the array ones: same pull, same mirror fold.
  const forResume = inbound.filter((change) => change.store === RESUME_STORE)
  if (forResume.length > 0) {
    const rows = (mirror[RESUME_STORE] ??= {})
    const positions = readPositionMap()
    const incoming = forResume.filter((change) => {
      const held = positions[change.key]
      return !undoesUnsentChange(
        change,
        rows[change.key],
        held && positionStamp(held)
      )
    })
    const merged = applyResumeRows(positions, incoming)
    if (writePositionMap(merged)) {
      recordPulled(rows, incoming, (id) => id in merged)
    } else {
      mirror[RESUME_STORE] = saved[RESUME_STORE] ?? {}
      full = true
    }
  }

  // A cursor past rows that were not kept would never ask for them again.
  const kept = writeState({ mirror, since: full ? since : (data.now ?? now) })
  if (full || !kept) return { ok: false, more: false, full: true }
  return { ok: true, more: data.more === true || sent.length < changes.length }
}

/** Forget everything about the sync relationship, on sign-out or on delete. */
export function clearSyncState(): void {
  relationship++
  try {
    window.localStorage.removeItem(STATE_KEY)
    window.localStorage.removeItem(OLD_MIRROR_KEY)
    window.localStorage.removeItem(OLD_CURSOR_KEY)
  } catch {
    // Nothing to do: a stale mirror only costs one redundant upload.
  }
}

/** Subscribe to every synced store at once. The listener learns WHICH key moved. */
export function subscribeLibrary(listener: (key: string) => void): () => void {
  const unsubscribes = SYNCED_STORES.map(({ key }) =>
    subscribeStore(key, listener)
  )
  return () => unsubscribes.forEach((off) => off())
}
