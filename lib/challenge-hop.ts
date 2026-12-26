/**
 * The browser half of the Managed Challenge (scripts/lib/challenge.mjs).
 *
 * The public APIs answer a challenge first. A visitor who landed on a static
 * page (home, a genre hub) has not passed one yet, so their first search comes
 * back as a challenge page with `cf-mitigated: challenge`, which a fetch cannot
 * solve. They make one top-level hop through /api/verify instead: Cloudflare
 * challenges the navigation, the browser solves it (usually without a click),
 * and the Worker sends them straight back with a pass that lasts a day.
 */

/** Kept in sync with CHALLENGE_HOP_PATH in scripts/lib/challenge.mjs. */
export const CHALLENGE_HOP_PATH = '/api/verify'

const HOP_KEY = 'reely:challenge-hop'

/** A browser that cannot keep the cookie would hop forever; once per 2 min. */
export const HOP_COOLDOWN_MS = 2 * 60 * 1000

/** A same-site path only: never `//evil.example` or `/\evil.example`. */
export function safeReturnPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/')) return '/'
  if (next.startsWith('//') || next.startsWith('/\\')) return '/'
  return next
}

export function hopUrl(location: {
  pathname: string
  search: string
  hash: string
}): string {
  const back = `${location.pathname}${location.search}${location.hash}`
  return `${CHALLENGE_HOP_PATH}?next=${encodeURIComponent(back)}`
}

export function mayHop(lastHopAt: number | null, now: number): boolean {
  return lastHopAt === null || now - lastHopAt > HOP_COOLDOWN_MS
}

/** A challenged answer from one of our own APIs. */
export function isChallengedApi(
  status: number,
  mitigated: string | null,
  url: string,
  origin: string
): boolean {
  if (status !== 403 || mitigated !== 'challenge') return false
  const target = new URL(url, origin)
  return target.origin === origin && target.pathname.startsWith('/api/')
}

const requestUrl = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

function readLastHop(): number | null {
  try {
    const raw = window.sessionStorage.getItem(HOP_KEY)
    return raw ? Number(raw) : null
  } catch {
    return null
  }
}

function writeLastHop(now: number) {
  try {
    window.sessionStorage.setItem(HOP_KEY, String(now))
  } catch {
    // Storage blocked: the hop still happens, only the loop guard is lost.
  }
}

/** Where the pass lands: a static file, so it costs no invocation. */
export const SILENT_PASS_LANDING = '/robots.txt'

/**
 * How long the check stays hidden. Non-interactive solves measured 4-7s on
 * production (Cloudflare firewall events, 2026-11-20); past this the check is
 * either slow or wants a click, and a hidden frame can take neither.
 */
export const SILENT_PASS_TIMEOUT_MS = 10_000

/** After "Try again" the hidden wait has already run out once: ask soon. */
export const RETRY_PASS_TIMEOUT_MS = 1500

/**
 * How long the check stays on screen once shown. Long enough to read it and
 * tick the box; after that the visible hop is the last resort.
 */
export const SHOWN_CHECK_TIMEOUT_MS = 60_000

/**
 * The check computes on this page's own main thread (a same-origin frame), for
 * up to six seconds, and a search asks for it 400ms after a keystroke: people
 * still typing saw the field freeze (PostHog slow_interaction, 2026-12-12 to
 * 12-22). It now waits for this much quiet first, but never longer than the cap.
 */
export const TYPING_QUIET_MS = 700
export const TYPING_WAIT_CAP_MS = 3000

let lastInputAt = Number.NEGATIVE_INFINITY

