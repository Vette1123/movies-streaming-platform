// Can the site be driven with a TV remote and nothing else?
//
// The Android TV app (tv/android) is a WebView over ?tv=1, so everything a
// viewer touches is this page: focus, OK, Back, and the hand-over to the
// player. This presses the same keys the remote sends, at TV size, with the
// app's user agent, against the real page AND the real player bundle, and
// calls the two hooks the native side calls (__reelyTvBack, __reelyTvMedia).
//
//   1. Focus starts inside <main>, never on the skip link, and is never lost.
//   2. OK on a hero dot changes the slide and does not move the page.
//   3. OK opens a title; Back returns to the card it was opened from.
//   4. The player takes the remote when it opens: OK and the media keys play,
//      pause and seek. Back reaches the server bar, then closes the player.
//   5. Back on the first page is left to the app, or it could never be closed.
//   6. ?tv=0 turns it all off.
//   7. A link or script that wants a new window opens it in this one.
//   8. Cloudflare's check, when it wants a press: the remote can tick it, Back
//      puts it away, and either way the remote is where it was.
//
// Chrome runs with spatial navigation on, as WebView does on any device with no
// touchscreen: it is what moves the remote inside a page that is not ours.
//
// 960x540 at 2x is what a 1080p Android TV reports (320dpi); TV_PROBE_SIZE=WxH
// tries another. The parts run side by side in a browser each, about a minute;
// `--only browse,gate` runs just those.
//
// Limits: desktop Chromium, not a TV's WebView, and no Android. Account, ticket
// and Cloudflare's check are mocked; the check's page is a cross-origin tick box.
//
// Run: pnpm dev, and `pnpm harness` in ../reely-pro-player, then
//   pnpm tv:probe [origin] [--only browse,player,gate,windows]
// The live site, no servers needed:
//   pnpm tv:probe https://www.reely.space --only browse,gate,windows

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' } },
})
const APP = positionals[0] ?? 'http://localhost:3000'
const [WIDTH, HEIGHT] = (process.env.TV_PROBE_SIZE ?? '960x540')
  .split('x')
  .map(Number)
const PLAYER = process.env.PLAYER_HARNESS ?? 'http://localhost:8790'
const PORT = Number(process.env.TV_PROBE_PORT) || 9341
const SERIES = 1396
const TV_UA =
  'Mozilla/5.0 (Linux; Android 12; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Safari/537.36 ReelyTV/1.0'

const pass = (message) => console.log(`✓ ${message}`)
const check = (ok, message, detail = '') => {
  if (ok) return pass(message)
  console.error(`✗ ${message} ${detail && JSON.stringify(detail)}`)
  process.exitCode = 1
}

try {
  await requireServer(APP, 'start `pnpm dev` first')
  if (!values.only || values.only.includes('player')) {
    await requireServer(
      `${PLAYER}/play`,
      'run `pnpm harness` in ../reely-pro-player first'
    )
  }
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exit(1)
}

const answer = (path, body) => {
  if (path === '/api/auth/refresh') {
    return {
      success: true,
      token: 'probe',
      expiresAt: Date.now() + 15 * 60_000,
      userId: 'probe',
      pro: true,
      email: 'probe@example.test',
      name: 'Probe',
      prefs: '{}',
    }
  }
  if (path === '/api/pro/ticket') {
    const params = new URLSearchParams({
      type: body.type,
      id: String(body.id),
      t: 'probe',
      o: APP,
      start: '60',
      title: body.title,
      season: String(body.season),
      episode: String(body.episode),
    })
    return { success: true, url: `${PLAYER}/play?${params}` }
  }
  return null
}

