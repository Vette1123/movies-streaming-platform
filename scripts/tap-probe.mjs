#!/usr/bin/env node
/**
 * pnpm tap:probe [base] [--runs 3] [--cpu 6] [--only menu,season] [--css "<rules>"] [--trace]
 *
 * What the taps real phones report as slow cost the main thread: search, the
 * menu, Watch Now, the server switcher, a season, a mood and a poster, on a
 * phone viewport with the CPU throttled. The "long list" taps first scroll a
 * genre page until it holds LONG_LIST cards, as a browsing visitor does: a tap
 * there is priced by every card already loaded. `--css`
 * injects rules, so a suspected cost can be switched off and compared;
 * `--trace` prints the top self-time functions of the first run of each tap.
 *
 * The server switcher needs an account, so that one tap runs with the sign-in
 * answered here and the provider frame replaced by an empty page.
 *
 * Limits: this machine rasterises without the phone's GPU, so trust `script`,
 * `style` and `layout` (milliseconds of main thread) and read `total` only
 * against another run of this same probe.
 */
import { openHeadlessChrome, sleep } from './lib/headless-chrome.mjs'
import { siteHeaders } from './lib/site-headers.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}
const base = args[0]?.startsWith('http') ? args[0] : 'http://localhost:3000'
const RUNS = Number(arg('runs', '3'))
const CPU = Number(arg('cpu', '6'))
const CSS = arg('css', '')
const TRACE = args.includes('--trace')
const ONLY = arg('only', '')

// Ten pages of a genre: where the slowest real taps came from.
const LONG_LIST = 200
const MENU = `[...document.querySelectorAll('header button')].find((b) => /Toggle Menu/.test(b.textContent))`
const SEARCH = `[...document.querySelectorAll('header button')].find((b) => /Search\\.\\.\\./.test(b.textContent))`

const TAPS = [
  {
    name: 'menu, long list',
    path: '/movies/genre/action',
    cards: LONG_LIST,
    find: MENU,
  },
  {
    name: 'search, long list',
    path: '/movies/genre/action',
    cards: LONG_LIST,
    find: SEARCH,
  },
  {
    name: 'search on /',
    path: '/',
    find: `[...document.querySelectorAll('header button')].find((b) => /Search\\.\\.\\./.test(b.textContent))`,
  },
  {
    name: 'menu on /',
    path: '/',
    find: `[...document.querySelectorAll('header button')].find((b) => /Toggle Menu/.test(b.textContent))`,
  },
  {
    name: 'search on title',
    path: '/movies/27205',
    find: `[...document.querySelectorAll('header button')].find((b) => /Search\\.\\.\\./.test(b.textContent))`,
  },
  {
    name: 'menu on title',
    path: '/movies/27205',
    find: `[...document.querySelectorAll('header button')].find((b) => /Toggle Menu/.test(b.textContent))`,
  },
  {
    name: 'Watch Now',
    path: '/movies/27205',
    find: `document.querySelector('button:has(> span.tabular-nums)')`,
  },
  {
    name: 'season',
    path: '/tv-shows/1396',
    find: `[...document.querySelectorAll('button')].find((b) => /Season 2/.test(b.textContent))`,
  },
  {
    name: 'episode',
    path: '/tv-shows/1396',
    find: `document.querySelector('button[aria-label^="Play episode"]')`,
  },
  {
    name: 'server switcher',
    path: '/movies/27205',
    signedIn: true,
    before: `document.querySelector('button:has(> span.tabular-nums)')`,
    find: `document.querySelector('button[aria-label^="Streaming server"]')`,
  },
  {
    name: 'mood',
    path: '/mood',
    find: `[...document.querySelectorAll('main button')].filter((b) => b.offsetWidth)[1]`,
  },
  {
    name: 'filters',
    path: '/movies',
    find: `[...document.querySelectorAll('button')].find((b) => b.offsetWidth && /Filter/.test(b.textContent + b.ariaLabel))`,
  },
  {
    name: 'poster on /movies',
    path: '/movies',
    find: `[...document.querySelectorAll('main a[href*="/movies/"]')].find((a) => a.querySelector('img') && a.offsetWidth)`,
  },
].filter(({ name }) => !ONLY || ONLY.split(',').some((o) => name.includes(o)))
const RECORDER = `window.__events = []
new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__events.push({ d: e.duration, delay: e.processingStart - e.startTime, proc: e.processingEnd - e.processingStart }) }).observe({ type: 'event', durationThreshold: 16, buffered: true })`
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]

// A free account: the switcher is the same control for a supporter, with one
// more row.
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

const chrome = await openHeadlessChrome({ port: 9341, label: 'tap-probe' })
const { send, evaluate } = chrome
const metrics = async () =>
  Object.fromEntries(
    (await send('Performance.getMetrics')).result.metrics.map((m) => [
      m.name,
      m.value,
    ])
  )
const touch = (type, x, y) =>
  send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  })

const locate = (find) =>
  evaluate(`(() => {
    const b = ${find}
    if (document.readyState !== 'complete' || !b || !Object.keys(b).some((k) => k.startsWith('__reactProps'))) return null
    b.scrollIntoView({ block: 'center', behavior: 'instant' })
    const r = b.getBoundingClientRect()
    return r.width && r.y > 0 && r.y < innerHeight ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
  })()`)

// The live site answers a title page, a season and the next page of a list with
// the bot check unless the request has the CI pass (without it the season tap
// measured an empty season). Only our own site gets it, never the player or an
// image host.
const OWN_PAGES = [
  { urlPattern: `${base}/*`, resourceType: 'Document' },
  { urlPattern: `${base}/api/*` },
]
const withPass = (headers) =>
  Object.entries({ ...siteHeaders(), ...headers }).map(([name, value]) => ({
    name,
    value: String(value),
  }))

