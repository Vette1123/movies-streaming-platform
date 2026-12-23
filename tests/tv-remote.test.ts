import { describe, expect, it } from 'vitest'

import {
  arrowLeavesField,
  isTextEntry,
  pickSpatialTarget,
  playerCommand,
  TV_APK_PATH,
  TV_BOOT_SCRIPT,
  TV_MODE_STORAGE_KEY,
  type TvRect,
} from '@/lib/tv-mode'

function boot(options: {
  search?: string
  stored?: Record<string, string>
  userAgent?: string
}) {
  const dataset: Record<string, string> = {}
  const stored = { ...options.stored }
  const localStorage = {
    getItem: (key: string) => (key in stored ? stored[key] : null),
    setItem: (key: string, value: string) => {
      stored[key] = String(value)
    },
    removeItem: (key: string) => {
      delete stored[key]
    },
  }
  const run = new Function(
    'document',
    'localStorage',
    'location',
    'navigator',
    TV_BOOT_SCRIPT
  )
  run(
    { documentElement: { dataset } },
    localStorage,
    { search: options.search ?? '' },
    { userAgent: options.userAgent ?? '' }
  )
  return { dataset, stored }
}

describe('the TV mode boot script', () => {
  it('turns TV mode on from the query and remembers it', () => {
    const result = boot({ search: '?tv=1' })
    expect(result.dataset.tv).toBe('1')
    expect(result.stored[TV_MODE_STORAGE_KEY]).toBe('1')
  })

  it('turns TV mode off from the query and forgets it', () => {
    const result = boot({
      search: '?tv=0',
      stored: { [TV_MODE_STORAGE_KEY]: '1' },
      userAgent: 'ReelyTV/1.0',
    })
    expect(result.dataset.tv).toBeUndefined()
    expect(result.stored[TV_MODE_STORAGE_KEY]).toBeUndefined()
  })

  it('restores TV mode on a later navigation from storage', () => {
    const result = boot({
      search: '?page=2',
      stored: { [TV_MODE_STORAGE_KEY]: '1' },
    })
    expect(result.dataset.tv).toBe('1')
  })

  it('restores TV mode for the native app user agent', () => {
    const result = boot({
      search: '?tv=1&x=1',
      userAgent: 'Mozilla/5.0 (Linux; Android 12) ReelyTV/1.0',
    })
    expect(result.dataset.tv).toBe('1')
  })

  it('does not treat a longer value as the query flag', () => {
    const result = boot({ search: '?tv=10' })
    expect(result.dataset.tv).toBeUndefined()
  })

  it('stays dark on an ordinary desktop visit', () => {
    const result = boot({ search: '', userAgent: 'Mozilla/5.0 Chrome/130' })
    expect(result.dataset.tv).toBeUndefined()
  })

  it('exposes the APK path', () => {
    expect(TV_APK_PATH).toBe('/tv/reely-tv.apk')
  })
})

const rect = (
  left: number,
  top: number,
  right: number,
  bottom: number
): TvRect => ({
  left,
  top,
  right,
  bottom,
})

describe('spatial navigation', () => {
  const from = rect(0, 0, 100, 100)

  it('moves right to the nearest aligned card', () => {
    const candidates = [
      from,
      rect(400, 0, 500, 100),
      rect(110, 0, 210, 100),
      rect(-200, 0, -100, 100),
    ]
    expect(pickSpatialTarget(from, candidates, 'right')).toBe(2)
  })

  it('prefers the aligned card over a nearer but off-axis one', () => {
    const candidates = [from, rect(200, 0, 300, 100), rect(120, 130, 220, 230)]
    expect(pickSpatialTarget(from, candidates, 'right')).toBe(1)
  })

  it('moves left, up and down', () => {
    const candidates = [
      from,
      rect(-120, 0, -20, 100),
      rect(0, -120, 100, -20),
      rect(0, 120, 100, 220),
    ]
    expect(pickSpatialTarget(from, candidates, 'left')).toBe(1)
    expect(pickSpatialTarget(from, candidates, 'up')).toBe(2)
    expect(pickSpatialTarget(from, candidates, 'down')).toBe(3)
  })

  it('returns -1 when nothing lies that way', () => {
    const candidates = [
      from,
      rect(-200, 0, -100, 100),
      rect(0, -200, 100, -100),
    ]
    expect(pickSpatialTarget(from, candidates, 'right')).toBe(-1)
    expect(pickSpatialTarget(from, candidates, 'down')).toBe(-1)
  })
})

describe('text entry detection', () => {
  it('keeps arrow keys for editable fields', () => {
    expect(isTextEntry({ tagName: 'input', type: 'text' })).toBe(true)
    expect(isTextEntry({ tagName: 'input', type: 'search' })).toBe(true)
    expect(isTextEntry({ tagName: 'input' })).toBe(true)
    expect(isTextEntry({ tagName: 'textarea' })).toBe(true)
    expect(isTextEntry({ tagName: 'select' })).toBe(true)
    expect(isTextEntry({ tagName: 'div', isContentEditable: true })).toBe(true)
  })

  it('lets the remote move away from buttons and checkboxes', () => {
    expect(isTextEntry({ tagName: 'input', type: 'checkbox' })).toBe(false)
    expect(isTextEntry({ tagName: 'button' })).toBe(false)
    expect(isTextEntry({ tagName: 'div' })).toBe(false)
    expect(isTextEntry(null)).toBe(false)
  })
})

describe('leaving a text field', () => {
  it('lets Up and Down out of a search box, not Left and Right', () => {
    const search = { tagName: 'INPUT', type: 'search' }
    expect(arrowLeavesField(search, 'down')).toBe(true)
    expect(arrowLeavesField(search, 'up')).toBe(true)
    expect(arrowLeavesField(search, 'left')).toBe(false)
    expect(arrowLeavesField({ tagName: 'INPUT' }, 'down')).toBe(true)
  })

  it('leaves Up and Down to fields that use them', () => {
    expect(arrowLeavesField({ tagName: 'TEXTAREA' }, 'down')).toBe(false)
    expect(arrowLeavesField({ tagName: 'SELECT' }, 'down')).toBe(false)
    expect(arrowLeavesField({ tagName: 'INPUT', type: 'number' }, 'down')).toBe(
      false
    )
    expect(
      arrowLeavesField({ tagName: 'DIV', isContentEditable: true }, 'down')
    ).toBe(false)
  })
})

describe('media keys on the house player', () => {
  const tick = { t: 100, playing: true, age: 1500 }

  it('leaves play or pause to the player, which reports a dry stream as stopped', () => {
    expect(playerCommand('toggle', tick)).toEqual({ kind: 'toggle' })
    expect(playerCommand('toggle', { ...tick, playing: false })).toEqual({
      kind: 'toggle',
    })
  })

  it('counts the time since the last report when it seeks', () => {
    expect(playerCommand('next', tick)).toEqual({ kind: 'seek', t: 111.5 })
    expect(playerCommand('next', { ...tick, playing: false })).toEqual({
      kind: 'seek',
      t: 110,
    })
  })

  it('never seeks before the start', () => {
    expect(playerCommand('prev', { ...tick, t: 3 })).toEqual({
      kind: 'seek',
      t: 0,
    })
  })
})
