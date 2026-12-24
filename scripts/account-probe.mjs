// What a signed-in supporter sees when the account server is down, in a real
// headless Chrome: each section says so, a second failure keeps the notice and
// the keyboard, a retry brings the content back, the export admits what is
// missing, and nothing is wider than the screen. No account and no D1: the
// sign-in and every /api answer are mocked.
//
// Run: pnpm dev, then
//   pnpm account:probe [origin] [--shots dir]
// The live site works too, minus the community page: the Worker answers it, and
// Cloudflare challenges a headless Chrome there.
// Three sizes at once, about a minute. The dark theme only.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  openHeadlessChrome,
  requireServer,
  sleep,
} from './lib/headless-chrome.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { shots: { type: 'string' } },
})
const APP = positionals[0] ?? 'http://localhost:3000'
const PORT = Number(process.env.ACCOUNT_PROBE_PORT) || 9361

// The list form stops at 80 characters; a film title does not.
const LIST_NAME =
  'Films my cousin Aleksandra Wiśniewska-Kowalczyk says we have to watch together'
const FILM =
  'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb'

const ANSWERS = {
  '/api/lists': {
    success: true,
    lists: [
      {
        id: 'a',
        name: LIST_NAME,
        description: '',
        items: [{ id: 935, type: 'movie', title: FILM, poster_path: null }],
        slug: 'x',
      },
      { id: 'b', name: 'Jo', description: '', items: [], slug: null },
    ],
  },
  '/api/gifts': {
    success: true,
    codes: [],
    referrals: 1,
    pendingReferrals: 0,
    earned: 0,
    toNext: 2,
    inviteCode: 'inv_probe',
    maxMonths: 12,
  },
  '/api/profile': { success: true, handle: 'probe', published: true, bio: '' },
  '/api/for-you': { success: true, items: [], seeds: [] },
  '/api/upcoming': {
    success: true,
    items: [],
    feedPath: '/f',
    rssPath: '/r',
    watchlist: 3,
  },
  '/api/community': {
    success: true,
    supporters: 1,
    lists: [
      {
        slug: 'x',
        name: LIST_NAME,
        description: LIST_NAME,
        owner: 'Aleksandra Wiśniewska-Kowalczyk',
        handle: 'probe',
        count: 5,
        smart: false,
        posters: ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg', '/e.jpg'],
        updated_at: 1,
      },
    ],
    people: [
      {
        handle: 'aleksandra-wisniewsk',
        name: 'Aleksandra Wiśniewska-Kowalczyk',
        picture: null,
        bio: LIST_NAME,
        lists: 12,
      },
    ],
  },
  '/api/profile/probe': {
    success: true,
    profile: {
      handle: 'probe',
      name: 'Aleksandra Wiśniewska-Kowalczyk',
      picture: null,
      bio: LIST_NAME,
      since: 1_760_000_000_000,
      counts: {
        watchlist: 1284,
        finished: 1284,
        episodes: 12840,
        lists: 1,
        reviews: 1,
      },
      lists: [
        {
          slug: 'x',
          name: LIST_NAME,
          description: LIST_NAME,
          count: 1,
          poster_path: null,
        },
      ],
      topRated: [],
    },
  },
}
const SESSION = {
  success: true,
  token: 'probe',
  userId: 'probe',
  pro: true,
  email: 'probe@example.test',
  name: 'Probe',
  prefs: '{}',
}
const PROFILE = JSON.stringify({
  email: SESSION.email,
  name: SESSION.name,
  picture: null,
  pro: true,
  accent: null,
  density: null,
  presets: 0,
})
// [section, words when it fails, words when it works]
const SECTIONS = [
  ['lists', 'Your lists could not be loaded', 'Jo'],
  ['gifts', 'Your codes and invites could not', 'Got a code?'],
  ['profile', 'Your profile settings could not', 'Your address'],
  ['for-you', 'Suggestions are not reachable', 'Nothing to go on'],
  ['upcoming', 'The schedule is not reachable', 'has a date yet'],
]
// [name, path, words] The pages that print names other people typed.
const LOCAL = ['localhost', '127.0.0.1'].includes(new URL(APP).hostname)
const PUBLIC_PAGES = [
  ['community', '/lists', 'Lists people published'],
  ['public profile', '/profile-fallback', 'keeping score since'],
].filter(([, path]) => LOCAL || path !== '/lists')
const VIEWS = [
  { name: 'phone320', width: 320, height: 800, scale: 1, mobile: true },
  // 200% browser zoom on a 390px phone. A root font size set from script is
  // not the same: `rem` media queries do not follow it.
  { name: 'zoom200', width: 195, height: 422, scale: 2, mobile: true },
  { name: 'desktop', width: 1440, height: 900, scale: 1, mobile: false },
]

// Elements past the right edge, unless something between them and <main> clips
// on purpose (a truncated name). `scrollWidth` cannot be asked: the layout
// clips above <main>, so it reports 0 while the content is pushed sideways.
const TOO_WIDE = `(() => {
  const edge = document.documentElement.clientWidth + 1
  const main = document.querySelector('main')
  if (!main) return 'no <main>'
  return [...main.querySelectorAll('*')].filter((el) => {
    const box = el.getBoundingClientRect()
    if (box.width === 0 || box.right <= edge) return false
    for (let p = el.parentElement; p && p !== main; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== 'visible') return false
    return true
  }).map((el) => el.tagName + ' ' + el.textContent.trim().slice(0, 30)).slice(-2).join(' | ')
})()`

