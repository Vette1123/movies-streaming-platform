// Lazy access to the posthog-js singleton.
//
// posthog-js is 221KB raw / 73KB brotli — the single largest chunk in the app,
// bigger than react-dom. A static `import posthog from 'posthog-js'` anywhere in
// the client tree puts all of it in the initial script graph, so every cold page
// load downloaded and PARSED it before hydration finished. Deferring
// posthog.init() to requestIdleCallback (see providers/posthog-provider.tsx)
// solved the init cost but not the parse cost — the bytes were already there.
//
// So the module itself is imported dynamically. Nothing PostHog-related sits on
// the critical path; the chunk is fetched when the provider's idle/first-gesture
// scheduler asks for it, exactly when init was already going to run.
//
// Call sites use `ph()` and never touch posthog-js directly — importing it
// statically from anywhere would pull the chunk back into the initial graph and
// silently undo this. `import type` is fine (erased at build).

import type { PostHog } from 'posthog-js'

import botFleets from '@/config/bot-fleets.json'

// Hosts that are never a real visitor: the dev server, `pnpm preview`'s wrangler
// runtime, and a phone testing over the LAN. Covers loopback, `.local` mDNS and
// the three RFC1918 private ranges.
const LOCAL_HOST =
  /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/

// The scraper fleet's window, exactly. Headless Chrome opens 1280x720 with no
// browser chrome, and the fleet never resizes it — measured over 30 days, this
// one viewport accounted for 89,555 of 100,531 sessions and 99,459 of 124,166
// pageviews. A real window at this INNER size is possible but vanishingly rare:
// a 1280x720 display gives an inner height nearer 600 once the tab strip and
// address bar are taken out.
//
// Update these numbers if the fleet moves; they are a fingerprint, not a rule.
const HEADLESS_VIEWPORT = { width: 1280, height: 720 }

/**
 * Automated traffic, which is most of what reaches this site.
 *
 * 89% of sessions are one residential-proxy scraper fleet: 1.11 pageviews each,
 * a rotating UA (Chrome/Edge/Firefox on Windows/Mac, always en-US), and no
 * interaction at all. Over 30 days that cohort produced 28 $autocapture events,
 * 15 searches and 8 plays, against 22,935 / 5,325 / 7,099 from the ~11k real
 * sessions beside it.
 *
 * It was 63% of everything ingested — and it does not merely add volume, it
 * OWNS the aggregates: 39,867 of 58,280 $web_vitals samples came from it, with
 * a null LCP (it never paints one) and an FCP of 5.2s, which is why desktop
 * vitals read as failing while the same page is green for every human on it.
 * 84,480 of 85,026 image_host_fallback events are the same fleet failing to
 * fetch images, i.e. an alarm for an image-host outage that is not happening.
 *
 * Dropped at the gate rather than filtered in PostHog: the events are never
 * sent, so they cost no ingestion, create no person profile ($set was 108,357
 * events, 84% of them this), and cannot be forgotten by a dashboard that omits
 * the filter. Cloudflare already counts this traffic properly — see
 * `pnpm cf:health`; PostHog is meant to answer questions about people.
 */
/**
 * A desktop Chrome that renders through software and has no plug-ins.
 *
 * The 1280x720 fleet above was blocked on 2026-09-01 and a second one took its
 * place: 251 sessions in five days, all from CN with no city, all reporting
 * Chrome 144 on Windows at 1920x1080 — a resolution 34 real sessions also
 * report, so the viewport trick that caught the last one cannot catch this one.
 * What separates them is behaviour: 252 pageviews across 251 sessions, and
 * ZERO searches, ZERO plays and ZERO autocaptured clicks between them, against
 * 399 plays and 323 searches from the 388 human sessions beside them. It was
 * 40% of everything PostHog recorded.
 *
 * Behaviour cannot be tested at ingest time, so this tests the two things a
 * headless browser farm cannot easily fake while still executing our JavaScript:
 *
 *   - a desktop Chrome with an EMPTY plug-in list. Real desktop Chrome always
 *     exposes its built-in PDF viewers; headless reports none. Mobile Chrome
 *     also reports none, which is why the desktop claim is required first.
 *   - a WebGL renderer that is a software rasteriser. A farm has no GPU, so
 *     Chrome falls back to SwiftShader; a real desktop names its actual card.
 *
 * Either alone is a fingerprint rather than a rule, so BOTH must agree before
 * a session is discarded — a real visitor on a machine with a broken GPU still
 * has plug-ins, and one with plug-ins disabled still has a renderer.
 *
 * Re-measure before changing it: in PostHog, group sessions by `$browser`,
 * `$screen_width` and `$geoip_city_name`, then check whether the cohort
 * produced any `media_played` or `search_performed` at all. A fleet is a
 * cluster with a lot of pageviews and none of those.
 */