const HYDRATED = (selector) => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  return !!el && Object.keys(el).some((k) => k.startsWith('__react'))
})()`

async function openTv(port, { signedIn }) {
  const browser = await openHeadlessChrome({
    port,
    label: 'tv-probe',
    args: ['--enable-spatial-navigation'],
  })
  const { send, evaluate } = browser
  /** A part's own answers, tried first: (URL) => { code, headers, body } | null */
  let mock = () => null

  browser.onEvent((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    let body = null
    try {
      body = request.postData ? JSON.parse(request.postData) : null
    } catch {}
    const custom = mock(new URL(request.url))
    if (custom) {
      void send('Fetch.fulfillRequest', {
        requestId,
        responseCode: custom.code,
        responseHeaders: Object.entries(custom.headers ?? {}).map(
          ([name, value]) => ({ name, value })
        ),
        body: Buffer.from(custom.body ?? '').toString('base64'),
      })
      return
    }
    const reply = signedIn ? answer(new URL(request.url).pathname, body) : null
    void send('Fetch.fulfillRequest', {
      requestId,
      responseCode: reply ? 200 : 404,
      responseHeaders: [{ name: 'content-type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(reply ?? { success: false })).toString(
        'base64'
      ),
    })
  })

  const waitFor = async (what, read, timeoutMs = 20000) => {
    const end = Date.now() + timeoutMs
    for (;;) {
      const value = await read().catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
      await sleep(200)
    }
  }

  const KEYS = {
    ArrowUp: 38,
    ArrowDown: 40,
    ArrowLeft: 37,
    ArrowRight: 39,
    Enter: 13,
    Tab: 9,
    Escape: 27,
  }

  const press = async (key, settle = 350) => {
    const base = {
      key,
      code: key,
      windowsVirtualKeyCode: KEYS[key],
      nativeVirtualKeyCode: KEYS[key],
    }
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...base,
      ...(key === 'Enter' ? { text: '\r' } : {}),
    })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    await sleep(settle)
  }

  const state = () =>
    evaluate(`(() => {
    const a = document.activeElement
    const r = a?.getBoundingClientRect()
    return {
      path: location.pathname,
      tag: a?.tagName ?? null,
      label: (a?.getAttribute('aria-label') || a?.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 50),
      href: a?.getAttribute('href') ?? null,
      inMain: !!a?.closest('main'),
      lost: !a || a === document.body,
      ring: getComputedStyle(a).outlineStyle === 'solid',
      onScreen: !!r && r.bottom > 0 && r.top < innerHeight,
      slide: document.querySelector('[data-carousel-stage] [aria-live]')?.textContent ?? null,
      scrollY: Math.round(scrollY),
    }
  })()`)

  const open = async (path, ready) => {
    await send('Page.navigate', { url: `${APP}${path}` })
    await sleep(500)
    await waitFor(
      `${path} to hydrate`,
      () => evaluate(`document.readyState === 'complete' && (${ready})`),
      120000
    )
    await sleep(1200)
  }

  const playerFrame = async () => {
    const { result } = await send('Page.getFrameTree')
    const walk = (node) =>
      node.frame.url.startsWith(PLAYER)
        ? node.frame.id
        : (node.childFrames ?? []).map(walk).find(Boolean)
    return walk(result.frameTree) ?? null
  }

  const inPlayer = async (expression) => {
    const frameId = await playerFrame()
    if (!frameId) return null
    const { result } = await send('Page.createIsolatedWorld', {
      frameId,
      worldName: 'tv-probe',
    })
    return evaluate(expression, result.executionContextId)
  }

  const video = () =>
    inPlayer(`(() => {
    const v = document.querySelector('video')
    return v
      ? { t: v.currentTime, paused: v.paused, ready: v.readyState, error: v.error?.message ?? null }
      : { missing: document.body.innerText.slice(0, 200) }
  })()`)

  // A film that has run dry, as the player sees one: still going, no data.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `{
      const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
        ...real,
        get() { return this.hasAttribute('data-tv-dry') ? 2 : real.get.call(this) },
      })
    }`,
  })
  const runDry = (dry) =>
    inPlayer(
      `document.querySelector('video').toggleAttribute('data-tv-dry', ${dry})`
    )

  // TV_PROBE_SHOTS=<dir> keeps a picture of each stop, for a UI review.
  const shot = async (name) => {
    if (!process.env.TV_PROBE_SHOTS) return
    const { result } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(
      join(process.env.TV_PROBE_SHOTS, `${name}.png`),
      Buffer.from(result.data, 'base64')
    )
  }

  const tabs = async () => {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
    return targets.filter((target) => target.type === 'page').length
  }

  const until = (what, read) => waitFor(what, read, 8000).catch(() => null)
  const media = (action) =>
    evaluate(`window.__reelyTvMedia?.(${JSON.stringify(action)}) ?? null`)
  const back = () => evaluate(`window.__reelyTvBack?.() ?? null`)
  const playerOpen = () => evaluate(`document.body.dataset.playerOpen === '1'`)

  await send('Page.enable')
  await send('Runtime.enable')
  // A headless page is never the focused window, and without that :focus
  // styles do not apply. On the TV the WebView always is.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 2,
    mobile: false,
  })
  await send('Emulation.setUserAgentOverride', { userAgent: TV_UA })
  await send('Fetch.enable', {
    patterns: [
      { urlPattern: `${APP}/api/*` },
      // Where the site's own links lead, so no check leaves for the real thing.
      { urlPattern: 'https://github.com/*', resourceType: 'Document' },
    ],
  })
  if (signedIn)
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `if (location.origin === ${JSON.stringify(APP)}) { document.cookie = 'reely_account=1; path=/'; localStorage.setItem('reely_profile', ${JSON.stringify(
        JSON.stringify({
          email: 'probe@example.test',
          name: 'Probe',
          picture: null,
          pro: true,
          accent: null,
          density: null,
          presets: 0,
        })
      )}) }`,
    })

  return {
    close: browser.close,
    send,
    evaluate,
    waitFor,
    press,
    state,
    open,
    video,
    inPlayer,
    shot,
    until,
    media,
    runDry,
    back,
    playerOpen,
    tabs,
    setMock: (fn) => {
      mock = fn
    },
  }
}

async function browse(tv) {
  const { evaluate, waitFor, press, state, open, back, shot } = tv
  // The full menu appears at 1280px, where there is the least room for it.
  // Run once with TV_PROBE_SIZE=1280x720, which some boxes report.
  const headerFits = async (mode) => {
    // The search box is its own chunk, so it arrives after the page is ready.
    const header = await waitFor('the search box', () =>
      evaluate(`(() => {
      const right = (el) => el.getBoundingClientRect().right
      const links = [...document.querySelectorAll('.site-header nav a[href^="/"]')]
        .filter((el) => el.getBoundingClientRect().width > 0)
      const search = [...document.querySelectorAll('.site-header button')]
        .find((el) => /search/i.test(el.textContent + el.ariaLabel))
      return search && {
        lastLink: links.length ? Math.round(Math.max(...links.map(right))) : 0,
        search: Math.round(search.getBoundingClientRect().left),
      }
    })()`)
    )
    check(
      header.lastLink + 8 <= header.search,
      `the menu clears the search box ${mode}`,
      header
    )
  }
  // --- 1. Focus on load -----------------------------------------------------
  await open('/?tv=1', HYDRATED('[data-carousel-stage]'))
  let now = await state()
  check(now.inMain && now.onScreen, 'the page opens with focus in <main>', now)
  check(now.ring, 'and a ring the viewer can see', now)
  await headerFits('in TV mode')
  await shot('home')
  check(
    (await back()) === false,
    'Back on the first page is left to the app to close',
    await state()
  )

  // --- 2. OK on a hero dot --------------------------------------------------
  const dots = await evaluate(
    `document.querySelectorAll('[aria-label^="Go to"]').length`
  )
  check(dots > 3, 'the hero has dots', dots)
  for (const label of ['Go to slide 4', 'Go to slide 5', 'Go to last slide']) {
    await evaluate(
      `document.querySelector('[aria-label=${JSON.stringify(label)}]')?.focus({ preventScroll: true })`
    )
    const before = await state()
    await press('Enter', 1200)
    const after = await state()
    check(
      after.slide !== before.slide,
      `OK on "${label}" changes the slide`,
      after
    )
    check(!after.lost && after.inMain, `focus survives "${label}"`, after)
    check(
      after.scrollY === before.scrollY,
      `the page holds still on "${label}"`,
      [before.scrollY, after.scrollY]
    )
  }

  // --- 1b. A long walk never loses focus ------------------------------------
  const walk = [
    ...Array(8).fill('ArrowDown'),
    ...Array(4).fill('ArrowRight'),
    'ArrowDown',
    'ArrowLeft',
    'ArrowDown',
  ]
  let lostAt = null
  for (const [step, key] of walk.entries()) {
    await press(key, 180)
    now = await state()
    if (now.lost || !now.onScreen) lostAt ??= { step, key, ...now }
  }
  check(!lostAt, `focus stays on screen through ${walk.length} presses`, lostAt)

  // --- 3. OK opens, Back returns to the same card ---------------------------
  for (let i = 0; i < 30 && !/^\/(movies|tv-shows)\/\d/.test(now.href); i++) {
    await press('ArrowUp', 150)
    now = await state()
  }
  const card = now
  // Up, so the page scrolled only as far as it had to: the row's title is what
  // gets cut off under the fixed header.
  const heading = await evaluate(`(() => {
    const title = document.activeElement.closest('nav, section')?.querySelector('h2')
    const header = document.querySelector('.site-header').getBoundingClientRect()
    if (!title) return null
    const top = title.getBoundingClientRect().top
    const card = document.activeElement.getBoundingClientRect()
    return {
      title: title.textContent.trim(),
      top: Math.round(top),
      headerBottom: Math.round(header.bottom),
      needs: Math.round(card.bottom - top),
      room: Math.round(innerHeight - header.bottom),
    }
  })()`)
  // 960x540 and up have the room. A shorter window shows the poster instead.
  if (heading && heading.needs > heading.room) {
    console.log(
      `- row title not checked: it needs ${heading.needs}px, the window has ${heading.room}px`
    )
  } else {
    check(
      heading && heading.top >= heading.headerBottom,
      'the row it is in keeps its title on screen',
      heading
    )
  }
  await shot('card')
  await press('Enter')
  await waitFor(
    'the title page',
    async () => (await state()).path !== card.path,
    60000
  )
  await sleep(1500)
  now = await state()
  check(now.inMain && now.onScreen, 'the title page takes focus', now)
  await shot('title')
  check((await back()) === false, 'Back on a title page is plain history')
  await evaluate('history.back()')
  await waitFor(
    'the homepage',
    async () => (await state()).path === card.path,
    30000
  )
  await sleep(2000)
  now = await state()
  check(
    now.href === card.href && now.onScreen,
    'Back lands on the card it left',
    { card, now }
  )

  // --- 6. Off ---------------------------------------------------------------
  await open('/?tv=0', HYDRATED('[data-carousel-stage]'))
  const off = await evaluate(
    `({ tv: document.documentElement.dataset.tv ?? null, stored: localStorage.getItem('reely_tv') })`
  )
  check(!off.tv && !off.stored, '?tv=0 turns TV mode off', off)
  await headerFits('out of it')
  // offsetLeft, not the rect: the arrow slides in, and mid-slide it is clear.
  const hero = await evaluate(`(() => {
    const arrow = document.querySelector('[aria-label="Previous slide"]')
    const copy = document.querySelector('[data-carousel-stage] [data-tv-start]')
    return {
      arrowEnds: arrow.offsetLeft + arrow.offsetWidth,
      copyStarts: Math.round(copy.getBoundingClientRect().left),
    }
  })()`)
  check(
    hero.arrowEnds <= hero.copyStarts,
    'the hero arrow stays off the copy',
    hero
  )
}

async function player(tv) {
  const {
    evaluate,
    waitFor,
    press,
    state,
    open,
    video,
    inPlayer,
    shot,
    until,
    media,
    runDry,
    back,
    playerOpen,
  } = tv
  let now
  // --- 4. The player --------------------------------------------------------
  const PLAY = 'button[data-tv-start]'
  await open(`/tv-shows/${SERIES}`, HYDRATED(PLAY))
  // The house player is the default source only once the account has answered.
  await waitFor('the account refresh', () =>
    evaluate(
      `performance.getEntriesByType('resource').some((e) => e.name.includes('/api/auth/refresh'))`
    )
  )
  await sleep(500)
  await evaluate(`document.querySelector(${JSON.stringify(PLAY)}).focus()`)
  await press('Enter')
  const started = await waitFor(
    'the player to play',
    async () => {
      const v = await video()
      return v?.t > 0 && !v.paused ? v : null
    },
    60000
  )
  pass(`the player starts from OK (at ${Math.round(started.t)}s)`)
  now = await state()
  check(now.tag === 'IFRAME', 'the player holds the remote', now)

  const paused = async () => (await video())?.paused === true
  const playing = async () => (await video())?.paused === false
  await press('Enter')
  check(await until('OK to pause', paused), 'OK in the player pauses')
  await press('Enter')
  check(await until('OK to play', playing), 'OK in the player plays')

  const stage = await evaluate(`(() => {
    const frame = [...document.querySelectorAll('.player-stage iframe')]
      .find((el) => el.getBoundingClientRect().width > 0)
    const r = frame.getBoundingClientRect()
    return {
      fills: r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight,
      header: getComputedStyle(document.querySelector('.site-header')).display,
      rect: [r.x, r.y, r.width, r.height],
    }
  })()`)
  check(
    stage.fills && stage.header === 'none',
    'the player fills the screen',
    stage
  )
  const barOpacity = () =>
    evaluate(
      `+getComputedStyle(document.querySelector('.player-stage-controls')).opacity`
    )
  check(
    await until(
      'the server bar to fade',
      async () => (await barOpacity()) === 0
    ),
    'the server bar gets off the picture'
  )
  // Same bar, but it has something to say. A stalled server puts its notice in
  // there nine seconds in, long after the bar has gone.
  const barStays = (markup) =>
    evaluate(`(() => {
      const bar = document.querySelector('.player-stage-controls')
      bar.insertAdjacentHTML('beforeend', ${JSON.stringify(markup)})
      const { opacity, animationName } = getComputedStyle(bar)
      bar.lastElementChild.remove()
      return { opacity: +opacity, animationName }
    })()`)
  for (const [what, markup, animation] of [
    [
      'a stalled-server notice',
      '<span role="status">stalled</span>',
      'tv-notice-away',
    ],
    [
      'its open server menu',
      '<button aria-expanded="true">Server</button>',
      'none',
    ],
  ]) {
    const bar = await barStays(markup)
    check(
      bar.opacity === 1 && bar.animationName === animation,
      `but stays up for ${what}`,
      bar
    )
  }

  const inBar = () =>
    inPlayer(`(() => {
      const a = document.activeElement
      return a?.closest('.art-controls') ? a.getAttribute('aria-label') : null
    })()`)
  await press('ArrowDown')
  const first = await inBar()
  check(first, 'Down steps into the control bar', first)
  await press('ArrowRight')
  const second = await inBar()
  check(second && second !== first, 'Right walks along it', [first, second])
  await press('ArrowUp')
  check((await inBar()) === null, 'Up steps back to the picture')
  check(await playing(), 'and none of that paused it')
  // After the check: a slow capture outlasts the bar, and Up on a faded bar
  // brings it back rather than leaving it.
  await press('ArrowDown')
  await shot('player-bar')
  await press('ArrowUp')

  await sleep(2500)
  check((await media('toggle')) === true, 'the page takes the play/pause key')
  check(await until('pause', paused), 'the play/pause key pauses')
  await media('toggle')
  check(await until('play', playing), 'the play/pause key plays')
  await media('pause')
  check(await until('pause', paused), 'the pause key pauses')

  // Buffering reads as "not playing", which made both keys say play again.
  await media('play')
  await until('play', playing)
  await runDry(true)
  await sleep(2500)
  await media('toggle')
  check(await until('pause', paused), 'the play/pause key pauses a dry stream')
  await media('play')
  await until('play', playing)
  await press('Enter')
  check(await until('pause', paused), 'OK pauses a dry stream')
  await runDry(false)
  await media('pause')

  const from = (await video()).t
  await media('next')
  check(
    await until(
      'a seek',
      async () => Math.abs((await video()).t - from - 10) < 3
    ),
    'the next key jumps 10 seconds on',
    [from, (await video())?.t]
  )
  await media('play')

  check((await back()) === true, 'Back in the player stays on the page')
  now = await state()
  check(
    (await playerOpen()) && now.tag !== 'IFRAME' && !now.lost,
    'the first Back reaches the player bar',
    now
  )
  check(
    await until('the server bar', async () => (await barOpacity()) === 1),
    'and brings it back into view'
  )
  await shot('server-bar')
  await press('ArrowDown')
  now = await state()
  check(now.tag === 'IFRAME', 'Down returns to the picture', now)
  await back()
  await back()
  await sleep(1200)
  now = await state()
  check(!(await playerOpen()), 'the second Back closes the player', now)
  check(
    now.inMain && now.onScreen && now.path === `/tv-shows/${SERIES}`,
    'and the title page has the remote again',
    now
  )
}

async function windows(tv) {
  const { evaluate, press, open } = tv
  const before = await tv.tabs()
  const lands = async (start) => ({
    opened: (await tv.tabs()) - before,
    went: !!(await tv.until('the page to move', () =>
      evaluate(`location.href.startsWith(${JSON.stringify(start)})`)
    )),
  })
  const PLAN = 'a[target="_blank"][href^="https://github.com/sponsors"]'
  await open('/support?tv=1', HYDRATED(PLAN))
  await evaluate(`document.querySelector(${JSON.stringify(PLAN)}).focus()`)
  await press('Enter')
  const plan = await lands('https://github.com/sponsors')
  check(plan.went && !plan.opened, 'OK on a plan opens its checkout here', plan)
  await open('/support?tv=1', HYDRATED(PLAN))
  await evaluate(`void window.open('/kodi', '_blank')`)
  const script = await lands(`${APP}/kodi`)
  check(
    script.went && !script.opened,
    'and so does a page opened from a script',
    script
  )
}

const CHECK_CARD = '[role="dialog"][aria-label="Quick security check"]'

// Cloudflare's page as the remote meets it: ours by address, with the tick box
// in a frame from another origin.
const CHECK_PAGE = `<!doctype html><title>Just a moment...</title>
<iframe width="300" height="80" src="data:text/html,${encodeURIComponent(
  '<label><input type="checkbox" onchange="parent.postMessage(1,\'*\')"> Verify you are human</label>'
)}"></iframe><script>onmessage = () => location.replace('/api/verify/done')</script>`

async function gate(tv) {
  const { evaluate, waitFor, press, state, open, back, shot, until } = tv
  let passed = false
  let asked = 0
  tv.setMock((url) => {
    if (url.pathname === '/api/verify') {
      asked++
      return {
        code: 200,
        headers: { 'content-type': 'text/html' },
        body: CHECK_PAGE,
      }
    }
    if (url.pathname === '/api/verify/done') {
      passed = true
      return { code: 302, headers: { location: '/robots.txt' } }
    }
    if (url.pathname !== '/api/search') return null
    if (!passed) return { code: 403, headers: { 'cf-mitigated': 'challenge' } }
    return {
      code: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        results: [],
        page: 1,
        total_pages: 0,
        total_results: 0,
      }),
    }
  })
  const card = () => evaluate(`!!document.querySelector('${CHECK_CARD}')`)
  const searching = () =>
    evaluate(
      `document.activeElement?.matches('input[cmdk-input], [role="dialog"] input') ?? false`
    )
  const search = async (text) => {
    await waitFor('the search button', () =>
      evaluate(`(() => {
        const button = [...document.querySelectorAll('.site-header button')]
          .find((el) => /search/i.test(el.textContent + el.ariaLabel))
        button?.focus()
        return !!button
      })()`)
    )
    await press('Enter')
    await waitFor('the search box', searching)
    await tv.send('Input.insertText', { text })
    await waitFor('the check to ask for a press', card, 16000)
    await sleep(400)
  }

  await open('/?tv=1', HYDRATED('[data-carousel-stage]'))
  await search('alien')
  await shot('check')
  check(
    (await evaluate(`document.activeElement?.title`)) === 'Security check',
    'a check that wants a press takes the remote',
    await state()
  )
  // The page, the box in it, then the button under both.
  for (let i = 0; i < 3; i++) await press('ArrowDown')
  const later = await state()
  check(
    later.label === 'Not now' && later.ring,
    'Down reaches "Not now"',
    later
  )
  await shot('check-not-now')
  const fits = await evaluate(`(() => {
    const card = document.querySelector('${CHECK_CARD}').firstElementChild.getBoundingClientRect()
    return { top: Math.round(card.top), bottom: Math.round(card.bottom), screen: innerHeight }
  })()`)
  check(
    fits.top >= 0 && fits.bottom <= fits.screen,
    'the whole check fits on the screen',
    fits
  )
  // The first Tab leaves for the browser's own bar, the second comes back.
  for (let i = 0; i < 2; i++) await press('Tab')
  check(
    (await evaluate(`document.activeElement?.title`)) === 'Security check',
    'Tab goes round inside the check',
    await state()
  )
  check((await back()) === true, 'Back on the check stays on the page')
  check(!(await card()), 'and puts the check away')
  check(
    await searching(),
    'and the remote is in the search box again',
    await state()
  )
  await back()
  await sleep(400)

  // A keyboard's Escape is pressed inside the frame, where the card opens.
  await search('heat')
  await press('Escape')
  check(
    !(await card()) && (await searching()),
    'Escape inside the frame does the same',
    await state()
  )
  await back()
  await sleep(400)

  await search('dune')
  for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await press(key)
  check(
    await until('the tick', async () => passed && !(await card())),
    'the remote can tick the check',
    { passed, asked, ...(await state()) }
  )
  check(await searching(), 'and carry on in the search box', await state())
}

const PARTS = { browse, player, gate, windows }
const names = values.only?.split(',') ?? Object.keys(PARTS)
await Promise.all(
  names.map(async (name, i) => {
    let tv
    try {
      // Signed out for the plans: a supporter is not shown them.
      tv = await openTv(PORT + i, { signedIn: name !== 'windows' })
      await PARTS[name](tv)
    } catch (error) {
      console.error(
        `✗ ${name}: ${error.message}`,
        await tv?.state().catch(() => null),
        (await tv?.video().catch(() => null)) ?? 'no player'
      )
      process.exitCode = 1
    } finally {
      await tv?.close()
    }
  })
)