const WARNING_CONTRAST = `(() => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const light = (css) => {
    c.fillStyle = css
    c.fillRect(0, 0, 1, 1)
    const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const el = [...document.querySelectorAll('main [role=alert]')].find((x) => x.textContent.includes('without your lists'))
  if (!el) return 0
  el.scrollIntoView({ block: 'center' })
  const page = getComputedStyle(document.documentElement).getPropertyValue('--background')
  const [a, b] = [light(getComputedStyle(el).color), light('hsl(' + page + ')')].sort((x, y) => x - y)
  return Math.round(((b + 0.05) / (a + 0.05)) * 10) / 10
})()`

async function probe(view, port) {
  const lines = []
  let bad = 0
  const check = (ok, what) => {
    lines.push(`${ok ? 'ok  ' : 'FAIL'} ${view.name} ${what}`)
    if (!ok) bad++
  }

  let failing = true
  const browser = await openHeadlessChrome({ port, label: 'account-probe' })
  const { send, evaluate } = browser

  const answer = (path) => {
    if (path === '/api/auth/refresh')
      return { ...SESSION, expiresAt: Date.now() + 900_000 }
    return failing ? undefined : ANSWERS[path]
  }
  browser.onEvent((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    const body = answer(new URL(request.url).pathname)
    void send('Fetch.fulfillRequest', {
      requestId,
      responseCode: body ? 200 : 500,
      responseHeaders: [{ name: 'content-type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(body ?? { success: false })).toString(
        'base64'
      ),
    })
  })

  const has = async (words) =>
    (
      await evaluate('document.querySelector("main")?.textContent ?? ""').catch(
        () => ''
      )
    ).includes(words)
  const until = async (test, ms = 8000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await test()) return true
      await sleep(100)
    }
    return false
  }
  const press = (label) =>
    evaluate(`(() => {
      const b = [...document.querySelectorAll('main button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)})
      if (!b) return false
      b.scrollIntoView({ block: 'center' })
      b.focus()
      b.click()
      return true
    })()`)
  const fits = async (section) => {
    const wide = await evaluate(TOO_WIDE)
    check(!wide, `${section}: nothing is wider than the screen ${wide}`)
  }
  const shot = async (section) => {
    if (!values.shots) return
    const { result } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(
      join(values.shots, `${view.name}-${section}.png`),
      Buffer.from(result.data, 'base64')
    )
  }
  // The hash alone never reloads the page, so the query changes with it.
  const open = (section) =>
    send('Page.navigate', {
      url: `${APP}/account?probe=${view.name}-${section}#${section}`,
    })

  try {
    await send('Page.enable')
    await send('Fetch.enable', { patterns: [{ urlPattern: `${APP}/api/*` }] })
    await send('Browser.setDownloadBehavior', { behavior: 'deny' })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `if (location.origin === ${JSON.stringify(APP)}) {
        document.cookie = 'reely_account=1; path=/'
        localStorage.setItem('reely_profile', ${JSON.stringify(PROFILE)})
        // The Worker serves this shell under /u/<handle>.
        if (location.pathname === '/profile-fallback') history.replaceState(null, '', '/u/probe')
      }`,
    })
    await send('Emulation.setDeviceMetricsOverride', {
      width: view.width,
      height: view.height,
      deviceScaleFactor: view.scale,
      mobile: view.mobile,
    })

    for (const [section, broken, working] of SECTIONS) {
      failing = true
      await open(section)
      check(
        await until(() => has(broken), 25_000),
        `${section}: says it could not load`
      )
      await fits(section)

      await press('Try again')
      check(
        (await until(() => has('Still not loading'))) &&
          (await has(broken)) &&
          (await evaluate('document.activeElement?.textContent.trim()')) ===
            'Try again',
        `${section}: a second failure keeps the notice and the focus`
      )
      await shot(section)

      failing = false
      await press('Try again')
      check(
        await until(async () => (await has(working)) && !(await has(broken))),
        `${section}: Try again brings it back`
      )
      check(
        (await evaluate('document.activeElement?.tagName')) === 'H2',
        `${section}: the focus lands on the heading`
      )
      await fits(section)
      if (section === 'lists') {
        await evaluate(
          `[...document.querySelectorAll('main li button')].find((x) => x.textContent.includes('Aleksandra')).click()`
        )
        check(await until(() => has(FILM)), 'list editor: opens')
        await fits('list editor')
        await evaluate(
          `document.querySelector('main [role=group][aria-label=Rating]').scrollIntoView({ block: 'center' })`
        )
        await shot('list-editor')
      }
    }

    for (const [name, path, words] of PUBLIC_PAGES) {
      await send('Page.navigate', { url: `${APP}${path}` })
      check(await until(() => has(words), 25_000), `${name}: opens`)
      await fits(name)
      await shot(name.replace(' ', '-'))
    }

    failing = true
    await open('data')
    check(
      await until(() => has('Download everything'), 25_000),
      'data: the page opens'
    )
    await sleep(500)
    await fits('data')
    await press('Export my data')
    check(
      await until(() => has('without your lists')),
      'data: the export says the lists are missing'
    )
    const ratio = await evaluate(WARNING_CONTRAST)
    check(ratio >= 4.5, `data: the warning reads at ${ratio}:1`)
    await shot('data')
    failing = false
    await press('Export my data')
    check(
      await until(async () => !(await has('without your lists'))),
      'data: a full export clears the warning'
    )
  } finally {
    await browser.close()
  }
  console.log(lines.join('\n'))
  return bad
}

await requireServer(`${APP}/account`, 'pnpm dev')
if (!LOCAL) console.log('skipped: /lists, challenged outside localhost')
if (values.shots) mkdirSync(values.shots, { recursive: true })
const failures = await Promise.all(
  VIEWS.map((view, i) => probe(view, PORT + i))
)
const bad = failures.reduce((sum, n) => sum + n, 0)
console.log(bad ? `account:probe: ${bad} failed` : 'account:probe: all passed')
process.exitCode = bad ? 1 : 0
