#!/usr/bin/env node
/**
 * pnpm restyle:sweep [base] [--only /movies,/reels] [--over 40] [--repeat 3] [--desktop]
 *
 * Presses every distinct control on every kind of page and counts how many
 * elements the browser had to restyle in one pass. An interaction that touches
 * a large share of the page is one inherited property or page-wide selector
 * away from a slow tap on a phone (lessons/2026-12-22-the-tap-that-restyled-
 * the-page.md). Prints whatever restyled more than `--over` percent of the page
 * in one pass, or `--repeat` times its elements over many passes (an animation
 * running on the main thread), and any page still restyling every frame while
 * nobody touches it. Exits 1 when anything did.
 *
 * It counts elements, not milliseconds, so pages can run side by side and the
 * dev server is good enough. `pnpm tap:probe` is the one that times a tap.
 *
 * Limits: sign-in, submit, install, share and delete controls are skipped, and
 * so is anything only a signed-in account sees.
 */
import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}
const base = args[0]?.startsWith('http') ? args[0] : 'http://localhost:3000'
const OVER = Number(arg('over', '40'))
const REPEAT = Number(arg('repeat', '3'))
/** Style passes a second at rest: a compositor animation needs close to none. */
const IDLE_PASSES = 60
const DESKTOP = args.includes('--desktop')
const WORKERS = 4
const MAX_CONTROLS = 14
const PAGES = arg('only', '')
  ? arg('only', '').split(',')
  : [
      '/',
      '/movies',
      '/tv-shows',
      '/movies/genre/action',
      '/movies/27205',
      '/tv-shows/1396',
      '/collection/10',
      '/person/287',
      '/people',
      '/reels',
      '/mood',
      '/start',
      '/watchlist',
      '/watch-history',
      '/next-up',
      '/lists',
      '/stats',
      '/match-night',
      '/watch-together',
      '/compare',
      '/support',
      '/account',
    ]

const SKIP =
  /sign ?in|sign ?out|log ?in|google|submit|send|delete|remove|clear|install|share|copy|subscribe|download|erase|import|export/i

// Every visible, distinct control: one of each look per page, so forty poster
// cards count once.
const CONTROLS = `(() => {
  const seen = new Set(), out = []
  for (const el of document.querySelectorAll('button, summary, [role=combobox], [role=tab], [role=switch], input:not([type=hidden])')) {
    if (el.disabled || el.type === 'submit' || el.closest('nextjs-portal')) continue
    const r = el.getBoundingClientRect()
    if (r.width < 8 || r.height < 8 || getComputedStyle(el).visibility === 'hidden') continue
    const label = (el.getAttribute('aria-label') || el.textContent || el.placeholder || '').trim().replace(/\\s+/g, ' ').slice(0, 40)
    if (${SKIP}.test(label)) continue
    const key = el.tagName + el.className
    if (seen.has(key)) continue
    seen.add(key)
    el.setAttribute('data-sweep', out.length)
    out.push(label || el.tagName)
  }
  return out
})()`

const queue = [...PAGES]
const rows = []
const problems = []

