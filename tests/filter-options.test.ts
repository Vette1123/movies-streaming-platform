import { describe, expect, it } from 'vitest'

import {
  CERTIFICATION_COUNTRY,
  DECADES,
  DEFAULT_WATCH_REGION,
  LANGUAGES,
  languageName,
  MIN_YEAR,
  MOVIE_CERTIFICATIONS,
  regionName,
  WATCH_REGIONS,
} from '@/lib/filter-options'

describe('languageName', () => {
  it('returns the display name for every known language code', () => {
    for (const { code, name } of LANGUAGES) {
      expect(languageName(code)).toBe(name)
    }
    expect(languageName('en')).toBe('English')
    expect(languageName('ja')).toBe('Japanese')
  })

  it('upper-cases unknown language codes', () => {
    expect(languageName('xx')).toBe('XX')
    expect(languageName('pt-br')).toBe('PT-BR')
    expect(languageName('')).toBe('')
  })
})

describe('regionName', () => {
  it('returns the display name for every known watch region code', () => {
    for (const { code, name } of WATCH_REGIONS) {
      expect(regionName(code)).toBe(name)
    }
    expect(regionName('US')).toBe('United States')
    expect(regionName('GB')).toBe('United Kingdom')
  })

  it('returns unknown region codes unchanged', () => {
    expect(regionName('zz')).toBe('zz')
    expect(regionName('NZ')).toBe('NZ')
    expect(regionName('')).toBe('')
  })
})

describe('filter option lists', () => {
  it('uses unique codes in LANGUAGES and WATCH_REGIONS', () => {
    const languageCodes = LANGUAGES.map((l) => l.code)
    expect(new Set(languageCodes).size).toBe(languageCodes.length)

    const regionCodes = WATCH_REGIONS.map((r) => r.code)
    expect(new Set(regionCodes).size).toBe(regionCodes.length)
  })

  it('includes DEFAULT_WATCH_REGION in WATCH_REGIONS', () => {
    expect(WATCH_REGIONS.some((r) => r.code === DEFAULT_WATCH_REGION)).toBe(
      true
    )
    expect(regionName(DEFAULT_WATCH_REGION)).toBe('United States')
  })

  it('keeps DECADES ordered newest-to-oldest, non-overlapping, and at or above MIN_YEAR', () => {
    expect(DECADES.length).toBeGreaterThan(0)
    expect(DECADES[DECADES.length - 1].from).toBe(MIN_YEAR)

    for (let i = 0; i < DECADES.length; i++) {
      const bucket = DECADES[i]
      expect(bucket.from).toBeGreaterThanOrEqual(MIN_YEAR)
      expect(bucket.from).toBeLessThanOrEqual(bucket.to)

      if (i > 0) {
        const newer = DECADES[i - 1]
        expect(bucket.to).toBeLessThan(newer.from)
      }
    }
  })

  it('uses unique values in MOVIE_CERTIFICATIONS and sets CERTIFICATION_COUNTRY', () => {
    const values = MOVIE_CERTIFICATIONS.map((c) => c.value)
    expect(new Set(values).size).toBe(values.length)
    expect(CERTIFICATION_COUNTRY).toBe('US')
  })
})
