import { isChallenged } from '@/scripts/lib/challenge.mjs'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isReplayable,
  type PassOutcome,
  safeReturnPath,
  SHOWN_CHECK_TIMEOUT_MS,
  SILENT_PASS_LANDING,
  SILENT_PASS_TIMEOUT_MS,
} from '@/lib/challenge-hop'

const ORIGIN = 'https://www.reely.space'

const challengedResponse = () =>
  new Response('challenge', {
    status: 403,
    headers: { 'cf-mitigated': 'challenge' },
  })

interface FakeEl {
  tag: string
  src: string
  style: { cssText: string }
  title: string
  tabIndex: number
  type: string
  textContent: string
  attrs: Map<string, string>
  children: FakeEl[]
  onload: (() => void) | null
  onclick: (() => void) | null
  contentWindow: { location: { pathname: string } } | null
  appendChild: (c: FakeEl) => void
  insertBefore: (c: FakeEl) => void
  setAttribute: (k: string, v: string) => void
  removeAttribute: (k: string) => void
  remove: () => void
  focus: () => void
  addEventListener: (type: string, fn: (e: unknown) => void) => void
  listeners: Map<string, (e: unknown) => void>
}

const fakeEl = (tag: string): FakeEl => {
  const el: FakeEl = {
    tag,
    src: '',
    style: { cssText: '' },
    title: '',
    tabIndex: 0,
    type: '',
    textContent: '',
    attrs: new Map(),
    children: [],
    onload: null,
    onclick: null,
    contentWindow: { location: { pathname: '/api/verify' } },
    appendChild: (c) => void el.children.push(c),
    insertBefore: (c) => void el.children.unshift(c),
    setAttribute: (k, v) => void el.attrs.set(k, v),
    removeAttribute: (k) => void el.attrs.delete(k),
    remove: () => {},
    focus: () => {},
    listeners: new Map(),
    addEventListener: (type, fn) => void el.listeners.set(type, fn),
  }
  return el
}

const findAll = (el: FakeEl, tag: string): FakeEl[] => [
  ...(el.tag === tag ? [el] : []),
  ...el.children.flatMap((c) => findAll(c, tag)),
]

// A browser without a DOM: window.fetch, location, sessionStorage and the one
// check the pass mounts. `solvesAt` is when (ms after mounting) the frame lands
// on the static file, i.e. the challenge passed; undefined means never.
function installFakeBrowser({ solvesAt }: { solvesAt?: number }) {
  const frames: FakeEl[] = []
  const wraps: FakeEl[] = []
  const assign = vi.fn()
  const store = new Map<string, string>()
  let passed = false
  const network = vi.fn(async () =>
    passed ? new Response('[]', { status: 200 }) : challengedResponse()
  )
  vi.stubGlobal('window', {
    addEventListener: () => {},
    removeEventListener: () => {},
    fetch: network,
    location: {
      origin: ORIGIN,
      pathname: '/movies',
      search: '',
      hash: '',
      assign,
    },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  })
  vi.stubGlobal('document', {
    createElement: (tag: string) => fakeEl(tag),
    body: {
      appendChild: (wrap: FakeEl) => {
        wraps.push(wrap)
        const [frame] = findAll(wrap, 'iframe')
        frames.push(frame)
        // The challenge page loads first, then (when solved) the landing.
        setTimeout(() => frame.onload?.(), 100)
        if (solvesAt !== undefined) {
          setTimeout(() => {
            passed = true
            frame.contentWindow = {
              location: { pathname: SILENT_PASS_LANDING },
            }
            frame.onload?.()
          }, solvesAt)
        }
      },
    },
  })
  return { frames, wraps, assign, network }
}

const outcomes = () => {
  const seen: PassOutcome[] = []
  return { seen, report: (o: PassOutcome) => void seen.push(o) }
}

