import { expect, it } from 'vitest'

import { chromeArgs, devtoolsSession } from '../scripts/lib/headless-chrome.mjs'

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
it.each([
  [{ error: { message: 'Cannot navigate to invalid URL' } }, 'invalid URL'],
  [{ result: { errorText: 'net::ERR_CONNECTION_REFUSED' } }, 'REFUSED'],
  [{ result: { frameId: 'A' } }, null],
])('a probe stops when the page does not open: %j', async (answer, reason) => {
  const socket = Object.assign(new EventTarget(), {
    send(text: string) {
      const data = JSON.stringify({ id: JSON.parse(text).id, ...answer })
      socket.dispatchEvent(new MessageEvent('message', { data }))
    },
  })
  const opened = devtoolsSession(socket).send('Page.navigate', { url: '/x' })
  if (reason) await expect(opened).rejects.toThrow(reason)
  else await expect(opened).resolves.toMatchObject(answer)
})