async function worker(index) {
  const chrome = await openHeadlessChrome({
    port: 9360 + index,
    label: `sweep-${index}`,
  })
  const { send, evaluate, onEvent } = chrome
  let events = []
  let finished = () => {}
  onEvent((msg) => {
    if (msg.method === 'Tracing.dataCollected') events.push(...msg.params.value)
    if (msg.method === 'Tracing.tracingComplete') finished()
  })

  /** Restyled elements in the largest single pass while `act` runs. */
  const measure = async (act, settle = 700) => {
    events = []
    await send('Tracing.start', {
      categories: 'devtools.timeline',
      transferMode: 'ReportEvents',
    })
    await act()
    await sleep(settle)
    const done = new Promise((resolve) => (finished = resolve))
    await send('Tracing.end')
    await done
    const styles = events.filter((e) => e.name === 'UpdateLayoutTree')
    const counts = styles.map((e) => e.args?.elementCount ?? 0)
    return {
      max: Math.max(0, ...counts),
      sum: counts.reduce((a, b) => a + b, 0),
      passes: counts.length,
    }
  }
  const touch = async (type, x, y) =>
    send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    })
  const press = async (x, y) => {
    if (DESKTOP) {
      const at = { x, y, button: 'left', clickCount: 1 }
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at })
      return
    }
    await touch('touchStart', x, y)
    await sleep(40)
    await touch('touchEnd')
  }
  const key = async (name, code) => {
    const p = { key: name, code: name, windowsVirtualKeyCode: code }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p })
  }
  const open = async (path) => {
    await send('Page.navigate', { url: base + path })
    for (let i = 0; i < 120; i++) {
      await sleep(250)
      const ready = await evaluate(
        `document.readyState === 'complete' && [...document.querySelectorAll('button')].some((b) => Object.keys(b).some((k) => k.startsWith('__reactProps')))`
      ).catch(() => false)
      if (ready) break
    }
    await sleep(1800)
  }

  try {
    await send('Emulation.setDeviceMetricsOverride', {
      width: DESKTOP ? 1440 : 390,
      height: DESKTOP ? 900 : 844,
      deviceScaleFactor: 1,
      mobile: !DESKTOP,
    })
    await send('Emulation.setTouchEmulationEnabled', {
      enabled: !DESKTOP,
      maxTouchPoints: 5,
    })
    await send('Page.enable')
    await send('Network.enable')
    // The probe is not a visitor.
    await send('Network.setBlockedURLs', { urls: ['*posthog*', '*/ingest/*'] })

    for (let path = queue.shift(); path; path = queue.shift()) {
      const record = async (name, act, settle) => {
        const total = await evaluate(`(() => {
          window.__added = 0
          window.__watch ??= new MutationObserver((list) => {
            for (const m of list) for (const n of m.addedNodes)
              if (n.nodeType === 1) window.__added += 1 + n.querySelectorAll('*').length
          })
          window.__watch.observe(document, { childList: true, subtree: true })
          return document.querySelectorAll('*').length
        })()`)
        const m = await measure(act, settle)
        // New elements have to be styled once; only the rest is waste. Counting
        // insertions, not growth: a grid swapped for another grows by nothing.
        const { added, loading } = await evaluate(
          `({ added: window.__added ?? 0, loading: Boolean(document.querySelector('.animate-pulse')) })`
        )
        const waste = Math.max(0, m.max - added)
        rows.push({
          path,
          name,
          total,
          waste,
          loading,
          ...m,
          pct: (waste / total) * 100,
        })
      }
      try {
        await open(path)
        const controls = await evaluate(CONTROLS)
        await record('(idle)', async () => {}, 1000)
        await record('(scroll)', async () => {
          for (let i = 0; i < 6; i++) {
            await evaluate(`window.scrollBy(0, 220)`)
            await sleep(80)
          }
        })
        const here = await evaluate('location.pathname')
        for (let i = 0; i < Math.min(controls.length, MAX_CONTROLS); i++) {
          const at = await evaluate(`(() => {
            const el = document.querySelector('[data-sweep="${i}"]')
            if (!el) return null
            el.scrollIntoView({ block: 'center', behavior: 'instant' })
            const r = el.getBoundingClientRect()
            const x = r.x + r.width / 2, y = r.y + r.height / 2
            return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null
          })()`)
          if (!at) continue
          await sleep(250)
          await record(controls[i], () => press(at.x, at.y))
          if (
            await evaluate(
              `document.activeElement?.matches('input[type=text], input[type=search], input:not([type]), [cmdk-input]')`
            )
          )
            await record(
              `${controls[i]} > type`,
              async () => {
                await send('Input.insertText', { text: 'd' })
                await sleep(120)
                await send('Input.insertText', { text: 'u' })
              },
              1200
            )
          if (
            await evaluate(
              `Boolean(document.querySelector('[role=dialog], [role=listbox], [role=menu]'))`
            )
          )
            await record(`${controls[i]} > close`, () => key('Escape', 27), 500)
          if ((await evaluate('location.pathname')) !== here) {
            await open(path)
            await evaluate(CONTROLS)
          }
        }
      } catch (error) {
        problems.push(`${path}: ${error.message.slice(0, 160)}`)
      }
    }
  } finally {
    await chrome.close()
  }
}

await requireServer(base, 'start it with pnpm dev')
await Promise.all(Array.from({ length: WORKERS }, (_, i) => worker(i)))

const heavy = (r) =>
  r.pct > OVER ||
  r.sum > r.total * REPEAT ||
  // One pulsing placeholder is a page still loading, not a page at rest.
  (r.name === '(idle)' &&
    r.passes > IDLE_PASSES &&
    !(r.loading && r.sum <= r.passes * 3))
const bad = rows.filter(heavy).sort((a, b) => b.sum - a.sum)
console.log(
  `${rows.length} interactions on ${PAGES.length - problems.length} pages (${DESKTOP ? 'desktop' : 'phone'}); ${bad.length} too heavy (over ${OVER}% in one pass, ${REPEAT}x the page in many, or ${IDLE_PASSES} passes a second at rest)`
)
for (const r of args.includes('--all')
  ? rows.sort((a, b) => b.pct - a.pct)
  : bad)
  console.log(
    `${String(r.waste).padStart(6)} of ${String(r.total).padStart(5)}  ${String(Math.round(r.pct)).padStart(4)}%  passes ${r.passes}  sum ${r.sum}  ${r.path}  ${r.name}`
  )
for (const p of problems) console.error(`NOT CHECKED ${p}`)
if (bad.length || problems.length) process.exitCode = 1
