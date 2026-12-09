import { afterEach, describe, expect, it, vi } from 'vitest'

import { onIdle, onIdleAfterLoad } from '@/lib/idle'

describe('onIdle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns a no-op canceller when window is undefined', () => {
    const callback = vi.fn()
    const cancel = onIdle(callback, 500)

    expect(() => cancel()).not.toThrow()
    expect(callback).not.toHaveBeenCalled()
  })

  it('schedules with requestIdleCallback and cancels with cancelIdleCallback when available', () => {
    const callback = vi.fn()
    let scheduledCb: (() => void) | undefined
    const requestIdleCallback = vi.fn((cb: () => void) => {
      scheduledCb = cb
      return 42
    })
    const cancelIdleCallback = vi.fn()

    vi.stubGlobal('window', {
      requestIdleCallback,
      cancelIdleCallback,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    })

    const cancel = onIdle(callback, 1200)
    expect(requestIdleCallback).toHaveBeenCalledOnce()
    expect(requestIdleCallback).toHaveBeenCalledWith(callback, {
      timeout: 1200,
    })

    cancel()
    expect(cancelIdleCallback).toHaveBeenCalledOnce()
    expect(cancelIdleCallback).toHaveBeenCalledWith(42)

    scheduledCb?.()
    expect(callback).toHaveBeenCalledOnce()
  })

  it('falls back to setTimeout when requestIdleCallback is unavailable and clears it on cancel', () => {
    vi.useFakeTimers()
    const callback = vi.fn()

    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    })

    const cancel = onIdle(callback, 750)
    vi.advanceTimersByTime(500)
    expect(callback).not.toHaveBeenCalled()

    cancel()
    vi.advanceTimersByTime(1000)
    expect(callback).not.toHaveBeenCalled()

    const callback2 = vi.fn()
    onIdle(callback2, 750)
    vi.advanceTimersByTime(749)
    expect(callback2).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(callback2).toHaveBeenCalledOnce()
  })
})

describe('onIdleAfterLoad', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns a no-op canceller when window is undefined', () => {
    const callback = vi.fn()
    const cancel = onIdleAfterLoad(callback, 500)

    expect(() => cancel()).not.toThrow()
    expect(callback).not.toHaveBeenCalled()
  })

  it('schedules immediately via onIdle when document is already complete', () => {
    const callback = vi.fn()
    const requestIdleCallback = vi.fn(() => 7)
    const cancelIdleCallback = vi.fn()
    const addEventListener = vi.fn()

    vi.stubGlobal('document', { readyState: 'complete' })
    vi.stubGlobal('window', {
      requestIdleCallback,
      cancelIdleCallback,
      addEventListener,
      removeEventListener: vi.fn(),
    })

    const cancel = onIdleAfterLoad(callback, 900)
    expect(addEventListener).not.toHaveBeenCalled()
    expect(requestIdleCallback).toHaveBeenCalledWith(callback, { timeout: 900 })

    cancel()
    expect(cancelIdleCallback).toHaveBeenCalledWith(7)
  })

  it('waits for window load before scheduling and removes the listener if cancelled early', () => {
    const callback = vi.fn()
    const listeners = new Map<string, () => void>()
    const addEventListener = vi.fn((event: string, listener: () => void) => {
      listeners.set(event, listener)
    })
    const removeEventListener = vi.fn((event: string, listener: () => void) => {
      if (listeners.get(event) === listener) listeners.delete(event)
    })
    const requestIdleCallback = vi.fn(() => 99)
    const cancelIdleCallback = vi.fn()

    vi.stubGlobal('document', { readyState: 'interactive' })
    vi.stubGlobal('window', {
      addEventListener,
      removeEventListener,
      requestIdleCallback,
      cancelIdleCallback,
    })

    const cancelEarly = onIdleAfterLoad(callback, 600)
    expect(addEventListener).toHaveBeenCalledWith(
      'load',
      expect.any(Function),
      {
        once: true,
      }
    )
    expect(requestIdleCallback).not.toHaveBeenCalled()

    cancelEarly()
    expect(removeEventListener).toHaveBeenCalledWith(
      'load',
      expect.any(Function)
    )
    expect(listeners.has('load')).toBe(false)
    expect(cancelIdleCallback).not.toHaveBeenCalled()

    const cancelAfterLoad = onIdleAfterLoad(callback, 600)
    const loadListener = listeners.get('load')
    expect(loadListener).toBeDefined()
    loadListener?.()
    expect(requestIdleCallback).toHaveBeenCalledWith(callback, { timeout: 600 })

    cancelAfterLoad()
    expect(cancelIdleCallback).toHaveBeenCalledWith(99)
  })
})
