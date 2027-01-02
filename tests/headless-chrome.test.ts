import { expect, it } from 'vitest'

import { chromeArgs, navigationError } from '../scripts/lib/headless-chrome.mjs'

it('never lets a probe report to PostHog, whatever flags it adds', () => {
  const args = chromeArgs({ port: 1, profile: 'p', args: ['--lang=ar'] })
  expect(args).toContain('--host-resolver-rules=MAP *.posthog.com ~NOTFOUND')
  expect(args).toContain('--lang=ar')
  // Chrome keeps only the last of a repeated flag.
  expect(
    args.filter((a) => a.startsWith('--host-resolver-rules'))
  ).toHaveLength(1)
})

// 2027-01-02: `pnpm shots --routes collections` (no slash) opened nothing, and
// both blank pages were graded "fits".
it('says why a page did not open', () => {
  const invalid = { error: { message: 'Cannot navigate to invalid URL' } }
  expect(navigationError(invalid)).toBe('Cannot navigate to invalid URL')
  const refused = { result: { errorText: 'net::ERR_CONNECTION_REFUSED' } }
  expect(navigationError(refused)).toBe('net::ERR_CONNECTION_REFUSED')
  expect(navigationError({ result: { frameId: 'A' } })).toBeUndefined()
})
