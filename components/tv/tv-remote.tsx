'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

import { arrivedByHistory, pageKey } from '@/lib/back-restore'
import {
  arrowLeavesField,
  isTextEntry,
  pickSpatialTarget,
  playerCommand,
  type TvPlayerCommand,
  type TvDirection,
  type TvMediaAction,
} from '@/lib/tv-mode'
import { TOGETHER_SOURCE } from '@/lib/watch-together'

declare global {
  interface Window {
    /** Native Android Back button. Returns true when the page handled it. */
    __reelyTvBack?: () => boolean
    /**
     * Native media keys. False means nothing here can be steered, and the app
     * passes the key on to whatever has focus (a third-party player).
     */
    __reelyTvMedia?: (action: TvMediaAction) => boolean
  }
}

const FOCUSABLE_SELECTOR = [
  '.player-stage iframe',
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="link"]',
].join(',')

const ARROW_DIRECTIONS: Record<string, TvDirection | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  // Older Android WebView key names.
  Up: 'up',
  Down: 'down',
  Left: 'left',
  Right: 'right',
}

const DPAD_KEYCODES: Record<number, TvDirection | undefined> = {
  19: 'up',
  20: 'down',
  21: 'left',
  22: 'right',
}

const MEDIA_KEYS: Record<string, TvMediaAction | undefined> = {
  MediaPlayPause: 'toggle',
  MediaPlay: 'play',
  MediaPause: 'pause',
  MediaStop: 'stop',
  MediaTrackNext: 'next',
  MediaTrackPrevious: 'prev',
  MediaFastForward: 'next',
  MediaRewind: 'prev',
}

const isTv = () => document.documentElement.dataset.tv === '1'
const isPlayerOpen = () => document.body.dataset.playerOpen === '1'

/** Native activatable elements handle Enter and Space themselves. */
const NATIVE_ACTIVATABLE = 'a[href], button, input, select, textarea, summary'

function visibleDialogs(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"]'
    )
  ).filter(isVisible)
}

function isVisible(element: HTMLElement): boolean {
  if (element.closest('[inert], [aria-hidden="true"]')) return false
  const rect = element.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return false
  const style = window.getComputedStyle(element)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

/** The player on screen. A hidden stage is the embed waiting for a play press. */
function playerStage(): HTMLElement | null {
  if (!isPlayerOpen()) return null
  return (
    Array.from(document.querySelectorAll<HTMLElement>('.player-stage')).find(
      isVisible
    ) ?? null
  )
}

function playerFrame(): HTMLIFrameElement | null {
  return playerStage()?.querySelector('iframe') ?? null
}

function navigationScope(): ParentNode {
  const dialogs = visibleDialogs()
  if (dialogs.length) return dialogs[dialogs.length - 1]
  return playerStage() ?? document
}

/**
 * A scrollable/tab-focusable wrapper (the hero carousel region) is a landmark
 * for screen readers, not a remote target: focusing it rings the whole screen,
 * swallows OK, and its centre aligns with pagination dots instead of the
 * slide's own buttons. Leave the controls inside it in the candidate list.
 */
function isFocusContainer(element: HTMLElement): boolean {
  const role = element.getAttribute('role')
  if (role !== 'region' && role !== 'group') return false
  return element.querySelector(FOCUSABLE_SELECTOR) !== null
}

function focusablesIn(scope: ParentNode): HTMLElement[] {
  return Array.from(
    scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter(
    (element) =>
      element.tabIndex >= 0 && isVisible(element) && !isFocusContainer(element)
  )
}

function focusTarget(element: HTMLElement): void {
  // `block: 'nearest'` only scrolls when the target is outside the padded
  // viewport, so moving between buttons on one row never recentres the hero.
  // Instant rather than smooth: repeated D-pad presses change the target's
  // rectangle if the page is still animating, and weak TV boxes jank on it.
  element.focus({ preventScroll: true })
  element.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
    behavior: 'auto',
  })
  noteFocus(element)
}

/** Where the remote last was, for when a re-render takes it away. */
let last: {
  element: HTMLElement
  href: string | null
  rect: DOMRect
  page: string
} | null = null

function noteFocus(element: HTMLElement): void {
  last = {
    element,
    href: element.getAttribute('href'),
    rect: element.getBoundingClientRect(),
    page: pageKey(),
  }
}

function nearestTo(rect: DOMRect, elements: HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null
  let bestDistance = Infinity
  for (const element of elements) {
    const at = element.getBoundingClientRect()
    const distance = Math.hypot(at.x - rect.x, at.y - rect.y)
    if (distance < bestDistance) {
      best = element
      bestDistance = distance
    }
  }
  return best
}

