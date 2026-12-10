import { describe, expect, it } from 'vitest'

import { SUBTITLE_LANGUAGES, subtitleLabel } from '@/lib/subtitle-languages'

describe('subtitleLabel', () => {
  it('returns "Off" for undefined, empty string, and "off"', () => {
    expect(subtitleLabel(undefined)).toBe('Off')
    expect(subtitleLabel('')).toBe('Off')
    expect(subtitleLabel('off')).toBe('Off')
  })

  it('returns the localized label for every known subtitle code', () => {
    expect(subtitleLabel('en')).toBe('English')
    expect(subtitleLabel('es')).toBe('Español')
    expect(subtitleLabel('ar')).toBe('العربية')
    expect(subtitleLabel('ja')).toBe('日本語')

    for (const language of SUBTITLE_LANGUAGES) {
      expect(subtitleLabel(language.value)).toBe(language.label)
    }
  })

  it('returns unknown codes as is', () => {
    expect(subtitleLabel('xx')).toBe('xx')
    expect(subtitleLabel('en-US')).toBe('en-US')
    expect(subtitleLabel('EN')).toBe('EN')
  })
})

describe('SUBTITLE_LANGUAGES', () => {
  it('starts with the "off" entry and has unique, non-empty values, labels, and search terms', () => {
    expect(SUBTITLE_LANGUAGES.length).toBeGreaterThan(1)
    expect(SUBTITLE_LANGUAGES[0]).toEqual({
      value: 'off',
      label: 'Off',
      search: 'off none disabled',
    })

    const values = SUBTITLE_LANGUAGES.map((language) => language.value)
    expect(new Set(values).size).toBe(values.length)

    for (const language of SUBTITLE_LANGUAGES) {
      expect(language.value.trim().length).toBeGreaterThan(0)
      expect(language.label.trim().length).toBeGreaterThan(0)
      expect(language.search.trim().length).toBeGreaterThan(0)
    }
  })
})
