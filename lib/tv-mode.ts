/**
 * TV mode: what turns the website into a remote-first 10-foot UI.
 *
 * The Android shell adds `ReelyTV/1.0` to its user agent and loads `/?tv=1`.
 * That query is remembered in localStorage so Next.js client-side navigation
 * keeps TV mode once the param drops off the URL. `?tv=0` turns it back off.
 *
 * The helpers below are pure so the spatial-navigation rules can be tested
 * without a DOM. The component that reads layout rectangles lives in
 * components/tv/tv-remote.tsx.
 */

export const TV_MODE_STORAGE_KEY = 'reely_tv'
export const TV_APK_PATH = '/tv/reely-tv.apk'

/** Blocking <script> in <head>: sets html[data-tv] before the first paint. */
export const TV_BOOT_SCRIPT = `try{var d=document.documentElement.dataset,k='reely_tv',h=location.search;if(/[?&]tv=1(?:&|$)/.test(h)){try{localStorage.setItem(k,'1')}catch(e){}d.tv='1'}else if(/[?&]tv=0(?:&|$)/.test(h)){try{localStorage.removeItem(k)}catch(e){}delete d.tv}else{var s='';try{s=localStorage.getItem(k)||''}catch(e){}if(s==='1'||navigator.userAgent.indexOf('ReelyTV/')>-1)d.tv='1'}}catch(e){}`

export type TvDirection = 'up' | 'down' | 'left' | 'right'

/** The names MainActivity.java sends; `next`/`prev` jump 10 seconds. */
export type TvMediaAction =
  | 'toggle'
  | 'play'
  | 'pause'
  | 'stop'
  | 'next'
  | 'prev'

export interface TvRect {
  left: number
  top: number
  right: number
  bottom: number
}

const CENTER_EPSILON = 1

/**
 * Picks the next focusable rectangle in a direction, by geometry.
 *
 * Candidates whose centre is not strictly in that direction are ignored, so
 * pressing Right never jumps to something left of the current focus even if
 * it is much closer. Score is the gap along the travel axis plus twice the
 * alignment error on the other axis: a card directly beside the current one
 * beats a nearby card on the next row.
 *
 * Returns the candidate's index, or -1 when nothing lies that way.
 */
export function pickSpatialTarget(
  from: TvRect,
  candidates: readonly TvRect[],
  direction: TvDirection
): number {
  const fromX = (from.left + from.right) / 2
  const fromY = (from.top + from.bottom) / 2
  let best = -1
  let bestScore = Infinity

  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]
    const x = (candidate.left + candidate.right) / 2
    const y = (candidate.top + candidate.bottom) / 2
    let primary: number
    let perpendicular: number

    if (direction === 'right') {
      if (x <= fromX + CENTER_EPSILON) continue
      primary = Math.max(0, candidate.left - from.right)
      perpendicular = Math.abs(y - fromY)
    } else if (direction === 'left') {
      if (x >= fromX - CENTER_EPSILON) continue
      primary = Math.max(0, from.left - candidate.right)
      perpendicular = Math.abs(y - fromY)
    } else if (direction === 'down') {
      if (y <= fromY + CENTER_EPSILON) continue
      primary = Math.max(0, candidate.top - from.bottom)
      perpendicular = Math.abs(x - fromX)
    } else {
      if (y >= fromY - CENTER_EPSILON) continue
      primary = Math.max(0, from.top - candidate.bottom)
      perpendicular = Math.abs(x - fromX)
    }

    const score = primary + perpendicular * 2
    if (score < bestScore) {
      bestScore = score
      best = index
    }
  }

  return best
}

/** Input types where arrow keys belong to the field, not to spatial nav. */
const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
])

/** Single-line fields with nothing for Up and Down to do. */
const SINGLE_LINE_TYPES = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
])

export interface TvTypingTarget {
  tagName?: string
  type?: string
  isContentEditable?: boolean
}

/**
 * Whether this arrow leaves the field instead of moving its caret. Without it
 * a search box is a trap: the only way out was Back.
 */
export function arrowLeavesField(
  target: TvTypingTarget,
  direction: TvDirection
): boolean {
  if (direction === 'left' || direction === 'right') return false
  if (target.isContentEditable) return false
  if (target.tagName?.toUpperCase() !== 'INPUT') return false
  return SINGLE_LINE_TYPES.has((target.type || 'text').toLowerCase())
}

/** Where the house player last said it was. It reports every two seconds. */
export interface TvPlayerTick {
  t: number
  playing: boolean
  /** How long ago it said so, in ms. */
  age: number
}

export interface TvPlayerCommand {
  kind: 'play' | 'pause' | 'toggle' | 'seek'
  t?: number
}

const SKIP_SECONDS = 10

/**
 * What a media key asks of the house player, in its own message protocol. The
 * player settles a toggle: its reports say "not playing" while it buffers.
 */
export function playerCommand(
  action: Exclude<TvMediaAction, 'stop'>,
  tick: TvPlayerTick
): TvPlayerCommand {
  if (action !== 'next' && action !== 'prev') return { kind: action }
  const at = tick.t + (tick.playing ? tick.age / 1000 : 0)
  const step = action === 'next' ? SKIP_SECONDS : -SKIP_SECONDS
  return { kind: 'seek', t: Math.max(0, at + step) }
}

/**
 * Whether arrow keys and Enter inside this element must be left alone:
 * the on-screen keyboard owns them, and Back only closes the keyboard first.
 */
export function isTextEntry(
  target: TvTypingTarget | null | undefined
): boolean {
  if (!target) return false
  if (target.isContentEditable) return true
  const tag = target.tagName?.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag !== 'INPUT') return false
  return TEXT_INPUT_TYPES.has((target.type || 'text').toLowerCase())
}