/**
 * React replaces what you are standing on more often than it looks: a homepage
 * rail swaps its static cards for the live ones as it nears the viewport
 * (LazyRail), and focus falls to <body>. The remote moves to the replacement,
 * or to whatever is closest to where it was.
 */
function healFocus(): void {
  if (!last || last.element.isConnected) return
  const { href, rect, page } = last
  if (page !== pageKey() || isPlayerOpen()) return
  if (document.activeElement !== document.body) return
  const twins = href ? linksTo(href).filter(isVisible) : []
  const target = nearestTo(
    rect,
    twins.length ? twins : focusablesIn(navigationScope())
  )
  if (target) focusTarget(target)
}

const isOnScreen = (element: HTMLElement) => {
  const rect = element.getBoundingClientRect()
  return (
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  )
}

/**
 * The play button if the page leads with one, then whatever is in front of the
 * viewer: focus must not scroll the page away.
 */
function initialFocus(scope: ParentNode): HTMLElement | null {
  const focusables = focusablesIn(scope)
  if (scope !== document) return focusables[0] ?? null
  const main = document.querySelector('main')
  const inMain = focusables.filter((element) => main?.contains(element))
  const onScreen = inMain.filter(isOnScreen)
  return (
    onScreen.find((element) => element.matches('[data-tv-start]')) ??
    onScreen[0] ??
    inMain[0] ??
    focusables[0] ??
    null
  )
}

const SETTLE_MS = 2500

/**
 * Puts the remote somewhere useful as soon as the page has something to focus.
 * With nothing focused the first press is spent finding out where you are.
 */
function settleFocus(find: () => HTMLElement | null, delay = 0): () => void {
  const deadline = Date.now() + SETTLE_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = () => {
    const active = document.activeElement
    const settled =
      active instanceof HTMLElement &&
      !!active.closest('main') &&
      isVisible(active)
    if (settled) return
    const target = visibleDialogs().length ? null : find()
    if (target) focusTarget(target)
    else if (Date.now() < deadline) timer = setTimeout(attempt, 100)
  }
  if (delay) timer = setTimeout(attempt, delay)
  else attempt()
  return () => clearTimeout(timer)
}

let cameBack = false
let arrivedOnHistory =
  typeof performance !== 'undefined' &&
  typeof document !== 'undefined' &&
  arrivedByHistory()

/** The link each page was left through, so Back returns to it. */
const LEFT_KEY = 'reely:tv-left'
interface LeftLink {
  href: string
  /** Which one: the same title can sit in the hero and in two rails. */
  nth: number
}

const linksTo = (href: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('a[href]')).filter(
    (link) => link.getAttribute('href') === href
  )

function leftLinks(): Record<string, LeftLink> {
  try {
    return JSON.parse(sessionStorage.getItem(LEFT_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function rememberLink(event: MouseEvent): void {
  const link =
    event.target instanceof Element && event.target.closest('a[href]')
  const href = link && link.getAttribute('href')
  if (!href) return
  const nth = linksTo(href).indexOf(link as HTMLElement)
  try {
    sessionStorage.setItem(
      LEFT_KEY,
      JSON.stringify({ ...leftLinks(), [pageKey()]: { href, nth } })
    )
  } catch {
    // Storage full or blocked: Back starts at the top of the page.
  }
}

/**
 * The app has one window and refuses a second, which is how embeds open their
 * adverts. The site's own new-tab links go through this one instead: an address
 * off the site is handed to the TV's browser (`openExternal` in the app).
 */
function openHere(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return
  const link = event.target.closest<HTMLAnchorElement>('a[target="_blank"]')
  if (link) link.target = '_self'
}

/** Rails fill in after the page does, so the link gets a while to turn up. */
function findLeftLink(): () => HTMLElement | null {
  const left = leftLinks()[pageKey()]
  const giveUpAt = Date.now() + SETTLE_MS - 500
  return () => {
    const link = left && linksTo(left.href)[left.nth]
    if (link && isVisible(link)) return link
    if (left && Date.now() < giveUpAt) return null
    return initialFocus(document)
  }
}

function moveFocus(direction: TvDirection): boolean {
  const scope = navigationScope()
  const candidates = focusablesIn(scope)
  if (!candidates.length) return false

  const current = document.activeElement
  const currentIndex =
    current instanceof HTMLElement ? candidates.indexOf(current) : -1

  if (currentIndex < 0) {
    const target = initialFocus(scope)
    if (!target) return false
    focusTarget(target)
    return true
  }

  const rects = candidates.map((element) => element.getBoundingClientRect())
  const nextIndex = pickSpatialTarget(rects[currentIndex], rects, direction)
  if (nextIndex < 0) return false
  focusTarget(candidates[nextIndex])
  return true
}

/**
 * Triggers the topmost dialog's own Escape handling. Radix listens on the
 * document in the bubble phase, so a synthetic Escape on the open dialog
 * follows exactly the path a keyboard press does.
 */
function closeTopDialog(): boolean {
  const dialogs = visibleDialogs()
  if (!dialogs.length) return false
  const top = dialogs[dialogs.length - 1]
  top.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true,
    })
  )
  return true
}

/**
 * Android's Back button, and Escape. False leaves it to the caller: the app
 * steps through its own history and closes on the first page, which it could
 * never do while this answered for `history.back()` as well.
 */
function handleBack(): boolean {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {})
    return true
  }
  if (closeTopDialog()) return true
  if (isPlayerOpen()) {
    // One press reaches the server switcher above the picture, which nothing
    // inside a cross-origin frame can; the next one closes the player.
    const bar = focusablesIn(playerStage() ?? document.createDocumentFragment())
    const active = document.activeElement
    const first = bar.find((element) => element.tagName !== 'IFRAME')
    if (
      first &&
      !bar.some((element) => element === active && element !== playerFrame())
    ) {
      focusTarget(first)
      return true
    }
    window.dispatchEvent(new Event('reely:tv-close-player'))
    return true
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && isTextEntry(active)) {
    active.blur()
    return true
  }
  return false
}

