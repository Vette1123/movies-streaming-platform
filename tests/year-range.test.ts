import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FIRST_YEAR, isValidYear, yearRange } from '@/lib/year-range'

describe('yearRange', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2031-03-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('runs from the current year down to FIRST_YEAR', () => {
    const years = yearRange()
    expect(years[0]).toBe(2031)
    expect(years[years.length - 1]).toBe(FIRST_YEAR)
    expect(years).toHaveLength(2031 - FIRST_YEAR + 1)
  })

  it('is strictly descending with no repeats', () => {
    const years = yearRange()
    for (let i = 1; i < years.length; i++) {
      expect(years[i]).toBeLessThan(years[i - 1])
    }
    expect(new Set(years).size).toBe(years.length)
  })

  it('follows the clock, not a hardcoded year', () => {
    vi.setSystemTime(new Date('2028-01-01T00:00:00Z'))
    const years = yearRange()
    expect(years[0]).toBe(2028)
    expect(years[years.length - 1]).toBe(FIRST_YEAR)
  })
})

describe('isValidYear', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2031-03-01T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('accepts FIRST_YEAR, a middle year and the current year', () => {
    expect(isValidYear('1990')).toBe(true)
    expect(isValidYear('2000')).toBe(true)
    expect(isValidYear('2031')).toBe(true)
  })

  it('rejects years outside the range', () => {
    expect(isValidYear('1989')).toBe(false)
    expect(isValidYear('2032')).toBe(false)
  })

  it('rejects non-years and malformed strings', () => {
    expect(isValidYear('abc')).toBe(false)
    expect(isValidYear('199')).toBe(false)
    expect(isValidYear('01990')).toBe(false)
    expect(isValidYear('')).toBe(false)
  })
})
