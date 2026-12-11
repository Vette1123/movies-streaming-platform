import { describe, expect, it } from 'vitest'

import { pickLogoPath, type TMDBLogo } from '@/lib/logos'

function logo(overrides: Partial<TMDBLogo> = {}): TMDBLogo {
  return {
    file_path: '/logo.png',
    iso_639_1: 'en',
    vote_count: 1,
    vote_average: 5,
    width: 500,
    height: 200,
    aspect_ratio: 2.5,
    ...overrides,
  }
}

describe('pickLogoPath', () => {
  it('ignores SVG logos and keeps raster ones', () => {
    const logos = [
      logo({ file_path: '/logo.svg', vote_count: 100 }),
      logo({ file_path: '/logo.png', vote_count: 1 }),
    ]
    expect(pickLogoPath(logos)).toBe('/logo.png')
  })

  it('keeps .png, .jpg and .jpeg in any case', () => {
    expect(pickLogoPath([logo({ file_path: '/a.PNG' })])).toBe('/a.PNG')
    expect(pickLogoPath([logo({ file_path: '/a.jpg' })])).toBe('/a.jpg')
    expect(pickLogoPath([logo({ file_path: '/a.JPEG' })])).toBe('/a.JPEG')
    expect(pickLogoPath([logo({ file_path: '/a.Jpg' })])).toBe('/a.Jpg')
  })

  it('returns undefined when there are no raster logos', () => {
    expect(pickLogoPath([logo({ file_path: '/logo.svg' })])).toBeUndefined()
    expect(pickLogoPath([])).toBeUndefined()
    expect(pickLogoPath()).toBeUndefined()
    expect(pickLogoPath(undefined)).toBeUndefined()
  })

  it('prefers English logos over higher-voted non-English ones', () => {
    const logos = [
      logo({ file_path: '/fr.png', iso_639_1: 'fr', vote_count: 100 }),
      logo({ file_path: '/en.png', iso_639_1: 'en', vote_count: 1 }),
      logo({ file_path: '/none.png', iso_639_1: null, vote_count: 50 }),
    ]
    expect(pickLogoPath(logos)).toBe('/en.png')
  })

  it('falls back to other languages when there is no English logo', () => {
    const logos = [
      logo({ file_path: '/fr.png', iso_639_1: 'fr', vote_count: 3 }),
      logo({ file_path: '/de.png', iso_639_1: 'de', vote_count: 10 }),
    ]
    expect(pickLogoPath(logos)).toBe('/de.png')
  })

  it('ranks by vote_count first', () => {
    const logos = [
      logo({ file_path: '/low.png', vote_count: 2, vote_average: 9 }),
      logo({ file_path: '/high.png', vote_count: 20, vote_average: 4 }),
    ]
    expect(pickLogoPath(logos)).toBe('/high.png')
  })

  it('breaks vote_count ties on vote_average', () => {
    const logos = [
      logo({ file_path: '/worse.png', vote_count: 10, vote_average: 6 }),
      logo({ file_path: '/better.png', vote_count: 10, vote_average: 8 }),
    ]
    expect(pickLogoPath(logos)).toBe('/better.png')
  })
})
