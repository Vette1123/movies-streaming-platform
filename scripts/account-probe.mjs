// What a signed-in supporter sees when the account server is down, in a real
// headless Chrome: each section says so, a second failure keeps the notice and
// the keyboard, a retry brings the content back, the export admits what is
// missing, and nothing is wider than the screen. Then the controls that used to
// claim more than they did: a setting that was not saved goes back, a device's
// alerts and the account's are told apart, an import says what it could not look
// up, and lists outlive the support that made them. No account and no D1: the
// sign-in and every /api answer are mocked.
//
// Run: pnpm dev, then
//   pnpm account:probe [origin] [--shots dir] [--only desktop/controls]
// The live site works too, minus the community page: the Worker answers it, and
// Cloudflare challenges a headless Chrome there.
// Three sizes, two parts each, all at once: about a minute. The dark theme only.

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
  options: { shots: { type: 'string' }, only: { type: 'string' } },
})
// The mocks answer one exact origin, and reely.space redirects to www: without
// this the probe drives the signed-out page, and its clicks reach Google.
const GIVEN = positionals[0] ?? 'http://localhost:3000'
const APP = await fetch(`${GIVEN}/account`, { method: 'HEAD' })
  .then((res) => new URL(res.url).origin)
  .catch(() => GIVEN)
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
          smart: false,
          poster_path: null,
        },
      ],
      topRated: [],
    },
  },
}
ANSWERS['/api/account'] = { success: true }
ANSWERS['/api/list/x'] = {
  success: true,
  list: {
    name: LIST_NAME,
    description: LIST_NAME,
    owner: 'Aleksandra Wiśniewska-Kowalczyk',
    smart_query: null,
    owner_pro: true,
    items: ANSWERS['/api/lists'].lists[0].items,
    updated_at: 1_760_000_000_000,
  },
}
// A Letterboxd watchlist of two lookups: 20 rows, then 5.
const CSV = [
  'Date,Name,Year,Letterboxd URI',
  ...Array.from({ length: 25 }, (_, i) => `2026-01-01,Film ${i},2000,u${i}`),
].join('\n')
// The browser's half of push, which a headless Chrome does not have.
const PUSH_STUB = `;(() => {
  let sub = localStorage.getItem('probe_push') && {
    endpoint: 'https://push.example/probe',
    unsubscribe: async () => { sub = null; localStorage.removeItem('probe_push'); return true },
  }
  const registration = { pushManager: { getSubscription: async () => sub || null } }
  Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => registration })
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
})()`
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

