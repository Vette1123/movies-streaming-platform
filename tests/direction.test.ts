import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DIRECTION_KEY,
  dirFor,
  isRtl,
  readDirection,
  writeDirection,
} from '@/lib/direction'

// The direction a returning visitor gets on first paint comes from these four:
// a wrong `dir` mirrors the whole layout, and a throw here breaks the boot.

const memoryStorage = () => {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

const throwingStorage = () => ({
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
  removeItem: () => {
    throw new Error('SecurityError')
  },
})

const stubBrowser = (storage: object) => {
  const documentElement = { dir: '' }
  vi.stubGlobal('window', {})
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', { documentElement })
  return documentElement
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isRtl and dirFor', () => {
  it.each(['ar', 'he', 'fa', 'ur', 'AR', 'He'])('%s is right-to-left', (l) => {
    expect(isRtl(l)).toBe(true)
    expect(dirFor(l)).toBe('rtl')
  })

  it.each(['en', 'fr', '', null, undefined])('%s is left-to-right', (l) => {
    expect(isRtl(l)).toBe(false)
    expect(dirFor(l)).toBe('ltr')
  })
})

describe('readDirection', () => {
  it('is null on the server, without touching storage', () => {
    const getItem = vi.fn(() => 'rtl')
    vi.stubGlobal('localStorage', { getItem })
    expect(typeof window).toBe('undefined')
    expect(readDirection()).toBeNull()
    expect(getItem).not.toHaveBeenCalled()
  })

  it('is null when nothing is stored', () => {
    stubBrowser(memoryStorage())
    expect(readDirection()).toBeNull()
  })

  it.each(['RTL', 'auto', 'rtl ', '', 'true', '"rtl"'])(
    'is null for a junk stored value %j',
    (junk) => {
      const storage = memoryStorage()
      storage.setItem(DIRECTION_KEY, junk)
      stubBrowser(storage)
      expect(readDirection()).toBeNull()
    }
  )

  it('reads a stored value under its own key', () => {
    const storage = memoryStorage()
    storage.setItem(DIRECTION_KEY, 'rtl')
    stubBrowser(storage)
    expect(readDirection()).toBe('rtl')
    storage.setItem(DIRECTION_KEY, 'ltr')
    expect(readDirection()).toBe('ltr')
  })

  it('is null, not a throw, when storage is blocked', () => {
    stubBrowser(throwingStorage())
    expect(() => readDirection()).not.toThrow()
    expect(readDirection()).toBeNull()
  })
})

describe('writeDirection', () => {
  it.each(['rtl', 'ltr'] as const)(
    'round-trips %s and sets <html dir>',
    (d) => {
      const storage = memoryStorage()
      const html = stubBrowser(storage)
      writeDirection(d)
      expect(storage.getItem(DIRECTION_KEY)).toBe(d)
      expect(html.dir).toBe(d)
      expect(readDirection()).toBe(d)
    }
  )

  it('still sets <html dir> when storage throws', () => {
    const html = stubBrowser(throwingStorage())
    expect(() => writeDirection('rtl')).not.toThrow()
    expect(html.dir).toBe('rtl')
  })

  it('does nothing on the server', () => {
    const setItem = vi.fn()
    const documentElement = { dir: 'ltr' }
    vi.stubGlobal('localStorage', { setItem })
    vi.stubGlobal('document', { documentElement })
    expect(() => writeDirection('rtl')).not.toThrow()
    expect(setItem).not.toHaveBeenCalled()
    expect(documentElement.dir).toBe('ltr')
  })
})
