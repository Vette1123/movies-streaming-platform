import { wsrvPortraitSrcSet, wsrvSrcSet } from '@/lib/image-loader'
import {
  COVER_BACKDROP_SIZES,
  COVER_POSTER_SIZES,
  LANDSCAPE_ART_MEDIA,
  PORTRAIT_ART_MEDIA,
  PORTRAIT_ART_SIZES,
} from '@/lib/image-sizes'
import { getImageURL } from '@/lib/utils'

// components/blurred-image.tsx HERO_QUALITY. Duplicated as a number because
// that file is a client component this module (also imported by the Worker)
// must not pull in; tests/hero-preload.test.ts pins the two together.
export const HERO_PRELOAD_QUALITY = 65

export interface HeroPreload {
  href: string
  imageSrcSet: string
  imageSizes: string
  media?: string
}

/**
 * The image preloads a detail hero needs, as data.
 *
 * The one place that decides them: preloadHeroImage (react-dom, prerendered
 * pages and the press on a card) and the Worker's <head> block for tail ids
 * both read this, so the HTML preload and the hero's own <img> offer the same
 * srcset and `sizes`, pick the same candidate, and the browser downloads once.
 */
export function heroPreloads(
  media?: { backdrop_path?: string | null; poster_path?: string | null } | null
): HeroPreload[] {
  const path = media?.backdrop_path || media?.poster_path
  if (!path) return []
  const src = getImageURL(path)
  const imageSrcSet = wsrvSrcSet(src, HERO_PRELOAD_QUALITY)
  if (!imageSrcSet) return []
  if (!media?.backdrop_path) {
    return [{ href: src, imageSrcSet, imageSizes: COVER_POSTER_SIZES }]
  }
  return [
    {
      href: src,
      imageSrcSet,
      imageSizes: COVER_BACKDROP_SIZES,
      media: LANDSCAPE_ART_MEDIA,
    },
    {
      href: src,
      imageSrcSet: wsrvPortraitSrcSet(src, HERO_PRELOAD_QUALITY) ?? '',
      imageSizes: PORTRAIT_ART_SIZES,
      media: PORTRAIT_ART_MEDIA,
    },
  ]
}
