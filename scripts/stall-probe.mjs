// pnpm stall:probe: what a viewer gets when the stream servers do not answer.
//
// Drives the real film page and holds the servers' own requests inside the
// browser, so a "dead" server is one that never answers, as a blocked network
// makes it. Four visits side by side:
//
//   1. No account, 390px: servers 1 and 2 are dead, 3 answers. The visit ends
//      on server 3, and the line above the picture explained both moves.
//   2. Every server is dead, 320px, with no account and with a free one. The
//      visit stops after MAX_STALL_HOPS moves, says so, and stays there.
//   3. Every server is dead and a free account picks one from the menu during
//      the first rescue. Their own pick must not be called a rescue.
//
// None of the first three may save a server: a rescue is not a choice.
//
// Limits: Chromium only, and a dead server is simulated at the network layer.
// Hosts are never printed, only slot numbers. About a minute.
//
// Run: pnpm dev, then pnpm stall:probe [--shots <dir>] [app-url]

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  MAX_STALL_HOPS,
  rescueNoticeText,
  stallNoticeText,
} from '../lib/player-hop.ts'
import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'
import { configuredSlots, rescueSlotsAfter } from './lib/stream-chain.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const args = process.argv.slice(2)
const shotsAt = args.indexOf('--shots')
const SHOTS = shotsAt < 0 ? null : args.splice(shotsAt, 2)[1]
const APP = args[0] ?? 'http://localhost:3000'
const FILM = '/movies/27205'
const PORT = Number(process.env.STALL_PROBE_PORT) || 9351
const STORES = ['reely_stream_source_by_title_v2', 'reely_stream_source']

const { configured, defaultSlot } = configuredSlots(process.env)
const expectedPath = [
  defaultSlot,
  ...rescueSlotsAfter(
    configured.map((entry) => entry.slot),
    defaultSlot,
    MAX_STALL_HOPS
  ),
]
const hostOf = (slot) =>
  new URL(configured.find((entry) => entry.slot === slot).base).host

const ACCOUNT = {
  success: true,
  token: 'probe',
  expiresAt: Date.now() + 15 * 60_000,
  userId: 'probe',
  pro: false,
  email: 'probe@example.test',
  name: 'Probe',
  prefs: '{}',
}
const PROFILE = {
  email: 'probe@example.test',
  name: 'Probe',
  picture: null,
  pro: false,
  accent: null,
  density: null,
  presets: 0,
}

/** One visit: who they are, which slots answer, and what they saw when. */
async function visit(input) {
  const { name, port, width, signedIn, answers, watchMs, picks } = input
  const { send, evaluate, onEvent, close } = await openHeadlessChrome({
    port,
    label: 'stall-probe',
  })
  const reply = (requestId, body, type, code = 200) =>
    send('Fetch.fulfillRequest', {
      requestId,
      responseCode: code,
      responseHeaders: [{ name: 'content-type', value: type }],
      body: Buffer.from(body).toString('base64'),
    })
  onEvent((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    const url = new URL(request.url)
    const slot = configured.find(
      (entry) => hostOf(entry.slot) === url.host
    )?.slot
    // A dead server: the request is held and never answered.
    if (slot && !answers.includes(slot)) return
    if (slot) {
      // Not at once, or the line about the move has no time to be seen.
      void sleep(1500).then(() =>
        reply(requestId, '<body style="background:#123">', 'text/html')
      )
      return
    }
    const account = signedIn && url.pathname === '/api/auth/refresh'
    void reply(
      requestId,
      JSON.stringify(account ? ACCOUNT : { success: false }),
      'application/json',
      account ? 200 : 404
    )
  })

  try {
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 780,
      deviceScaleFactor: 2,
      mobile: true,
    })
    await send('Fetch.enable', {
      patterns: [
        ...configured.map(({ base }) => ({
          urlPattern: `*://${new URL(base).host}/*`,
        })),
        { urlPattern: `${APP}/api/*` },
      ],
    })
    if (signedIn)
      await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `if (location.origin === ${JSON.stringify(APP)}) {
          localStorage.setItem('reely_profile', ${JSON.stringify(JSON.stringify(PROFILE))})
          document.cookie = 'reely_account=1; path=/'
        }`,
      })
    await send('Page.navigate', { url: `${APP}${FILM}` })

    const play = `[...document.querySelectorAll('button:has(> span.tabular-nums)')].find((b) => Object.keys(b).some((k) => k.startsWith('__react')))`
    const deadline = Date.now() + 30_000
    while (!(await evaluate(`!!${play}`).catch(() => false))) {
      if (Date.now() > deadline) throw new Error(`${name}: no play button`)
      await sleep(250)
    }
    await sleep(1500)
    await evaluate(`${play}.click()`)

    const seen = []
    let picked = false
    const started = Date.now()
    while (Date.now() - started < watchMs) {
      const now = await evaluate(`(() => {
        const frame = [...document.querySelectorAll('iframe[src^="http"]')].find((f) => f.offsetWidth)
        const line = [...document.querySelectorAll('[role="status"]')].find((n) => /server/i.test(n.textContent) && n.offsetWidth)
        const box = line?.getBoundingClientRect()
        return {
          host: frame ? new URL(frame.src).host : null,
          line: line?.textContent.trim() ?? null,
          cut: !!box && (box.left < 0 || box.right > innerWidth),
          wide: document.documentElement.scrollWidth > innerWidth,
        }
      })()`)
      const slot = configured.find(
        ({ slot }) => hostOf(slot) === now.host
      )?.slot
      const last = seen.at(-1)
      if (!last || last.slot !== slot || last.line !== now.line) {
        seen.push({ ...now, slot, at: Date.now() - started })
        if (SHOTS) {
          const shot = await send('Page.captureScreenshot', { format: 'png' })
          writeFileSync(
            join(SHOTS, `stall-${name}-${seen.length}.png`),
            Buffer.from(shot.result.data, 'base64')
          )
        }
      }
      if (picks && !picked && now.line) {
        picked = true
        await evaluate(
          `document.querySelector('button[aria-label^="Streaming server"]').click()`
        )
        await sleep(400)
        await evaluate(
          `[...document.querySelectorAll('[role="dialog"] button[aria-pressed="false"]')].at(-1).click()`
        )
      }
      await sleep(250)
    }
    const saved = await evaluate(
      `${JSON.stringify(STORES)}.map((key) => localStorage.getItem(key)).filter(Boolean)`
    )
    return { name, seen, saved }
  } finally {
    await close()
  }
}

