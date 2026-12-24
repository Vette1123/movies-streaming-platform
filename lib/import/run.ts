import {
  isStoreSaved,
  readStore,
  titleKey,
  writeStore,
  type WatchedItem,
} from '@/hooks/use-local-storage'

import type { ImportRow } from './parse'
import type { ResolvedRow } from './routes'

// Turning the rows of an export into library rows, and an honest count of what
// happened to each one. A lookup that got no answer used to be counted as "could
// not be matched", so a dropped connection told somebody that half their films
// do not exist.

/** Matches lib/import/routes.ts. Kept in step by the two files that own it. */
const BATCH = 20
/** One run. A longer file keeps its remainder in `left` for the next one. */
export const MAX_ROWS = 2000

export type Destination = 'history' | 'watchlist'

export interface ImportTally {
  added: number
  /** In the library before, or twice in the file. */
  already: number
  unmatched: number
  rated: number
  /** Rows whose lookup got no answer. */
  failed: number
  /** Everything still to do: the failed rows, then those past MAX_ROWS. */
  left: ImportRow[]
  /** The browser is out of room, so what was added does not survive a reload. */
  full: boolean
}

/** Matched rows for one batch, or null when the lookup failed. */
export type Resolve = (rows: ImportRow[]) => Promise<ResolvedRow[] | null>

/**
 * A file with ratings is a history; a file without them is a watchlist. That is
 * exactly what the two exports mean, and asking somebody to classify their own
 * file is asking them to do the reading for us.
 */
export const destinationOf = (rows: ImportRow[]): Destination =>
  rows.some((row) => row.rating !== null) ? 'history' : 'watchlist'

/**
 * Build the library row for a resolved title.
 *
 * Deliberately thin: an import knows an id, a name and a poster, and inventing
 * an overview or a backdrop it does not have would put placeholder text in
 * somebody's library. Everything else fills in the first time the title is
 * opened.
 */
function toItem(row: ResolvedRow, rating: number | null): WatchedItem {
  const stamp = new Date().toISOString()
  const item: WatchedItem = {
    id: row.id,
    type: row.type,
    title: row.title,
    overview: '',
    backdrop_path: '',
    poster_path: row.poster_path ?? '',
    added_at: stamp,
    modified_at: stamp,
  }
  if (rating !== null) item.rating = rating
  return item
}

/** Merge in, never overwrite: an existing row is somebody's own, and it wins. */
function mergeInto(key: string, incoming: WatchedItem[]): number {
  const existing = readStore(key)
  const seen = new Set(existing.map(titleKey))
  const added: WatchedItem[] = []
  for (const item of incoming) {
    if (seen.has(titleKey(item))) continue
    seen.add(titleKey(item))
    added.push(item)
  }
  if (added.length > 0) writeStore(key, [...existing, ...added])
  return added.length
}

/** Nothing is written until every batch has been asked about. */
export async function importRows(
  rows: ImportRow[],
  destination: Destination,
  resolve: Resolve,
  onProgress: (done: number, total: number) => void
): Promise<ImportTally> {
  const run = rows.slice(0, MAX_ROWS)
  const items: WatchedItem[] = []
  const failed: ImportRow[] = []
  let unmatched = 0
  onProgress(0, run.length)

  for (let start = 0; start < run.length; start += BATCH) {
    const batch = run.slice(start, start + BATCH)
    const resolved = await resolve(batch)
    if (resolved) {
      for (const row of resolved) {
        const source = batch[row.index]
        if (source) items.push(toItem(row, source.rating))
      }
      unmatched += batch.length - resolved.length
    } else {
      failed.push(...batch)
    }
    onProgress(Math.min(start + BATCH, run.length), run.length)
  }

  const store = destination === 'history' ? 'watchedItems' : 'watchlist'
  const added = mergeInto(store, items)
  // The scores go to the reviews store, which is where a rating lives - see
  // hooks/use-review. Same rows, so an unrated import writes nothing here.
  const rated = mergeInto(
    'reviews',
    items.filter((item) => item.rating !== undefined)
  )

  return {
    added,
    already: items.length - added,
    unmatched,
    rated,
    failed: failed.length,
    left: [...failed, ...rows.slice(MAX_ROWS)],
    full: !isStoreSaved(store) || (rated > 0 && !isStoreSaved('reviews')),
  }
}

/** What the button that carries on will do, which can be two things. */
export const continueLabel = ({
  failed,
  left,
}: Pick<ImportTally, 'failed' | 'left'>): string => {
  if (failed === 0) return 'Import the rest'
  return left.length > failed
    ? 'Try again and import the rest'
    : 'Try those again'
}

/** One file imported in several runs reads as one result. */
export const combineTallies = (
  before: ImportTally,
  next: ImportTally
): ImportTally => ({
  added: before.added + next.added,
  already: before.already + next.already,
  unmatched: before.unmatched + next.unmatched,
  rated: before.rated + next.rated,
  failed: next.failed,
  left: next.left,
  full: next.full,
})