/** The house player's last report, and the window it came from. */
let houseTick: {
  source: MessageEventSource | null
  origin: string
  t: number
  playing: boolean
  at: number
} | null = null

/** ReelyPlayer owns this contract; only its position is read here. */
function onPlayerMessage(event: MessageEvent): void {
  const data = event.data as {
    source?: string
    kind?: string
    t?: number
    playing?: boolean
  } | null
  if (data?.source !== 'reely-player' || data.kind !== 'time') return
  if (event.source !== playerFrame()?.contentWindow) return
  houseTick = {
    source: event.source,
    origin: event.origin,
    t: Number(data.t) || 0,
    playing: data.playing === true,
    at: performance.now(),
  }
}

function playingAfter(kind: TvPlayerCommand['kind'], was: boolean): boolean {
  if (kind === 'toggle') return !was
  return kind === 'seek' ? was : kind === 'play'
}

/** Steers the house player through the messages Watch Together already uses. */
function steerPlayer(action: TvMediaAction): boolean {
  if (action === 'stop') {
    window.dispatchEvent(new Event('reely:tv-close-player'))
    return true
  }
  const frame = playerFrame()?.contentWindow
  if (!frame || !houseTick || houseTick.source !== frame) return false
  const now = performance.now()
  const command = playerCommand(action, {
    ...houseTick,
    age: now - houseTick.at,
  })
  frame.postMessage({ source: TOGETHER_SOURCE, ...command }, houseTick.origin)
  // The next report is up to two seconds away, and a second skip must count
  // from where this press left the film.
  const playing = playingAfter(command.kind, houseTick.playing)
  const elapsed = houseTick.playing ? (now - houseTick.at) / 1000 : 0
  houseTick = {
    ...houseTick,
    playing,
    t: command.t ?? houseTick.t + elapsed,
    at: now,
  }
  return true
}

function isMediaElement(element: HTMLMediaElement): boolean {
  return (
    element.isConnected &&
    (element.offsetWidth > 0 || element.offsetHeight > 0 || !element.paused)
  )
}

function handleMedia(action: TvMediaAction): boolean {
  if (isPlayerOpen()) return steerPlayer(action)
  const media = Array.from(
    document.querySelectorAll<HTMLMediaElement>('video, audio')
  ).filter(isMediaElement)
  if (!media.length) return false

  const active =
    media.find((element) => !element.paused && !element.muted) ??
    media.find((element) => !element.paused) ??
    media[0]

  if (action === 'toggle') {
    if (active.paused) {
      active.play().catch(() => {})
    } else {
      active.pause()
    }
  } else if (action === 'play') {
    active.play().catch(() => {})
  } else if (action === 'pause') {
    for (const element of media) element.pause()
  } else if (action === 'stop') {
    for (const element of media) {
      element.pause()
      element.currentTime = 0
    }
  } else if (action === 'next') {
    active.currentTime = Math.min(
      Number.isFinite(active.duration) ? active.duration : Infinity,
      active.currentTime + 10
    )
  } else {
    active.currentTime = Math.max(0, active.currentTime - 10)
  }
  return true
}