async function typingPaused(stillWanted: () => boolean) {
  const giveUpAt = Date.now() + TYPING_WAIT_CAP_MS
  while (stillWanted()) {
    const now = Date.now()
    const wait = Math.min(lastInputAt + TYPING_QUIET_MS, giveUpAt) - now
    if (wait <= 0) return
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

/** How the pass ended, for the caller's analytics. Counts only. */
export interface PassOutcome {
  how: 'hidden' | 'shown' | 'hop' | 'dismissed' | 'abandoned' | 'unasked'
  ok: boolean
  ms: number
}

/**
 * What analytics may claim about a pass. A hop only says the page is leaving
 * for the check: whether it was solved is unknown here, so it claims nothing.
 */
export function passResult(
  o: PassOutcome
): 'ok' | 'failed' | 'denied' | undefined {
  if (o.how === 'hop') return undefined
  if (o.how === 'dismissed') return 'denied'
  return o.ok ? 'ok' : 'failed'
}

/**
 * A request we can send again unchanged: no body, or a string body. A stream
 * or a consumed Request body cannot be replayed.
 */
export function isReplayable(
  input: RequestInfo | URL,
  init?: RequestInit
): boolean {
  const body = init?.body
  if (body !== undefined && body !== null && typeof body !== 'string') {
    return false
  }
  if (typeof input === 'string' || input instanceof URL) return true
  return input.body === null
}

const HIDDEN_STYLE =
  'position:fixed;left:-10000px;top:0;width:360px;height:360px;opacity:0;pointer-events:none'

// The visible card. Centred (a modal, not anchored to a trigger), sized to
// Cloudflare's widget, never wider or taller than the screen: a phone on its
// side has room for the note and the button only if the frame gives some up.
const SHOWN_STYLE =
  'position:fixed;inset:0;z-index:2147483646;pointer-events:auto;display:flex;align-items:center;justify-content:center;padding:16px;background:rgb(0 0 0 / 0.6)'

const CARD_STYLE =
  'width:min(360px,100%);max-height:100%;display:flex;flex-direction:column;border-radius:16px;overflow:hidden;background:#0b0b0f;color:#f4f4f5;box-shadow:0 24px 64px rgb(0 0 0 / 0.5);font:14px/1.45 system-ui,sans-serif'

let pending: Promise<boolean> | null = null

// "Not now" holds until the visitor asks for something again (allowCheckAgain).
let dismissed = false

// The visitor pressed "Try again" on a list, so its next page is asked for.
let retryAsked = false

/**
 * A list's next page loads by itself near the bottom of the screen. 2026-12-21:
 * that load put this dialog over people who were only scrolling, and on /movies
 * 17 people pressed "Not now" against 10 who passed. It may solve out of sight,
 * and the list offers "Try again" when that is not enough.
 *
 * A TV page asks for its season list the same way. 2026-12-26: a visitor from a
 * search result holds no pass yet, so the check would cover the page they opened.
 * A season they pick waits out of sight too: the URL cannot tell the two apart.
 */
export function loadsByItself(url: string, origin: string): boolean {
  const target = new URL(url, origin)
  if (target.pathname === '/api/season-details') return true
  if (target.pathname !== '/api/filter' && target.pathname !== '/api/popular') {
    return false
  }
  return Number(target.searchParams.get('page') ?? 1) > 1
}

/**
 * The visitor asked: a "Try again" press, or search opened. 2026-11-29: "Not
 * now" used to hold for the whole visit, so 17 people in 9 days pressed "Try
 * again" or searched again and got an instant 403 with no way to pass.
 */
export function allowCheckAgain() {
  dismissed = false
}

/** The same, for a list's "Try again": its next page may now ask on screen. */
export function retryWithCheck() {
  allowCheckAgain()
  retryAsked = true
}

// Who is waiting on the check. A request whose page is gone, or that was
// aborted, no longer needs an answer.
let waiters: Array<{ stillWanted: () => boolean; asked: boolean }> = []

/** Events the card keeps from an open Radix modal (search, a sheet). */
const KEPT_EVENTS = ['pointerdown', 'focusin', 'mousedown', 'touchstart']

/**
 * An open modal dismisses itself on a press outside it and pulls focus back,
 * which closes search under the visitor and takes focus off the check. Its
 * listeners are on `document`: stop the card's own events before they get
 * there, and the `focusout` of a field losing focus to the card. Focus
 * that Tabs off the end of the card goes round to its frame. Returns the undo.
 */
function shieldFromModals(
  wrap: HTMLElement,
  frame: HTMLElement,
  onKeyDown: (event: KeyboardEvent) => void
): () => void {
  for (const type of KEPT_EVENTS) {
    wrap.addEventListener(type, (event) => event.stopPropagation())
  }
  const onFocusOut = (event: FocusEvent) => {
    const to = event.relatedTarget
    if (to instanceof Node && wrap.contains(to)) event.stopPropagation()
  }
  const onFocusIn = (event: FocusEvent) => {
    if (event.target instanceof Node && wrap.contains(event.target)) return
    event.stopPropagation()
    frame.focus()
  }
  window.addEventListener('focusin', onFocusIn, true)
  window.addEventListener('focusout', onFocusOut, true)
  // On window: Radix takes Escape on `document` on the way down.
  window.addEventListener('keydown', onKeyDown, true)
  return () => {
    window.removeEventListener('focusin', onFocusIn, true)
    window.removeEventListener('focusout', onFocusOut, true)
    window.removeEventListener('keydown', onKeyDown, true)
  }
}

/**
 * Solves the challenge in a same-origin frame, so the page never moves.
 *
 * 2026-11-20: 2 of 7 visible hops were abandoned (Back before the solve).
 * 2026-11-22: the hidden frame alone solved for 5 of 15 IPs in a day. The
 * rest timed out and hopped, and BR/MM/NG visitors never came back. So the
 * frame starts hidden and, if it has not landed in SILENT_PASS_TIMEOUT_MS,
 * the SAME frame is shown in place, where a click is possible. The frame is
 * never moved in the DOM (that reloads an iframe); only its wrapper's style
 * changes. One check at a time, shared by every fetch challenged meanwhile.
 */
function solveInPlace(
  report: (o: PassOutcome) => void,
  hiddenMs: number
): Promise<boolean> {
  if (pending) return pending
  const started = Date.now()
  pending = new Promise<boolean>((resolve) => {
    const wrap = document.createElement('div')
    wrap.setAttribute('aria-hidden', 'true')
    wrap.style.cssText = HIDDEN_STYLE
    const card = document.createElement('div')
    card.style.cssText = 'width:100%;height:100%'
    const frame = document.createElement('iframe')
    frame.title = 'Security check'
    frame.tabIndex = -1
    frame.style.cssText =
      'display:block;width:100%;height:300px;min-height:0;border:0'
    card.appendChild(frame)
    wrap.appendChild(card)

    let shown = false
    let unshield = () => {}
    let cameFrom: Element | null = null
    let timer = setTimeout(() => show(), hiddenMs)
    const finish = (ok: boolean, how: PassOutcome['how']) => {
      clearTimeout(timer)
      unshield()
      wrap.remove()
      // Removing the focused frame drops focus on <body>: hand it back.
      if (document.activeElement === document.body) {
        ;(cameFrom as HTMLElement | null)?.focus({ preventScroll: true })
      }
      pending = null
      waiters = []
      report({ how, ok, ms: Date.now() - started })
      resolve(ok)
    }

    // Escape (Back on a TV) is the card's while it is up, not the modal's under
    // it. Heard on the page and inside the frame, which has the keys first.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      finish(false, 'dismissed')
    }

    function show() {
      // Nobody on this page is waiting: do not put a dialog over it.
      const wanted = waiters.filter((waiter) => waiter.stillWanted())
      if (!wanted.some((waiter) => waiter.asked)) {
        finish(false, wanted.length > 0 ? 'unasked' : 'abandoned')
        return
      }
      shown = true
      cameFrom = document.activeElement
      unshield = shieldFromModals(wrap, frame, onKeyDown)
      wrap.removeAttribute('aria-hidden')
      wrap.setAttribute('role', 'dialog')
      wrap.setAttribute('aria-modal', 'true')
      wrap.setAttribute('aria-label', 'Quick security check')
      wrap.style.cssText = SHOWN_STYLE
      card.style.cssText = CARD_STYLE
      frame.tabIndex = 0
      const note = document.createElement('p')
      note.textContent =
        'Quick check before we load this. It keeps Reely free and fast.'
      note.style.cssText = 'margin:0;padding:16px 16px 8px'
      note.id = 'security-check-note'
      wrap.setAttribute('aria-describedby', note.id)
      card.insertBefore(note, frame)
      const later = document.createElement('button')
      later.type = 'button'
      later.textContent = 'Not now'
      later.style.cssText =
        'display:block;width:100%;padding:12px;border:0;border-top:1px solid rgb(255 255 255 / 0.1);background:transparent;color:inherit;font:inherit;cursor:pointer;outline-offset:-5px;border-radius:0 0 16px 16px'
      later.onclick = () => finish(false, 'dismissed')
      card.appendChild(later)
      const reduce = window.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
      ).matches
      card.animate?.(
        reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: 'scale(0.96)' },
              { opacity: 1, transform: 'scale(1)' },
            ],
        { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
      )
      frame.focus?.()
      timer = setTimeout(() => finish(false, 'shown'), SHOWN_CHECK_TIMEOUT_MS)
    }

    frame.onload = () => {
      try {
        if (frame.contentWindow?.location.pathname === SILENT_PASS_LANDING) {
          finish(true, shown ? 'shown' : 'hidden')
          return
        }
        frame.contentWindow?.addEventListener('keydown', onKeyDown, true)
      } catch {
        // Not readable yet: the challenge page is still in charge.
      }
    }
    frame.src = `${CHALLENGE_HOP_PATH}?next=${encodeURIComponent(SILENT_PASS_LANDING)}`
    document.body.appendChild(wrap)
  })
  return pending
}

