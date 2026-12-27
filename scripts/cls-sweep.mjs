// Layout shift across real pages and real desktop sizes: load, scroll to the
// bottom, open a title, go Back. Prints every shift with the elements that moved.
//
//   pnpm cls:sweep [origin] [only]     default origin https://www.reely.space
//
// Why it exists: field CLS (PostHog $web_vitals) says THAT a page moved, never
// what moved, and Lighthouse loads one size and never scrolls or goes Back.
// `cls:probe` covers the phone search palette; this covers whole pages.
//
// The CI pass (scripts/lib/site-headers.mjs) goes only on requests to `origin`,
// never to another host. Analytics is blocked: a probe is not a visitor.
// Fails when one step on one page shifts more than 0.1, Google's "good" line.
// Limit: a fast line and a fast CPU. A shift that needs a slow network to show
// can still be missed, so CPU is slowed 4x and each API answer is held 700ms.

import { availableParallelism } from 'node:os'

import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'
import { worstWindow } from './lib/layout-shift.mjs'
import { siteHeaders } from './lib/site-headers.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const LIVE = 'https://www.reely.space'
const origin = process.argv[2] ?? LIVE
// `pnpm dev` has no Worker, so /api/* is answered by the live one. Without it
// every list stops at an error and the sweep measures a page nobody gets.
const API_ORIGIN = new URL(origin).hostname === 'localhost' ? LIVE : origin
const only = process.argv[3] ?? ''
const LIMIT = 0.1
const PORT = Number(process.env.CLS_SWEEP_PORT) || 9340
const API_DELAY_MS = 700
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36'

// Sizes and pages from the field report of 2026-12-22, one per pattern.
const CASES = [
  { name: 'tv, wide', path: '/tv-shows/1399', w: 1874, h: 956 },
  { name: 'tv tail, wide', path: '/tv-shows/284838', w: 1874, h: 956 },
  { name: 'movie tail, square', path: '/movies/473415', w: 958, h: 944 },
  { name: 'movie tail, short', path: '/movies/282555', w: 1280, h: 551 },
  { name: 'home', path: '/', w: 1512, h: 800 },
  { name: 'movies', path: '/movies', w: 1512, h: 800 },
  { name: 'genre', path: '/movies/genre/romance', w: 1536, h: 730 },
  { name: 'mood', path: '/mood?mood=cozy', w: 1280, h: 700 },
  { name: 'home, phone', path: '/', w: 390, h: 760, mobile: true },
  { name: 'tv, phone', path: '/tv-shows/1399', w: 390, h: 760, mobile: true },
  // 2026-12-27: the copy over the artwork jumped on small phones, for people
  // who had watched part of the series. A first visit never shows it.
  {
    name: 'returning viewer',
    path: '/tv-shows/261305',
    w: 360,
    h: 640,
    mobile: true,
    watched: { id: 261305, season: 1, episode: 2 },
  },
  { name: 'home, android', path: '/', w: 412, h: 780, mobile: true },
].filter((c) => c.name.includes(only) || c.path === only)
if (CASES.length === 0) {
  console.error(`No page matches "${only}", so nothing was measured.`)
  process.exit(1)
}

const OBSERVER = `window.__shifts = []
const label = (n) => {
  if (!n) return '(gone)'
  const el = n.nodeType === 1 ? n : n.parentElement
  return el ? el.nodeName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.getAttribute('class') ?? '').slice(0, 60) : n.nodeName
}
new PerformanceObserver((l) => {
  for (const e of l.getEntries()) if (!e.hadRecentInput)
    window.__shifts.push({ value: e.value, at: Math.round(e.startTime), nodes: (e.sources || []).map((s) => label(s.node) + ' y' + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y) + ' h' + Math.round(s.previousRect.height) + '>' + Math.round(s.currentRect.height) + ' x' + Math.round(s.previousRect.x) + '>' + Math.round(s.currentRect.x)) })
}).observe({ type: 'layout-shift', buffered: true })`

/** The two stores a watched episode lands in (hooks/use-series-progress.ts). */
const watchedScript = ({ id, season, episode }) => {
  const at = '2026-12-20T20:00:00.000Z'
  const entry = { id, type: 'series', season, episode, name: 'A series' }
  const stores = {
    watchedItems: [{ ...entry, modified_at: at, added_at: at }],
    completedItems: [{ ...entry, episode: episode - 1, completed_at: at }],
  }
  return Object.entries(stores)
    .map(
      ([k, v]) =>
        `localStorage.setItem('${k}', ${JSON.stringify(JSON.stringify(v))})`
    )
    .join(';')
}

