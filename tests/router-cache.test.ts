import { describe, expect, it } from 'vitest'

// Imported here, not inside the test: loading Next takes 10 s on a busy machine,
// and only the test body has a 5 s limit.
import config from '../next.config.mjs'

// Every page is a static asset that only changes on deploy (~6h cadence), so the
// client router should keep what it has fetched. Next's defaults are 5 min for
// prefetched pages and 0 for a page reached without a prefetch, which is every
// card link here (they warm on intent, see hooks/use-prefetch-intent.ts): going
// back to a title you just left re-fetched its payload.
describe('client router cache', () => {
  it('keeps pages 5 h, under the 6 h rebuild cadence', () => {
    // An object here: the PostHog wrapper only applies in CI with its key.
    const plain = typeof config === 'function' ? undefined : config
    const stale = plain?.experimental?.staleTimes
    expect(stale?.static).toBe(18000) // 5 h; the deploy cron fires every 6 h
    expect(stale?.dynamic).toBe(18000)
  })
})