let failures = 0
const check = (ok, message, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? '✓' : '✗'} ${message}${ok ? '' : ` ${detail}`}`)
}

const report = ({ name, seen }) => {
  for (const { at, slot, line } of seen)
    console.log(
      `  ${name} ${(at / 1000).toFixed(1)}s  server ${slot ?? '-'}  ${line ?? ''}`
    )
}

function gradePick(result) {
  report(result)
  const own = result.seen.filter(
    ({ slot }) => slot && !expectedPath.slice(0, 2).includes(slot)
  )
  check(own.length > 0, `${result.name}: the picked server was loaded`)
  check(
    own.every(({ line }) => line === null),
    `${result.name}: no notice while the viewer's own pick loads`,
    own.map(({ line }) => line).join()
  )
}

function grade(result, { lines, lastLine }) {
  const { name, seen, saved } = result
  report(result)
  const path = seen
    .map((s) => s.slot)
    .filter((s, i, all) => s && s !== all[i - 1])
  check(
    path.join() === expectedPath.join(),
    `${name}: went to servers ${expectedPath.join(', ')} and no further`,
    `went to ${path.join(', ')}`
  )
  for (const [index, line] of lines.entries())
    check(
      seen.some((s) => s.slot === expectedPath[index + 1] && s.line === line),
      `${name}: "${line}" while server ${expectedPath[index + 1]} loads`
    )
  check(
    seen.at(-1).line === lastLine,
    `${name}: ends on ${lastLine ? `"${lastLine}"` : 'no notice'}`,
    `ends on "${seen.at(-1).line}"`
  )
  check(
    !seen.some((s) => s.cut || s.wide),
    `${name}: nothing runs off the side`
  )
  check(saved.length === 0, `${name}: no server was saved`, saved.join())
}

try {
  if (expectedPath.length < MAX_STALL_HOPS + 1)
    throw new Error(`${configured.length} stream slots; need more to hop`)
  await requireServer(`${APP}${FILM}`, 'start `pnpm dev` first')
  const last = expectedPath.at(-1)
  const [picker, rescued, ...stuck] = await Promise.all([
    visit({
      name: 'own-pick',
      port: PORT + 3,
      width: 390,
      signedIn: true,
      answers: [],
      // The first stall at 9 s, the pick, and most of its own 9 s.
      watchMs: 16_000,
      picks: true,
    }),
    visit({
      name: 'no-account',
      port: PORT,
      width: 390,
      signedIn: false,
      answers: [last],
      watchMs: 24_000,
    }),
    visit({
      name: 'no-account-stuck',
      port: PORT + 1,
      width: 320,
      signedIn: false,
      answers: [],
      watchMs: 36_000,
    }),
    visit({
      name: 'free-account-stuck',
      port: PORT + 2,
      width: 320,
      signedIn: true,
      answers: [],
      watchMs: 36_000,
    }),
  ])
  gradePick(picker)
  const lines = [1, 2].map(rescueNoticeText)
  grade(rescued, { lines, lastLine: null })
  for (const seen of stuck)
    grade(seen, { lines, lastLine: stallNoticeText(MAX_STALL_HOPS) })
} catch (error) {
  failures += 1
  console.error(`✗ ${error.message}`)
}
process.exit(failures ? 1 : 0)
