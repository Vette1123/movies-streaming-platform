import { describe, expect, it } from 'vitest'

import {
  PER_PROCESS_CAP,
  tmdbConcurrency,
  TMDB_BUILD_BUDGET,
} from '@/lib/build-concurrency'

// The regression: a flat per-process cap of 6 is 6 x workers in flight, and the
// build died on TMDB 429 as soon as workers > 3.
describe('tmdbConcurrency', () => {
  it('leaves CI, on three workers, exactly as it was', () => {
    expect(tmdbConcurrency(3)).toBe(6)
    expect(3 * tmdbConcurrency(3)).toBe(18)
  })

  it('gives a 12-core box one request per process instead of 66 in flight', () => {
    expect(tmdbConcurrency(11)).toBe(1)
    expect(11 * tmdbConcurrency(11)).toBeLessThanOrEqual(TMDB_BUILD_BUDGET)
  })

  it('keeps the pool inside the budget for every worker count it can see', () => {
    // The export caps the pool at 6 (next.config.mjs); a plain `next build`
    // publishes Next's own count, which is why the loop runs to the budget
    // itself: one process in flight is the floor, so past 18 workers nothing
    // per-process can help.
    for (let workers = 1; workers <= TMDB_BUILD_BUDGET; workers++) {
      expect(
        workers * tmdbConcurrency(workers),
        `${workers} workers`
      ).toBeLessThanOrEqual(TMDB_BUILD_BUDGET)
    }
  })

  it('never drops below one in flight, or above the old cap', () => {
    for (const workers of [1, 2, 3, 4, 5, 6, 11, 64]) {
      const perProcess = tmdbConcurrency(workers)
      expect(perProcess).toBeGreaterThanOrEqual(1)
      expect(perProcess).toBeLessThanOrEqual(PER_PROCESS_CAP)
    }
  })

  it('falls back to the old cap when the worker count is unknown', () => {
    for (const value of [undefined, NaN, 0, -4, Infinity]) {
      expect(tmdbConcurrency(value)).toBe(PER_PROCESS_CAP)
    }
  })
})