const looksHeadlessDesktop = (): boolean => {
  const ua = navigator.userAgent
  // Only Chromium on a desktop OS. Everything else keeps its data.
  if (!ua.includes('Chrome/') || /Mobile|Android|iPhone|iPad/.test(ua))
    return false
  if (navigator.plugins?.length !== 0) return false

  const canvas = document.createElement('canvas')
  const gl = (canvas.getContext('webgl') ??
    canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
  if (!gl) return true
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  if (!info) return false
  const renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '')
  return /swiftshader|llvmpipe|software/i.test(renderer)
}

/** The two screens the fleet reports, and nothing else. */
const FLEET_SCREENS = new Set(['1920x1080', '1440x900'])

/**
 * The third fleet, which renders on a real GPU and so walks past the check
 * above.
 *
 * Measured 2026-10-09 (since 2026-09-20): desktop Chrome in `Asia/Shanghai`
 * with `zh-CN` - 856 people on Chrome 144 / Windows / 1920x1080, 408 on
 * Chrome 151 / Windows / 1920x1080, 120 on Chrome 150 / Linux / 1440x900 -
 * and ZERO plays between all 1,384. Across every Shanghai-timezone session
 * since the bot block there were 13 plays in 3,290 people, so the rule is held
 * to those exact screens and that exact locale, and the handful of real
 * visitors at other sizes keep their data.
 *
 * Pure so it can be tested; `isAutomated` feeds it the live values.
 */
export function isShanghaiDesktopFleet({
  ua,
  timeZone,
  language,
  screenWidth,
  screenHeight,
}: {
  ua: string
  timeZone: string
  language: string
  screenWidth: number
  screenHeight: number
}): boolean {
  if (timeZone !== 'Asia/Shanghai' || language !== 'zh-CN') return false
  if (!ua.includes('Chrome/') || !/Windows NT|Linux x86_64/.test(ua))
    return false
  if (/Mobile|Android/.test(ua)) return false
  return FLEET_SCREENS.has(`${screenWidth}x${screenHeight}`)
}

/**
 * The fourth fleet: an anti-detect browser farm that randomises the screen,
 * and gives itself away by randomising it into shapes no desktop monitor has.
 *
 * Measured 2026-10-24 over 14 days: desktop sessions whose screen is
 * height/width 0.85-0.95 (1305x1162, 1302x1200, 1340x1245...) were 976
 * "people" with ZERO plays, mostly SG/HK/CN/MX Chrome, and they were 94% of
 * everyone the image-CDN breaker tripped for. Real desktops sit at 0.55-0.75
 * (16:9, 16:10, 4:3) and played; a 5:4 monitor is exactly 0.80 and a portrait
 * one is above 1, so both stay outside the band.
 *
 * Widened 2026-11-09: the farm moved its screens just past square (1166x1247,
 * 1204x1359, 1074x1244). Over 30 days desktop ratios 1.05-1.16 were 75 people,
 * 1 of whom interacted, and 60 of them tripped the image-CDN breaker - they
 * fired the image-host spike alert on 2026-11-08 by themselves. Real portrait
 * and tablet-sized desktop screens start at 1.25 (5:4 turned) and 1.33 (4:3),
 * and played, so the band stops short of them.
 *
 * scripts/lib/posthog.mjs NOT_FLEET repeats these bounds in HogQL for history;
 * tests/bot-fleet.test.ts fails if the two drift.
 */
export const SQUARE_FLEET_RATIO = { min: 0.85, max: 1.2 } as const

