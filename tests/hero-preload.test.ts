import { describe, expect, it } from 'vitest'

import { HERO_PRELOAD_QUALITY, heroPreloads } from '@/lib/hero-preload'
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