function hopVisibly(report: (o: PassOutcome) => void) {
  const now = Date.now()
  if (!mayHop(readLastHop(), now)) return
  writeLastHop(now)
  report({ how: 'hop', ok: true, ms: 0 })
  window.location.assign(hopUrl(window.location))
}

/**
 * Wraps window.fetch once, so every caller (api-client, hooks with raw fetch,
 * React Query) gets the pass without knowing about it: a challenged answer is
 * solved in a frame (hidden, then shown) and the request sent again. Only when
 * that fails without the visitor saying "Not now" does the page hop.
 */
export function installChallengeHop(
  report: (o: PassOutcome) => void = () => {}
) {
  const w = window as Window & { __reelyChallengeHop?: boolean }
  if (w.__reelyChallengeHop) return
  w.__reelyChallengeHop = true
  const original = window.fetch.bind(window)
  window.addEventListener('input', () => (lastInputAt = Date.now()), {
    capture: true,
    passive: true,
  })
  const challenged = (res: Response, input: RequestInfo | URL) =>
    isChallengedApi(
      res.status,
      res.headers.get('cf-mitigated'),
      requestUrl(input),
      window.location.origin
    )
  window.fetch = async (input, init) => {
    const res = await original(input, init)
    if (!challenged(res, input) || dismissed) return res
    let abandoned = false
    const hiddenMs = retryAsked ? RETRY_PASS_TIMEOUT_MS : SILENT_PASS_TIMEOUT_MS
    const asked =
      retryAsked || !loadsByItself(requestUrl(input), window.location.origin)
    retryAsked = false
    if (isReplayable(input, init)) {
      const page = window.location.pathname
      const stillWanted = () =>
        window.location.pathname === page && !init?.signal?.aborted
      // A check already running costs the same either way, and needs a waiter.
      if (!pending) await typingPaused(stillWanted)
      // Typed on: the search that replaced this one asks for the check itself.
      if (init?.signal?.aborted || dismissed) return res
      waiters.push({ stillWanted, asked })
      const passed = await solveInPlace((o) => {
        if (o.how === 'dismissed') dismissed = true
        report(o)
      }, hiddenMs)
      abandoned = !passed && !stillWanted()
      if (passed) {
        const retry = await original(input, init)
        if (!challenged(retry, input)) return retry
      }
    }
    // Moving the page for a request nobody waits for would lose their place.
    if (asked && !dismissed && !abandoned) hopVisibly(report)
    return res
  }
}