export function isSquareScreenFleet({
  ua,
  screenWidth,
  screenHeight,
}: {
  ua: string
  screenWidth: number
  screenHeight: number
}): boolean {
  if (!/Windows NT|Macintosh|X11; Linux/.test(ua)) return false
  if (/Mobile|Android|iPhone|iPad/.test(ua)) return false
  if (!screenWidth || !screenHeight) return false
  const ratio = screenHeight / screenWidth
  return ratio >= SQUARE_FLEET_RATIO.min && ratio <= SQUARE_FLEET_RATIO.max
}

/**
 * The fleets of config/bot-fleets.json, measured 2027-01-02 over 120 days.
 *
 *  - A frozen build: plain Windows Chrome that stopped updating, on one screen.
 *    Chrome 146: 435 people through proxies in 62 countries, always straight to
 *    `/`, and nobody pressed anything. Real Chrome updates itself: Chrome 154
 *    had readers on this screen until `since`, and one in the 153 after it.
 *  - The default headless screen, 800x600, on a server's clock or on ours: 131
 *    people, and the 4 who pressed something were our own probes. The other
 *    people at 800x600 played and clicked, so the size alone is no rule.
 *
 * ponytail: a real person whose Windows Chrome is pinned at 146 or 154 on a
 * 1920x1080 screen is not counted (at most 1 of 588). Only analytics is off for
 * them. Drop a row once its build stops showing up in `{humans}`-free queries.
 *
 * scripts/lib/posthog.mjs reads the same file to drop what they already sent.
 * `pnpm posthog:usage` names the next one: add a row, nothing else.
 */
export function isMeasuredFleet({
  ua,
  timeZone,
  screenWidth,
  screenHeight,
}: {
  ua: string
  timeZone: string
  screenWidth: number
  screenHeight: number
}): boolean {
  const onScreen = (fleet: { width: number; height: number }) =>
    fleet.width === screenWidth && fleet.height === screenHeight

  const { frozenBuilds, headlessScreen } = botFleets
  if (onScreen(headlessScreen) && headlessScreen.timeZones.includes(timeZone))
    return true

  // Nothing after Safari/: Edge, Opera and the rest carry a Chrome number too.
  const chrome = /Windows NT .*Chrome\/(\d+)\.[\d.]+ Safari\/[\d.]+$/.exec(ua)
  return frozenBuilds.some(
    (fleet) => fleet.chrome === Number(chrome?.[1]) && onScreen(fleet)
  )
}

/**
 * Did the document this visit landed on answer with an error status?
 *
 * On 2026-11-17 a fleet showed up as 285 people in nine hours, each one a
 * single random /movies/<id> that 404s: 1920x1080 Chrome, direct, rotating
 * timezones, gone in about a second, never a click. Screen, UA and country
 * do not separate it from real people; landing on an error page and never
 * touching it does. providers/posthog-provider.tsx waits for a press on
 * those landings instead of initialising on idle.
 *
 * `responseStatus` is Chromium-only (every one of the fleet). Elsewhere it is
 * undefined, and 0 for cached or cross-origin answers, so this says false and
 * analytics behaves as before.
 */
export const landedOnErrorPage = (
  navigation: { responseStatus?: number } | undefined
): boolean => (navigation?.responseStatus ?? 0) >= 400

const isAutomated = (): boolean => {
  try {
    // Set by every CDP-driven browser (Puppeteer, Playwright, Selenium) unless
    // it has been deliberately patched out. Free, and catches the honest ones.
    if (navigator.webdriver) return true
    if (
      window.innerWidth === HEADLESS_VIEWPORT.width &&
      window.innerHeight === HEADLESS_VIEWPORT.height
    ) {
      return true
    }
    if (
      isShanghaiDesktopFleet({
        ua: navigator.userAgent,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        screenWidth: screen.width,
        screenHeight: screen.height,
      })
    ) {
      return true
    }
    if (
      isSquareScreenFleet({
        ua: navigator.userAgent,
        screenWidth: screen.width,
        screenHeight: screen.height,
      })
    ) {
      return true
    }
    if (
      isMeasuredFleet({
        ua: navigator.userAgent,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        screenWidth: screen.width,
        screenHeight: screen.height,
      })
    ) {
      return true
    }
    return looksHeadlessDesktop()
  } catch {
    return false
  }
}

