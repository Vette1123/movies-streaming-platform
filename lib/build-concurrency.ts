/**
 * How many TMDB GETs ONE build process may have in flight.
 *
 * TMDB throttles by how many requests are in flight at once, and the semaphore
 * in lib/fetch-client.ts is per PROCESS while `next build` prerenders across a
 * worker pool. The pool size is derived from the core count
 * (`availableParallelism() - 1`), so a fixed per-process cap multiplies: the
 * 12-core machine that produced `pnpm build:cf` failing on TMDB 429 in the
 * middle of /collection ran 11 workers x 6 = 66 in flight against a tolerance
 * of ~18. CI, on 3 workers, sat at exactly 18 and never saw it — the bug only
 * existed on machines bigger than the runner.
 *
 * next.config.mjs caps the export pool at MAX_EXPORT_WORKERS, publishes the
 * count it will use in REELY_BUILD_WORKERS (inherited by every render worker),
 * and this turns it back into one process's share of the single budget that
 * TMDB actually enforces. Anything unrecognised keeps the historical 6, which
 * is what the dev server gets (it has no worker pool, and the governor is off
 * there anyway).
 */
export const TMDB_BUILD_BUDGET = 18

/** The old flat value, and the ceiling: one process never needs more. */
export const PER_PROCESS_CAP = 6

export function tmdbConcurrency(workers?: number): number {
  if (!workers || !Number.isFinite(workers) || workers < 1) {
    return PER_PROCESS_CAP
  }
  return Math.max(
    1,
    Math.min(PER_PROCESS_CAP, Math.floor(TMDB_BUILD_BUDGET / workers))
  )
}
