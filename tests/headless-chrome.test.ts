import { expect, it } from 'vitest'

import { chromeArgs } from '../scripts/lib/headless-chrome.mjs'

it('never lets a probe report to PostHog, whatever flags it adds', () => {
  const args = chromeArgs({ port: 1, profile: 'p', args: ['--lang=ar'] })
  expect(args).toContain('--host-resolver-rules=MAP *.posthog.com ~NOTFOUND')
  expect(args).toContain('--lang=ar')
  // Chrome keeps only the last of a repeated flag.
  expect(
    args.filter((a) => a.startsWith('--host-resolver-rules'))
  ).toHaveLength(1)
})
