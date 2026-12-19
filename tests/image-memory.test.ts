import { beforeEach, describe, expect, it, vi } from 'vitest'

import { heroCopyEnters } from '@/lib/hero-title'
import {
  forgetShownImages,
  imageBytes,
  imageShown,
  instantImageProps,
  MAX_SHOWN_BYTES,
  MAX_SHOWN_IMAGES,
  rememberImage,
} from '@/lib/image-memory'
import {
  RAIL_ENTRANCE_COUNT,
  RAIL_WIDE_POSTER_COUNT,
  staticRailCard,
} from '@/lib/rail-scroll'

const picture = (currentSrc: string, width = 0, height = 0) =>
  ({
    currentSrc,
    src: currentSrc,
    naturalWidth: width,
    naturalHeight: height,
  }) as HTMLImageElement

describe('pictures already shown', () => {
  const held: { src: string }[] = []

  beforeEach(() => {
    forgetShownImages()
    held.length = 0
    vi.stubGlobal(
      'Image',
      class {
        set src(value: string) {
          held.push({ src: value })
        }
      }
    )
  })

  it('knows a picture once it has been shown', () => {
    expect(imageShown('a')).toBe(false)
    rememberImage('a', picture('a-480'))
    expect(imageShown('a')).toBe(true)
  })

  it('holds the variant the browser picked, not the prop', () => {
    rememberImage('a', picture('a-480'))
    expect(held).toEqual([{ src: 'a-480' }])
  })

  it('holds a picture once', () => {
    rememberImage('a', picture('a-480'))
    rememberImage('a', picture('a-480'))
    expect(held).toHaveLength(1)
  })

  it('drops the picture left unused longest past the cap', () => {
    for (let i = 0; i < MAX_SHOWN_IMAGES; i++) {
      rememberImage(`p${i}`, picture(`p${i}`))
    }
    rememberImage('p0', picture('p0'))
    rememberImage('new', picture('new'))
    expect(imageShown('p0')).toBe(true)
    expect(imageShown('p1')).toBe(false)
    expect(imageShown('new')).toBe(true)
  })

  it('estimates decoded bytes from the picture the browser loaded', () => {
    expect(imageBytes(500, 750)).toBe(1_500_000)
    expect(imageBytes(0, 750)).toBe(0)
    expect(imageBytes(500, 0)).toBe(0)
  })

  it('keeps a huge poster out of the byte budget even under the count cap', () => {
    // 1000x1000 RGBA = 4MB decoded. Only 16 fit in 64MB, far below the 300 cap.
    const big = 4_000_000
    const perBudget = Math.floor(MAX_SHOWN_BYTES / big)
    expect(perBudget).toBeLessThan(MAX_SHOWN_IMAGES)
    for (let i = 0; i < perBudget; i++) {
      rememberImage(`big${i}`, picture(`big${i}`, 1000, 1000))
    }
    rememberImage('big-new', picture('big-new', 1000, 1000))
    expect(imageShown('big0')).toBe(false)
    expect(imageShown('big1')).toBe(true)
    expect(imageShown('big-new')).toBe(true)
  })

  it('re-touches a picture instead of charging its bytes twice', () => {
    const big = 4_000_000
    const perBudget = Math.floor(MAX_SHOWN_BYTES / big)
    for (let i = 0; i < perBudget; i++) {
      rememberImage(`big${i}`, picture(`big${i}`, 1000, 1000))
    }
    rememberImage('big0', picture('big0', 1000, 1000))
    rememberImage('big-next', picture('big-next', 1000, 1000))
    expect(imageShown('big0')).toBe(true)
    expect(imageShown('big1')).toBe(false)
  })

  it('starts the byte budget fresh after forgetting', () => {
    rememberImage('huge', picture('huge', 4000, 4000))
    forgetShownImages()
    rememberImage('small', picture('small', 100, 100))
    expect(imageShown('small')).toBe(true)
    expect(imageShown('huge')).toBe(false)
  })

  it('ignores a statically imported image', () => {
    expect(imageShown({ src: 'a', height: 1, width: 1 })).toBe(false)
  })

  it('paints a shown picture with its frame, whatever the caller asked', () => {
    expect(instantImageProps(true)).toEqual({
      loading: 'eager',
      decoding: 'sync',
    })
    expect(instantImageProps(false)).toEqual({})
  })
})

describe('a page rebuilt by Back', () => {
  it('keeps the static rail entrance on a first visit only', () => {
    expect(staticRailCard(0, false).entrance).toBe(true)
    expect(staticRailCard(0, true).entrance).toBe(false)
  })

  it('ships posters for every card a 2xl screen shows, not just six', () => {
    expect(staticRailCard(0, false).widePoster).toBe(false)
    expect(staticRailCard(RAIL_ENTRANCE_COUNT, false).widePoster).toBe(true)
    expect(staticRailCard(RAIL_WIDE_POSTER_COUNT - 1, false).widePoster).toBe(
      true
    )
    expect(staticRailCard(RAIL_WIDE_POSTER_COUNT, false).widePoster).toBe(false)
    expect(staticRailCard(RAIL_ENTRANCE_COUNT, true).widePoster).toBe(false)
  })

  it('has every poster, so it never shows an empty box', () => {
    expect(staticRailCard(RAIL_ENTRANCE_COUNT, false).poster).toBe(false)
    expect(staticRailCard(RAIL_ENTRANCE_COUNT, true).poster).toBe(true)
  })

  it('does not replay the hero copy', () => {
    expect(heroCopyEnters({ settled: true, rebuilt: false })).toBe(true)
    expect(heroCopyEnters({ settled: true, rebuilt: true })).toBe(false)
    expect(heroCopyEnters({ settled: false, rebuilt: false })).toBe(false)
  })
})
