import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 2026-12-03: 118,369 Worker invocations, one Workers Logs event each, and
 * Cloudflare mailed "Observability usage at 90% of the daily limit" (200,000
 * events/day on this account). The free plan caps the Worker at 100,000
 * requests/day, so a sampling rate of 0.5 or less keeps even a capped day
 * under half the logs allowance, whatever a crawler does.
 */
describe('Workers Logs sampling', () => {
  it('logs at most half of the invocations', () => {
    const wrangler = fs.readFileSync(
      path.join(__dirname, '..', 'wrangler.jsonc'),
      'utf8'
    )
    const rate = wrangler.match(/"head_sampling_rate":\s*([\d.]+)/)?.[1]
    expect(rate).toBeDefined()
    expect(Number(rate)).toBeGreaterThan(0)
    expect(Number(rate)).toBeLessThanOrEqual(0.5)
  })
})