describe('the challenge is passed without leaving the page', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('solves in a hidden frame and hands the caller the retried answer', async () => {
    const browser = installFakeBrowser({ solvesAt: 4000 })
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const pending = window.fetch('/api/genres?type=movie')
    await vi.advanceTimersByTimeAsync(5000)
    const res = await pending
    expect(res.status).toBe(200)
    expect(browser.assign).not.toHaveBeenCalled()
    expect(browser.frames).toHaveLength(1)
    expect(browser.frames[0].src).toBe(
      `/api/verify?next=${encodeURIComponent(SILENT_PASS_LANDING)}`
    )
    expect(browser.wraps[0].attrs.get('role')).toBeUndefined()
    expect(seen).toEqual([{ how: 'hidden', ok: true, ms: 4000 }])
  })

  it('shares one frame between requests challenged together', async () => {
    const browser = installFakeBrowser({ solvesAt: 4000 })
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    const both = Promise.all([
      window.fetch('/api/genres'),
      window.fetch('/api/watch-providers'),
    ])
    await vi.advanceTimersByTimeAsync(5000)
    expect((await both).map((r) => r.status)).toEqual([200, 200])
    expect(browser.frames).toHaveLength(1)
  })

  // 2026-11-22: the hidden frame solved for 5 of 15 IPs; the rest hopped away
  // and many never came back. A check that wants a click is now shown in place.
  it('shows a slow check in place, and a click there passes it', async () => {
    const browser = installFakeBrowser({
      solvesAt: SILENT_PASS_TIMEOUT_MS + 5000,
    })
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const pending = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    expect(browser.wraps[0].attrs.get('role')).toBe('dialog')
    expect(browser.frames[0].tabIndex).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    expect((await pending).status).toBe(200)
    expect(browser.assign).not.toHaveBeenCalled()
    expect(seen.map((o) => [o.how, o.ok])).toEqual([['shown', true]])
  })

  it('"Not now" closes the check, never hops, and is not asked again this visit', async () => {
    const browser = installFakeBrowser({})
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const pending = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    const [later] = findAll(browser.wraps[0], 'button')
    later.onclick?.()
    expect((await pending).status).toBe(403)
    expect((await window.fetch('/api/genres')).status).toBe(403)
    expect(browser.frames).toHaveLength(1)
    expect(browser.assign).not.toHaveBeenCalled()
    expect(seen.map((o) => o.how)).toEqual(['dismissed'])
  })

  // 2026-11-29: "Not now" held for the visit, so "Try again" was a dead button.
  it('"Try again" after "Not now" asks for the check again', async () => {
    const browser = installFakeBrowser({})
    const mod = await import('@/lib/challenge-hop')
    mod.installChallengeHop()
    const pending = window.fetch('/api/filter')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    findAll(browser.wraps[0], 'button')[0].onclick?.()
    await pending
    mod.allowCheckAgain()
    void window.fetch('/api/filter')
    await vi.advanceTimersByTimeAsync(1)
    expect(browser.frames).toHaveLength(2)
  })

  // 2026-11-29: the match-night deck's check opened on /disclaimer.
  it('never opens over a page the visitor moved to, and never hops it', async () => {
    const browser = installFakeBrowser({})
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const pending = window.fetch('/api/popular')
    await vi.advanceTimersByTimeAsync(100)
    window.location.pathname = '/disclaimer'
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS)
    expect((await pending).status).toBe(403)
    expect(browser.wraps[0].attrs.get('role')).toBeUndefined()
    expect(browser.assign).not.toHaveBeenCalled()
    expect(seen.map((o) => o.how)).toEqual(['abandoned'])
  })

  // 2026-12-21: page 2 loads by itself, and its check opened over people who
  // were only scrolling: 17 pressed "Not now" on /movies against 10 who passed.
  it('never opens or hops for a list page that loaded by itself', async () => {
    const browser = installFakeBrowser({})
    const { seen, report } = outcomes()
    const mod = await import('@/lib/challenge-hop')
    mod.installChallengeHop(report)
    const pending = window.fetch('/api/filter?mediaType=movie&page=2')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    expect((await pending).status).toBe(403)
    expect(browser.wraps[0].attrs.get('role')).toBeUndefined()
    expect(browser.assign).not.toHaveBeenCalled()
    expect(seen.map((o) => o.how)).toEqual(['unasked'])

    // "Try again" is the visitor asking, so now it may, and soon.
    mod.retryWithCheck()
    void window.fetch('/api/filter?mediaType=movie&page=2')
    await vi.advanceTimersByTimeAsync(mod.RETRY_PASS_TIMEOUT_MS + 100)
    expect(browser.wraps[1].attrs.get('role')).toBe('dialog')
  })

  // 2026-12-26: a TV page asks for its first season as it opens, and a visitor
  // from a search result has no pass yet: the check covered the page they chose.
  it('never opens over a TV page for its season list, until "Try again"', async () => {
    const browser = installFakeBrowser({})
    const mod = await import('@/lib/challenge-hop')
    mod.installChallengeHop()
    const url = '/api/season-details?seasonId=1396&seasonNumber=1'
    const pending = window.fetch(url)
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    expect((await pending).status).toBe(403)
    expect(browser.wraps[0].attrs.get('role')).toBeUndefined()
    expect(browser.assign).not.toHaveBeenCalled()

    mod.retryWithCheck()
    void window.fetch(url)
    await vi.advanceTimersByTimeAsync(mod.RETRY_PASS_TIMEOUT_MS + 100)
    expect(browser.wraps[1].attrs.get('role')).toBe('dialog')
  })

  it('the season list can ask, and never retries a refusal by itself', () => {
    expect(readFileSync('components/series/episodes.tsx', 'utf8')).toMatch(
      /seasonTabId\(selectedSeason\)\)\?\.focus\(\)\s+retryWithCheck\(\)\s+onRetry\(\)/
    )
    // The tab that takes focus must not land under the sticky header.
    expect(readFileSync('components/series/selector.tsx', 'utf8')).toContain(
      'scroll-mt-20'
    )
    // A `retry` here would replace QueryProvider's, which skips every 4xx.
    expect(readFileSync('hooks/use-season-episodes.ts', 'utf8')).not.toMatch(
      /^\s*retry:/m
    )
  })

  it('still opens for page 1 of a filter, which the visitor chose', async () => {
    const browser = installFakeBrowser({})
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    void window.fetch('/api/filter?mediaType=movie&page=1')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    expect(browser.wraps[0].attrs.get('role')).toBe('dialog')
  })

  it('still opens when the new page is waiting on the same check', async () => {
    const browser = installFakeBrowser({})
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    void window.fetch('/api/popular')
    await vi.advanceTimersByTimeAsync(100)
    window.location.pathname = '/tv-shows'
    void window.fetch('/api/filter')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS)
    expect(browser.wraps[0].attrs.get('role')).toBe('dialog')
  })

  // 2026-12-22: the check solves on this page's main thread and froze the
  // search field for up to 6s when it started under somebody's typing.
  it('waits for a pause in typing before it starts', async () => {
    const browser = installFakeBrowser({ solvesAt: 4000 })
    let type = () => {}
    Object.assign(window, {
      addEventListener: (name: string, fn: () => void) => {
        if (name === 'input') type = fn
      },
    })
    const { installChallengeHop, TYPING_QUIET_MS } =
      await import('@/lib/challenge-hop')
    installChallengeHop()
    const first = new AbortController()
    type()
    void window.fetch('/api/search?q=du', { signal: first.signal })
    await vi.advanceTimersByTimeAsync(TYPING_QUIET_MS - 100)
    expect(browser.frames).toHaveLength(0)
    type()
    first.abort()
    const last = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(TYPING_QUIET_MS - 100)
    expect(browser.frames).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(browser.frames).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(4000)
    expect((await last).status).toBe(200)
  })

  it('keeps a running check when the search it serves is retyped', async () => {
    const browser = installFakeBrowser({})
    let type = () => {}
    Object.assign(window, {
      addEventListener: (name: string, fn: () => void) => {
        if (name === 'input') type = fn
      },
    })
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    const first = new AbortController()
    void window.fetch('/api/search?q=du', { signal: first.signal })
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS - 200)
    type()
    first.abort()
    void window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(1500)
    expect(browser.frames).toHaveLength(1)
    expect(browser.wraps[0].attrs.get('role')).toBe('dialog')
  })

  it('drops an aborted search instead of asking for it', async () => {
    const browser = installFakeBrowser({})
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    const controller = new AbortController()
    void window.fetch('/api/search?q=du', { signal: controller.signal })
    await vi.advanceTimersByTimeAsync(100)
    controller.abort()
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS)
    expect(browser.wraps[0].attrs.get('role')).toBeUndefined()
  })

  // Radix sets pointer-events:none on body while search is open, and closes on
  // an outside press: the box could not be ticked, and the press lost search.
  it('stays usable over an open modal', async () => {
    const browser = installFakeBrowser({})
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    void window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    const [wrap] = browser.wraps
    expect(wrap.style.cssText).toContain('pointer-events:auto')
    for (const type of ['pointerdown', 'focusin']) {
      const stopPropagation = vi.fn()
      wrap.listeners.get(type)?.({ stopPropagation })
      expect(stopPropagation).toHaveBeenCalled()
    }
  })

  // 2026-12-23: Back on a TV sends Escape to the open dialog. The card ignored
  // it and stayed up for its whole minute, and closing it left focus on <body>,
  // where a remote cannot see or move it.
  it('closes on Escape before the modal under it hears, and gives focus back', async () => {
    const browser = installFakeBrowser({})
    const onWindow = new Map<string, (e: unknown) => void>()
    Object.assign(window, {
      addEventListener: (type: string, fn: (e: unknown) => void) =>
        void onWindow.set(type, fn),
      removeEventListener: (type: string) => void onWindow.delete(type),
    })
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const field = { focus: vi.fn() }
    Object.assign(document, { activeElement: field })
    const pending = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    // What Chrome does when the element holding focus leaves the page.
    browser.wraps[0].remove = () =>
      void Object.assign(document, { activeElement: document.body })

    const other = {
      key: 'a',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    }
    onWindow.get('keydown')?.(other)
    expect(other.stopPropagation).not.toHaveBeenCalled()

    const escape = { ...other, key: 'Escape', stopPropagation: vi.fn() }
    onWindow.get('keydown')?.(escape)
    expect((await pending).status).toBe(403)
    expect(escape.stopPropagation).toHaveBeenCalled()
    expect(seen.map((o) => o.how)).toEqual(['dismissed'])
    expect(field.focus).toHaveBeenCalled()
    expect(onWindow.has('keydown')).toBe(false)
  })

  it('leaves focus alone when a check nobody saw ends', async () => {
    installFakeBrowser({ solvesAt: 4000 })
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop()
    const field = { focus: vi.fn() }
    Object.assign(document, { activeElement: field })
    const pending = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(5000)
    expect((await pending).status).toBe(200)
    expect(field.focus).not.toHaveBeenCalled()
  })

  it('hops visibly only after the shown check also runs out', async () => {
    const browser = installFakeBrowser({})
    const { seen, report } = outcomes()
    const { installChallengeHop } = await import('@/lib/challenge-hop')
    installChallengeHop(report)
    const pending = window.fetch('/api/search?q=dune')
    await vi.advanceTimersByTimeAsync(SILENT_PASS_TIMEOUT_MS + 100)
    expect(browser.assign).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(SHOWN_CHECK_TIMEOUT_MS)
    expect((await pending).status).toBe(403)
    expect(browser.assign).toHaveBeenCalledWith('/api/verify?next=%2Fmovies')
    expect(seen.map((o) => [o.how, o.ok])).toEqual([
      ['shown', false],
      ['hop', true],
    ])
  })
})

describe('the silent pass target', () => {
  it('lands on a static file that is never challenged', () => {
    expect(safeReturnPath(SILENT_PASS_LANDING)).toBe(SILENT_PASS_LANDING)
    expect(
      isChallenged({ path: SILENT_PASS_LANDING, verifiedBot: false })
    ).toBe(false)
  })

  it('replays only a request it can send again unchanged', () => {
    expect(isReplayable('/api/genres')).toBe(true)
    expect(isReplayable('/api/x', { method: 'POST', body: '{}' })).toBe(true)
    expect(isReplayable('/api/x', { body: new Blob(['x']) })).toBe(false)
    expect(isReplayable(new Request(`${ORIGIN}/api/genres`))).toBe(true)
  })
})