/**
 * Analytics is production-only AND human-only, and this is the one place that
 * decides both.
 *
 * Every dev session was reporting into the same project as real users: an HMR
 * `ReferenceError` ("useMemo is not defined"), a Turbopack stale-module failure,
 * a 404 fired while poking at an API by hand. On 2026-08-03 **all 20** open
 * Error Tracking issues were `http://localhost:3000` — they buried the real
 * ones completely, and the two genuine signals in the project were both
 * third-party browser noise.
 *
 * The gate lives in this module because it is the single gateway both the
 * provider and every `ph()` call site already go through, so a new call site
 * cannot leak dev data by omission. Two independent checks, either of which is
 * sufficient: NODE_ENV catches `pnpm dev`, the hostname catches a production
 * bundle served locally (`pnpm preview` on :8787, a LAN IP on a phone) where
 * NODE_ENV is legitimately "production".
 *
 * It is also where automated traffic stops — see isAutomated above. Same
 * reason, same place: a bot session is no more a visitor than a dev server is,
 * and this is the only door either of them can come through.
 */
export const analyticsEnabled = (): boolean =>
  typeof window !== 'undefined' &&
  Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY) &&
  process.env.NODE_ENV === 'production' &&
  !LOCAL_HOST.test(window.location.hostname) &&
  !window.location.hostname.endsWith('.local') &&
  !isAutomated()

let instance: PostHog | null = null
let loading: Promise<PostHog | null> | null = null
const queued: ((posthog: PostHog) => void)[] = []
let initialize: ((posthog: PostHog) => void) | null = null

/**
 * The provider's `posthog.init(...)`, run by loadPostHog BEFORE anything queued
 * is replayed.
 *
 * The queue used to replay the moment the module import resolved, and init ran
 * after that. Every register() made during page load (app_version, locale,
 * display_mode) landed on an uninitialised instance and was dropped: on
 * 2026-10-24, 830 of the week's ~840 people had no app_version on a single
 * event. The error boundaries had the same hole, because a crash before the
 * idle init loaded the module and never initialised it.
 */
export function setPostHogInitializer(fn: (posthog: PostHog) => void): void {
  initialize = fn
}

/**
 * Fetch and cache the posthog-js module, then replay anything `ph()` queued
 * while it was still absent. Idempotent and concurrency-safe — every caller
 * awaits the same import promise.
 *
 * Only two things call this: the provider's idle/gesture scheduler (the normal
 * path) and the error boundaries, which need the module NOW because the page may
 * be about to be reloaded or abandoned. Everything else queues via `ph()` and
 * rides along when one of those resolves.
 *
 * Resolves to `null` where analytics is off (see analyticsEnabled) — the error
 * boundaries call this directly, so returning null rather than rejecting keeps a
 * disabled build from turning every boundary report into an unhandled rejection,
 * which would be a new error event of its own.
 */
export function loadPostHog(): Promise<PostHog | null> {
  if (instance) return Promise.resolve(instance)
  if (!analyticsEnabled()) return Promise.resolve(null)
  loading ??= import('posthog-js').then((mod) => {
    const posthog = mod.default
    // Init first, then expose and replay: see setPostHogInitializer.
    initialize?.(posthog)
    instance = posthog
    for (const fn of queued.splice(0)) fn(posthog)
    return posthog
  })
  return loading
}

/**
 * Run `fn` against the posthog singleton. Synchronous once loaded; before that
 * the call is queued and replays in order when the module arrives — so events
 * fired during the pre-load window are never lost, the same guarantee
 * posthog-js's own pre-init queue gives.
 *
 * Deliberately does NOT trigger the import: a capture on mount would otherwise
 * pull the chunk during hydration and put us right back where we started. Only
 * loadPostHog() starts the fetch.
 */
export function ph(fn: (posthog: PostHog) => void): void {
  if (instance) {
    fn(instance)
    return
  }
  // Drop instead of queue where analytics is off: nothing will ever flush the
  // queue, so every capture in a dev session would accumulate in it for the
  // lifetime of the tab.
  if (!analyticsEnabled()) return
  queued.push(fn)
}
