import { describe, expect, it } from 'vitest'

import {
  HERO_BACKING_ATTR,
  HERO_PRELOAD_QUALITY,
  heroBackingCss,
  heroPreloads,
} from '@/lib/hero-preload'
import { wsrvPortraitSrcSet, wsrvSrcSet } from '@/lib/image-loader'
import {
  COVER_BACKDROP_SIZES,
  COVER_POSTER_SIZES,
  PORTRAIT_ART_SIZES,
} from '@/lib/image-sizes'
import { getImageURL } from '@/lib/utils'
import { HERO_QUALITY } from '@/components/blurred-image'

describe('heroPreloads', () => {
  it('stays on the quality the hero <img> asks for', () => {
    expect(HERO_PRELOAD_QUALITY).toBe(HERO_QUALITY)
  })

  it('a backdrop gets a landscape and a portrait link matching the hero', () => {
    const src = getImageURL('/b.jpg')
    const [landscape, portrait] = heroPreloads({
      backdrop_path: '/b.jpg',
      poster_path: '/p.jpg',
    })
    expect(landscape.imageSrcSet).toBe(wsrvSrcSet(src, HERO_QUALITY))
    expect(landscape.imageSizes).toBe(COVER_BACKDROP_SIZES)
    expect(portrait.imageSrcSet).toBe(wsrvPortraitSrcSet(src, HERO_QUALITY))
    expect(portrait.imageSizes).toBe(PORTRAIT_ART_SIZES)
  })

  it('no backdrop falls back to one poster link', () => {
    const links = heroPreloads({ backdrop_path: null, poster_path: '/p.jpg' })
    expect(links).toHaveLength(1)
    expect(links[0].imageSizes).toBe(COVER_POSTER_SIZES)
    expect(links[0].media).toBeUndefined()
  })

  it('no art, no links', () => {
    expect(heroPreloads({})).toEqual([])
    expect(heroPreloads(null)).toEqual([])
  })
})

describe('heroBackingCss', () => {
  it('is a small wsrv image on the skeleton hook', () => {
    const css = heroBackingCss({ backdrop_path: '/b.jpg' })
    expect(
      css.startsWith(
        '[' + HERO_BACKING_ATTR + ']{background-image:url("https://wsrv.nl/'
      )
    ).toBe(true)
    expect(css).toMatch(/&w=96&/)
    expect(css).toContain('background-size:cover')
  })

  it('blurs the 96px stand-in so it reads soft, not pixelated', () => {
    const css = heroBackingCss({ backdrop_path: '/b.jpg' })
    expect(css).toMatch(/filter:blur\(\d+px\)/)
    // Scaled past the box so the blur's faded edge stays clipped off screen.
    expect(css).toMatch(/transform:scale\(1\.\d+\)/)
  })

  it('no art, no rule', () => {
    expect(heroBackingCss({})).toBe('')
    expect(heroBackingCss(null)).toBe('')
  })
})