async function run({ name, path, w, h, mobile = false, watched }, port) {
  const lines = []
  // The field's worst Backs are document loads, which bfcache would hide.
  const browser = await openHeadlessChrome({
    port,
    label: 'cls-sweep',
    args: ['--disable-back-forward-cache'],
  })
  const { send, evaluate } = browser
  let failed = false
  const step = async (label) => {
    const shifts = await evaluate(
      `(() => { const s = window.__shifts ?? []; window.__shifts = []; return s })()`
    )
    const cls = worstWindow(shifts)
    if (cls > LIMIT) failed = true
    lines.push(
      `${cls > LIMIT ? 'FAIL' : 'ok  '} ${name.padEnd(20)} ${label.padEnd(12)} ${cls.toFixed(3)}`
    )
    for (const s of shifts.filter((x) => x.value > 0.01).slice(0, 6))
      lines.push(
        `        ${s.value.toFixed(3)} at ${s.at}ms\n${s.nodes.map((n) => `           ${n}`).join('\n')}`
      )
  }
  browser.onEvent((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    const headers = { ...request.headers, ...siteHeaders(), 'User-Agent': UA }
    const { pathname, search } = new URL(request.url)
    const isApi = pathname.startsWith('/api/')
    const go = () =>
      void send('Fetch.continueRequest', {
        requestId,
        ...(isApi && { url: API_ORIGIN + pathname + search }),
        headers: Object.entries(headers).map(([k, v]) => ({
          name: k,
          value: String(v),
        })),
      })
    if (isApi) setTimeout(go, API_DELAY_MS)
    else go()
  })
  const settle = async (ms) => {
    for (let i = 0; i < 40; i++) {
      await sleep(250)
      if ((await evaluate('document.readyState')) === 'complete') break
    }
    await sleep(ms)
  }
  const scrollDown = async () => {
    for (let i = 0; i < 14; i++) {
      await send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: w / 2,
        y: h / 2,
        deltaX: 0,
        deltaY: 400,
      })
      await sleep(220)
    }
    await sleep(700)
  }
  try {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: 1,
      mobile,
    })
    await send('Network.enable')
    await send('Network.setBypassServiceWorker', { bypass: true })
    await send('Network.setUserAgentOverride', { userAgent: UA })
    await send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await send('Fetch.enable', { patterns: [{ urlPattern: `${origin}/*` }] })
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVER })
    if (watched)
      await send('Page.addScriptToEvaluateOnNewDocument', {
        source: `try{${watchedScript(watched)}}catch{}`,
      })
    await send('Page.navigate', { url: origin + path })
    await settle(4000)
    const title = await evaluate('document.title')
    if (/Just a moment|Attention Required/.test(title))
      throw new Error(
        `the firewall answered (${title}): CI_WAF_BYPASS missing?`
      )
    await step('load')
    await scrollDown()
    await step('scroll')
    // The card nearest the middle of the screen, the way a visitor opens one.
    const card = await evaluate(`(() => {
      const mid = innerHeight / 2
      const a = [...document.querySelectorAll('a[href]')].filter((a) => /^\\/(movies|tv-shows)\\/\\d+$/.test(new URL(a.href).pathname) && new URL(a.href).pathname !== location.pathname)
        .map((a) => ({ a, r: a.getBoundingClientRect() })).filter(({ r }) => r.width > 40 && r.height > 40)
        .sort((p, q) => Math.abs(p.r.y + p.r.height / 2 - mid) - Math.abs(q.r.y + q.r.height / 2 - mid))[0]
      if (!a) return null
      a.a.scrollIntoView({ block: 'center' })
      a.a.click()
      return new URL(a.a.href).pathname
    })()`)
    if (card) {
      await sleep(4500)
      await step('open title')
      await evaluate('history.back()')
      await sleep(4500)
      await step('back')
      // A refresh, then a Back that loads the document again: both rebuild the
      // page under a scroll position it may not be tall enough for yet.
      await send('Page.reload')
      await settle(3500)
      await step('reload')
      await send('Page.navigate', { url: origin + '/robots.txt' })
      await settle(500)
      await evaluate('history.back()')
      await sleep(1000)
      await settle(3500)
      await step('full back')
    } else lines.push(`     ${name}: no title link found after scrolling`)
  } catch (error) {
    failed = true
    lines.push(`FAIL ${name}: ${error.message}`)
  } finally {
    await browser.close()
  }
  return { lines, failed }
}

await requireServer(origin, 'start the server first')
let failures = 0
// Four cores a browser, three to five browsers: more would slow each other and
// invent shifts nobody has.
const AT_ONCE = Math.max(3, Math.min(5, Math.floor(availableParallelism() / 4)))
const queue = CASES.map((c, i) => [c, PORT + i])
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { lines, failed } = await run(...next)
      console.log(lines.join('\n'))
      if (failed) failures++
    }
  })
)
console.log(
  `\n${CASES.length - failures} of ${CASES.length} cases stay under ${LIMIT} on ${origin}`
)
process.exitCode = failures ? 1 : 0