async function signIn(on) {
  const cookie = { name: 'reely_account', url: base }
  if (!on) {
    await send('Fetch.enable', { patterns: OWN_PAGES })
    return send('Network.deleteCookies', cookie)
  }
  await send('Network.setCookie', { ...cookie, value: '1' })
  await send('Fetch.enable', {
    patterns: [
      { urlPattern: `${base}/api/auth/refresh` },
      { urlPattern: '*', resourceType: 'Document' },
    ],
  })
}

const fulfil = (requestId, type, body) =>
  send('Fetch.fulfillRequest', {
    requestId,
    responseCode: 200,
    responseHeaders: [{ name: 'content-type', value: type }],
    body: Buffer.from(body).toString('base64'),
  })

chrome.onEvent(({ method, params }) => {
  if (method !== 'Fetch.requestPaused') return
  const { requestId, request } = params
  if (request.url === `${base}/api/auth/refresh`)
    return fulfil(requestId, 'application/json', JSON.stringify(ACCOUNT))
  if (!request.url.startsWith(base)) return fulfil(requestId, 'text/html', '')
  return send('Fetch.continueRequest', {
    requestId,
    headers: withPass(request.headers),
  })
})

/** The tap that has to happen first, untimed (Watch Now, for the switcher). */
async function clickWhenReady({ name, before }) {
  for (let i = 0; i < 80; i++) {
    await sleep(250)
    if (await locate(before)) return evaluate(`${before}.click()`)
  }
  throw new Error(`${name}: the button before it never hydrated`)
}

/** Scroll until the list holds `cards` posters, the way a visitor gets there. */
async function scrollToCards({ name, cards }) {
  let count = 0
  for (let i = 0; i < 160; i++) {
    count = await evaluate(`(() => {
      scrollTo({ top: document.body.scrollHeight - innerHeight - (${i} % 2) * 300, behavior: 'instant' })
      return document.querySelectorAll('main .card-lift').length
    })()`)
    if (count >= cards) return
    await sleep(250)
  }
  throw new Error(`${name}: the list stopped at ${count} of ${cards} cards`)
}

async function tapOnce(tap, traced) {
  await signIn(tap.signedIn === true)
  await send('Page.navigate', { url: base + tap.path })
  if (tap.before) await clickWhenReady(tap)
  let at
  for (let i = 0; i < 80 && !at; i++) {
    await sleep(250)
    at = await locate(tap.find)
  }
  if (!at)
    throw new Error(
      `${tap.name}: no hydrated button (${await evaluate('document.title')})`
    )
  if (tap.cards) await scrollToCards(tap)
  if (CSS)
    await evaluate(
      `document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(CSS)} }))`
    )
  await sleep(4000)
  at = (await locate(tap.find)) ?? at
  await evaluate('window.__events = []')
  await send('Emulation.setCPUThrottlingRate', { rate: CPU })
  await sleep(500)
  if (traced) await send('Profiler.start')
  const before = await metrics()
  await touch('touchStart', at.x, at.y)
  await sleep(60)
  await touch('touchEnd')
  await sleep(2500)
  const after = await metrics()
  if (traced) printProfile((await send('Profiler.stop')).result.profile)
  await send('Emulation.setCPUThrottlingRate', { rate: 1 })
  const events = await evaluate('window.__events')
  const worst = events.sort((a, b) => b.d - a.d)[0] ?? {
    d: 0,
    delay: 0,
    proc: 0,
  }
  const ms = (k) => (after[k] - before[k]) * 1000
  return {
    total: worst.d,
    delay: worst.delay,
    proc: worst.proc,
    script: ms('ScriptDuration'),
    style: ms('RecalcStyleDuration'),
    layout: ms('LayoutDuration'),
    nodes: after.Nodes,
  }
}

function printProfile(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const self = new Map()
  profile.samples.forEach((id, i) => {
    const { functionName, url, lineNumber, columnNumber } =
      byId.get(id).callFrame
    const key = `${functionName || '(anon)'} ${url.split('/').pop()}:${lineNumber}:${columnNumber}`
    self.set(key, (self.get(key) ?? 0) + profile.timeDeltas[i] / 1000)
  })
  for (const [key, ms] of [...self]
    .sort((a, b) => b[1] - a[1])
    .filter(([k]) => !/^\((idle|program)\)/.test(k))
    .slice(0, 12))
    console.log(`     ${ms.toFixed(0)}ms ${key}`)
}

try {
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  })
  await send('Emulation.setTouchEmulationEnabled', {
    enabled: true,
    maxTouchPoints: 5,
  })
  await send('Emulation.setUserAgentOverride', {
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-A736B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  })
  await send('Page.enable')
  await send('Network.enable')
  // The service worker would fetch the pages itself, without the pass.
  await send('Network.setBypassServiceWorker', { bypass: true })
  await send('Performance.enable')
  await send('Profiler.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER })
  console.log(
    `${base}, CPU ${CPU}x slower, median of ${RUNS}${CSS ? ', with injected css' : ''}`
  )
  for (const tap of TAPS) {
    const runs = []
    for (let i = 0; i < RUNS; i++)
      runs.push(await tapOnce(tap, TRACE && i === 0))
    console.log(
      tap.name.padEnd(16),
      Object.keys(runs[0])
        .map((k) => `${k} ${Math.round(median(runs.map((r) => r[k])))}`)
        .join('  ')
    )
  }
} catch (error) {
  console.error(`tap-probe FAILED: ${error.message}`)
  process.exitCode = 1
} finally {
  await chrome.close()
}