function isActivateKey(event: KeyboardEvent): boolean {
  return (
    event.key === 'Enter' ||
    event.key === ' ' ||
    event.key === 'Select' ||
    event.keyCode === 23 ||
    event.keyCode === 66
  )
}

function activateFocused(event: KeyboardEvent): boolean {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) {
    return false
  }
  // Native controls synthesize their own click on Enter/Space.
  if (active.matches(NATIVE_ACTIVATABLE)) return false
  if (!active.matches('[role="button"], [role="link"]')) return false
  if (event.repeat) {
    event.preventDefault()
    return true
  }
  active.click()
  event.preventDefault()
  return true
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return
  if (event.ctrlKey || event.metaKey || event.altKey) return

  if (event.key === 'Escape') {
    // An open dialog hears Escape itself.
    if (visibleDialogs().length) return
    if (!handleBack()) window.history.back()
    event.preventDefault()
    return
  }

  const mediaKey = MEDIA_KEYS[event.key]
  if (mediaKey) {
    if (handleMedia(mediaKey)) event.preventDefault()
    return
  }

  if (document.fullscreenElement) return
  const active = document.activeElement
  const field = active instanceof HTMLElement && isTextEntry(active) && active
  const direction = ARROW_DIRECTIONS[event.key] ?? DPAD_KEYCODES[event.keyCode]
  if (direction) {
    if (field && !arrowLeavesField(field, direction)) return
    if (moveFocus(direction)) event.preventDefault()
    return
  }

  if (field || !isActivateKey(event) || activateFocused(event)) return
  const scope = navigationScope()
  if (active instanceof HTMLElement && focusablesIn(scope).includes(active)) {
    return
  }
  const target = initialFocus(scope)
  if (!target) return
  focusTarget(target)
  event.preventDefault()
}

/** The remote belongs to the picture once there is one, new servers included. */
function onFrameLoad(event: Event): void {
  if (visibleDialogs().length) return
  if (event.target === playerFrame()) (event.target as HTMLElement).focus()
}

/**
 * Remote-first navigation for TV mode. Mounted once in the root layout and
 * inert everywhere else (`html[data-tv]` is set by TV_BOOT_SCRIPT).
 *
 * Open dialogs scope the arrows to themselves, and so does the player: its
 * frame takes the keys while it has focus, and Back brings them out to the bar
 * above it. Native Android keys use the window hooks installed here.
 */
export function TvRemote() {
  const pathname = usePathname()

  useEffect(() => {
    if (!isTv()) return
    // Read once per navigation: a link press starts the next page at its top.
    const returning = cameBack || arrivedOnHistory
    cameBack = false
    arrivedOnHistory = false
    return settleFocus(
      returning ? findLeftLink() : () => initialFocus(document)
    )
  }, [pathname])

  useEffect(() => {
    if (!isTv()) return
    let stopSettling = () => {}
    const onPopState = () => {
      cameBack = true
    }
    const player = new MutationObserver(() => {
      stopSettling()
      if (isPlayerOpen()) return
      houseTick = null
      // The hero remounts its buttons, and the hidden embed frame grabs focus
      // on its way in (React autofocuses it), so look once both are done.
      stopSettling = settleFocus(() => initialFocus(document), 150)
    })
    player.observe(document.body, {
      attributeFilter: ['data-player-open'],
    })

    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) noteFocus(event.target)
    }
    const rerender = new MutationObserver(healFocus)
    rerender.observe(document.body, { childList: true, subtree: true })

    document.addEventListener('focusin', onFocusIn)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('message', onPlayerMessage)
    window.addEventListener('popstate', onPopState)
    document.addEventListener('click', rememberLink, true)
    document.addEventListener('click', openHere, true)
    const openWindow = window.open
    window.open = (url) => {
      if (url) window.location.assign(url)
      return null
    }
    // `load` does not bubble; an iframe's is only seen on the way down.
    document.addEventListener('load', onFrameLoad, true)
    window.__reelyTvBack = handleBack
    window.__reelyTvMedia = handleMedia

    return () => {
      stopSettling()
      player.disconnect()
      rerender.disconnect()
      document.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('message', onPlayerMessage)
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('click', rememberLink, true)
      document.removeEventListener('click', openHere, true)
      window.open = openWindow
      document.removeEventListener('load', onFrameLoad, true)
      delete window.__reelyTvBack
      delete window.__reelyTvMedia
    }
  }, [])

  return null
}
