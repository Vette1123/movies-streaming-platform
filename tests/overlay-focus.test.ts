import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { focusSheetAfterPaint, returnFocusTo } from '@/lib/overlay-focus'

const open = (activeElementInside: boolean) => {
  const focus = vi.fn()
  const querySelector = vi.fn((_selector: string) => ({ focus }))
  const event = {
    preventDefault: vi.fn(),
    currentTarget: {
      contains: () => activeElementInside,
      querySelector,
    } as unknown as EventTarget | null,
  }
  focusSheetAfterPaint(event)
  event.currentTarget = null // what the browser does after dispatch
  // The body fills in after the first frame: the choice is already made.
  querySelector.mockReturnValue({ focus: vi.fn() })
  return { event, focus, querySelector }
}

describe('focus when a sheet opens', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('document', { activeElement: null })
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) =>
      setTimeout(fn, 16)
    )
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('does not move inside the tap, then lands on the first usable button', () => {
    const { event, focus, querySelector } = open(false)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(focus).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(querySelector).toHaveBeenCalledWith('button:not([disabled])')
    expect(focus).toHaveBeenCalledOnce()
  })

  it('leaves focus alone when it is already inside the panel', () => {
    const { focus } = open(true)
    vi.runAllTimers()
    expect(focus).not.toHaveBeenCalled()
  })

  it('is what the shared sheet uses', () => {
    const source = readFileSync('components/ui/sheet.tsx', 'utf8')
    expect(source).toContain('onOpenAutoFocus={focusSheetAfterPaint}')
  })
})

describe('focus when a dialog without a trigger closes', () => {
  it('goes back to the button that opened it', () => {
    const focus = vi.fn()
    const preventDefault = vi.fn()
    returnFocusTo({ focus } as unknown as HTMLElement, { preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  // Focus on the search button after picking a result made Space reopen search.
  it('stays off the search button when a page was picked', () => {
    const source = readFileSync('components/command-menu.tsx', 'utf8')
    expect(source.match(/router\.push\(/g)).toHaveLength(1)
    expect(source).toMatch(/leavingRef\.current = true\s+runCommand/)
    expect(source).toMatch(
      /if \(leavingRef\.current\) event\.preventDefault\(\)/
    )
  })

  // The disclaimer is a page of its own: closing it navigates away.
  it('is handled by every dialog that has no trigger', () => {
    const files = execFileSync('git', ['ls-files', 'components'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter((f) => f.endsWith('.tsx') && !f.includes('disclaimer-modal'))
    const lost = files.filter((f) => {
      const source = readFileSync(f, 'utf8')
      return (
        /<(Command)?Dialog\s/.test(source) &&
        !/<DialogTrigger/.test(source) &&
        !source.includes('onCloseAutoFocus')
      )
    })
    expect(lost).toEqual([])
  })
})
