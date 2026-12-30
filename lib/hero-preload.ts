import imageLoader, { wsrvPortraitSrcSet, wsrvSrcSet } from '@/lib/image-loader'
import {
  COVER_BACKDROP_SIZES,
  COVER_POSTER_SIZES,
  LANDSCAPE_ART_MEDIA,
  PORTRAIT_ART_MEDIA,
  PORTRAIT_ART_SIZES,
} from '@/lib/image-sizes'
import {
  getImageURL,
  getLogoImageSrcSet,
  getLogoImageURL,
  LOGO_SIZES,
} from '@/lib/utils'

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

/**
 * The wordmark's preload, for a tail page that carries its payload: a prerendered
 * page has the <img> in its HTML, a tail page draws it after hydration, and on
 * a phone it is often the largest thing on the first screen.
 */
export function logoPreload(logoPath?: string | null): HeroPreload[] {
  const imageSrcSet = getLogoImageSrcSet(logoPath)
  if (!imageSrcSet) return []
  return [
    { href: getLogoImageURL(logoPath), imageSrcSet, imageSizes: LOGO_SIZES },
  ]
}

/** Hook the tail-page skeleton's backing layer carries (app/media-fallback). */
export const HERO_BACKING_ATTR = 'data-hero-backing'

/**
 * A few-KB stand-in for the hero, as a rule for the skeleton's backing layer.
 *
 * The tail shell's skeleton is near-black until hydration (2-4 s on a phone),
 * which reads as a dead page. The Worker writes this into <head> so the first
 * paint already shows the title's own backdrop, scaled up soft; the real hero
 * fades in over it. Tiny on purpose: the full-size candidate is already being
 * fetched by the preload, and a phone should not pay for a second large one.
 */
export function heroBackingCss(
  media?: { backdrop_path?: string | null; poster_path?: string | null } | null
): string {
  const path = media?.backdrop_path || media?.poster_path
  if (!path) return ''
  const url = imageLoader({
    src: getImageURL(path),
    width: HERO_BACKING_WIDTH,
    quality: HERO_BACKING_QUALITY,
  })
  // 96px stretched to a screen is blocky; the blur makes it read as a soft
  // backdrop, and the over-scale keeps the blur's faded edge outside the
  // skeleton's overflow-hidden box.
  return `[${HERO_BACKING_ATTR}]{background-image:url("${url}");background-size:cover;background-position:center;filter:blur(24px);transform:scale(1.15)}`
}

const HERO_BACKING_WIDTH = 96
const HERO_BACKING_QUALITY = 40