async function probe(view, part, port) {
  const lines = []
  const started = Date.now()
  let bad = 0
  const check = (ok, what) => {
    const at = ((Date.now() - started) / 1000).toFixed(1).padStart(5)
    lines.push(`${ok ? 'ok  ' : 'FAIL'} ${at}s ${view.name} ${what}`)
    if (!ok) bad++
  }

  let failing = true
  let visits = 0
  let gone = false
  let pro = true
  let prefs = {}
  let devices = 0
  /** Lookups still to fail, once the server itself is up. */
  let lookupsDown = 0
  /** Ms before an answer, to look at the page while it asks. */
  let slow = 0
  const removed = new Set()
  const saves = []
  const browser = await openHeadlessChrome({ port, label: 'account-probe' })
  const { send, evaluate } = browser

  const answer = (path, request) => {
    if (path === '/api/auth/refresh')
      return {
        ...SESSION,
        pro,
        prefs: JSON.stringify(prefs),
        expiresAt: Date.now() + 900_000,
      }
    if (failing) return undefined
    if (path === '/api/account') saves.push(JSON.parse(request.postData))
    if (path === '/api/lists') {
      const { action, id } = JSON.parse(request.postData ?? '{}')
      if (action === 'delete') removed.add(id)
      const { lists } = ANSWERS[path]
      return { success: true, lists: lists.filter((x) => !removed.has(x.id)) }
    }
    if (path === '/api/push/subscribe') return { success: true, devices }
    if (path === '/api/import/resolve') {
      if (lookupsDown-- > 0 && JSON.parse(request.postData).rows.length === 5)
        return undefined
      return {
        success: true,
        resolved: JSON.parse(request.postData).rows.map((row, index) => ({
          index,
          id: Number(row.title.slice(5)) + 1,
          type: 'movie',
          title: row.title,
          poster_path: null,
        })),
      }
    }
    return ANSWERS[path]
  }
  browser.onEvent((msg) => {
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    const body = answer(new URL(request.url).pathname, request)
    const refusal = gone ? 404 : 500
    void sleep(slow).then(() =>
      send('Fetch.fulfillRequest', {
        requestId,
        responseCode: body ? 200 : refusal,
        responseHeaders: [{ name: 'content-type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(body ?? { success: false })).toString(
          'base64'
        ),
      })
    )
  })

  const has = async (words, where = 'main') =>
    (
      await evaluate(
        `document.querySelector("${where}")?.textContent ?? ""`
      ).catch(() => '')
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
  /** The words of what holds the keyboard's focus, or its tag. */
  const focused = () =>
    evaluate(
      `(() => { const at = document.activeElement; return at.tagName === 'BUTTON' ? at.textContent.trim() : at.tagName })()`
    )
  const choose = (select, value) =>
    evaluate(`(() => {
      const el = ${select}
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${value})
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
  const fits = async (section) => {
    const wide = await evaluate(TOO_WIDE)
    check(!wide, `${section}: nothing is wider than the screen ${wide}`)
  }
  const shot = async (section) => {
    if (!values.shots) return
    // Past the fade-in.
    await sleep(700)
    const { result } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(
      join(values.shots, `${view.name}-${section}.png`),
      Buffer.from(result.data, 'base64')
    )
  }
  // The hash alone never reloads the page, so the query changes every time.
  const open = (section) =>
    send('Page.navigate', {
      url: `${APP}/account?probe=${view.name}-${visits++}#${section}`,
    })

  try {
    await send('Page.enable')
    await send('Fetch.enable', { patterns: [{ urlPattern: `${APP}/api/*` }] })
    await send('Browser.setDownloadBehavior', { behavior: 'deny' })
    // Without it an unfocused window sends no focus or blur events at all.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    // The moving background is drawn on the CPU here, once per window, and six
    // of them starve the page under test.
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `if (location.origin === ${JSON.stringify(APP)}) {
        document.cookie = 'reely_account=1; path=/'
        localStorage.setItem('reely_profile', ${JSON.stringify(PROFILE)})
        // The Worker serves this shell under /u/<handle>.
        if (location.pathname === '/profile-fallback') history.replaceState(null, '', '/u/probe')
        if (location.pathname === '/list-fallback') history.replaceState(null, '', '/l/x')
        ${PUSH_STUB}
      }`,
    })
    await send('Emulation.setDeviceMetricsOverride', {
      width: view.width,
      height: view.height,
      deviceScaleFactor: view.scale,
      mobile: view.mobile,
    })

    if (part === 'outages') await outages()
    else await controls()
  } finally {
    await browser.close()
  }
  console.log(lines.join('\n'))
  return bad

  async function outages() {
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
        await until(() =>
          evaluate(`(() => {
            const row = [...document.querySelectorAll('main li button')].find((x) => x.textContent.includes('Aleksandra'))
            row?.click()
            return !!row
          })()`)
        )
        check(await until(() => has(FILM)), 'list editor: opens')
        await fits('list editor')
        check(
          await until(() =>
            evaluate(`(() => {
              const stars = document.querySelector('main [role=group][aria-label=Rating]')
              stars?.scrollIntoView({ block: 'center' })
              return !!stars
            })()`)
          ),
          'list editor: has the rating stars'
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
  }

  async function controls() {
    // A page for a list: gone and unreachable are two different answers.
    const openList = () =>
      send('Page.navigate', { url: `${APP}/list-fallback` })
    failing = true
    gone = true
    await openList()
    check(
      await until(() => has('This list is not here'), 25_000),
      'list page: a 404 says the list is gone'
    )
    gone = false
    await openList()
    check(
      await until(() => has("Couldn't load this list"), 25_000),
      'list page: a server failure does not say it is gone'
    )
    await fits('list page')
    await shot('list-page')
    slow = 1500
    await press('Try again')
    check(
      (await until(() => has('Trying…'), 1200)) &&
        (await has("Couldn't load this list")) &&
        (await focused()) === 'Trying…',
      'list page: the page and the focus stay while it asks again'
    )
    await until(() => has('Try again'))
    slow = 0
    failing = false
    await press('Try again')
    check(await until(() => has(FILM)), 'list page: Try again brings it back')

    // Support ended: the lists are still there to take down, and only that.
    pro = false
    await open('lists')
    check(
      await until(() => has('Lists you already made'), 25_000),
      'lapsed lists: are shown'
    )
    await fits('lapsed lists')
    await press('Delete')
    check(
      await until(() => has('Delete for good')),
      'lapsed lists: Delete asks once more'
    )
    await fits('lapsed lists, asking')
    await shot('lapsed-lists')
    await evaluate('document.activeElement.blur()')
    check(
      await until(async () => !(await has('Delete for good'))),
      'lapsed lists: leaving the button takes the question back'
    )
    failing = true
    await press('Make private')
    check(
      await until(() =>
        evaluate('!!document.querySelector("main [role=alert]")')
      ),
      'lapsed lists: a change that failed says so'
    )
    failing = false
    // Two clicks as fast as a double-click, then one that is meant.
    await press('Delete')
    await press('Delete for good')
    await sleep(600)
    check(
      removed.size === 0 && (await has('Delete for good')),
      'lapsed lists: a double-click does not delete'
    )
    await press('Delete for good')
    check(
      (await until(() => has('List deleted', '[data-sonner-toaster]'))) &&
        removed.size === 1 &&
        !(await has('Aleksandra')) &&
        (await focused()) === 'H2',
      'lapsed lists: a second press deletes, says so and keeps the focus'
    )
    pro = true

    // This device's switch and the account's are two things.
    const setDevice = (on) =>
      evaluate(
        `localStorage.${on ? "setItem('probe_push', '1')" : "removeItem('probe_push')"}`
      )
    failing = false
    await setDevice(true)
    await open('alerts')
    check(
      await until(() => has('Alerts are off'), 25_000),
      'alerts: a device whose account is off reads as off'
    )
    await fits('alerts')
    prefs = { alerts: true }
    for (const left of [1, 0]) {
      devices = left
      saves.length = 0
      await setDevice(true)
      await open('alerts')
      check(
        await until(() => has('Alerts are on for this device'), 25_000),
        'alerts: on'
      )
      await shot('alerts')
      await press('Turn off')
      check(
        (await until(() => has('Alerts are off for this device'))) &&
          (await focused()) === 'Turn on',
        `alerts: off here, ${left} other device(s)`
      )
      const accountOff = () =>
        saves.some((save) => JSON.stringify(save).includes('"alerts":false'))
      // Long enough to catch a save that should not have been sent.
      const off = await until(accountOff, left ? 1500 : 8000)
      check(
        off === (left === 0),
        `alerts: the account is turned ${left ? 'off by the last device only' : 'off with the last device'}`
      )
    }
    prefs = { alerts: true, quiet: { from: 22, to: 7, tz: 0 } }
    await open('alerts')
    const hours = 'document.querySelectorAll("main select")'
    const window = () =>
      evaluate(`[${hours}[1].value, ${hours}[2].value].join()`)
    await until(async () => (await window().catch(() => '')) === '22,7', 25_000)
    failing = true
    await choose(`${hours}[1]`, "'7'")
    await choose(`${hours}[1]`, "'9'")
    check(
      (await until(() => has('That was not saved', '[data-sonner-toaster]'))) &&
        (await until(async () => (await window()) === '22,7')),
      'alerts: quiet hours go back to the pair the account has'
    )
    const region = 'document.querySelector("main select")'
    const kept = await evaluate(`${region}.value`)
    // The last check's notice is still up, and must not answer for this one.
    await evaluate(
      "document.querySelectorAll('[data-sonner-toast]').forEach((t) => { t.dataset.seen = '1' })"
    )
    await choose(
      region,
      '[...el.options].find((o) => o.value && o.value !== el.value).value'
    )
    check(
      (await until(() =>
        has('That was not saved', '[data-sonner-toast]:not([data-seen])')
      )) &&
        (await until(async () => (await evaluate(`${region}.value`)) === kept)),
      'alerts: a country that was not saved goes back, and says so'
    )

    // An import whose second lookup gets no answer.
    failing = false
    lookupsDown = 99
    await evaluate("localStorage.removeItem('watchlist')")
    await open('import')
    await until(() => has('Choose a CSV'), 25_000)
    await sleep(500)
    await evaluate(`(() => {
      const files = new DataTransfer()
      files.items.add(new File([${JSON.stringify(CSV)}], 'watchlist.csv', { type: 'text/csv' }))
      const input = document.querySelector('main input[type=file]')
      input.files = files.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    check(
      (await until(() => has('20 added to your watchlist'))) &&
        (await has('5 titles could not be looked up')),
      'import: no answer is not "no match"'
    )
    await fits('import')
    await evaluate(
      'document.querySelector("main [role=status]").scrollIntoView({ block: "center" })'
    )
    await shot('import')
    // An instant answer hides a button that drops the focus while it waits.
    slow = 500
    await press('Try those again')
    check(
      (await until(() => has('Still no answer'))) &&
        (await focused()) === 'Try those again',
      'import: a second failure says so and keeps the focus'
    )
    slow = 0
    lookupsDown = 0
    await press('Try those again')
    check(
      (await until(() => has('25 added to your watchlist'))) &&
        !(await has('could not be looked up')),
      'import: the rest goes in on the second try'
    )
  }
}

await requireServer(`${APP}/account`, 'pnpm dev')
if (!LOCAL) console.log('skipped: /lists, challenged outside localhost')
if (values.shots) mkdirSync(values.shots, { recursive: true })
const RUNS = VIEWS.flatMap((view) => [
  [view, 'outages'],
  [view, 'controls'],
]).filter(([view, part]) => `${view.name}/${part}`.includes(values.only ?? ''))
const failures = await Promise.all(
  RUNS.map(([view, part], i) => probe(view, part, PORT + i))
)
const bad = failures.reduce((sum, n) => sum + n, 0)
console.log(bad ? `account:probe: ${bad} failed` : 'account:probe: all passed')
process.exitCode = bad ? 1 : 0
