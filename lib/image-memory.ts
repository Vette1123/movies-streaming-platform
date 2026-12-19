// Pictures this tab has already shown, so a rebuilt page does not reveal them
// again.
//
// Back to a page is a client remount, and it made no image requests at all
// (measured on production): the flash was ours. `el.complete` cannot catch it,
// because a `loading="lazy"` image is not complete at mount however cached it
// is, so every remounted poster sat veiled and faded in. React's own commit is
// the only sync moment, so the answer has to be known before it.
//
// Holding an Image keeps the bytes in the browser's memory cache, which drops
// anything unreferenced on GC. Without it the picture falls back to the disk
// cache: no network, but at least one empty frame.
//
// Capped by count AND by estimated decoded bytes. wsrv hides Content-Length
// cross-origin, but naturalWidth/naturalHeight are readable regardless, and
// RGBA decoded pixels (w * h * 4) are what the browser actually keeps alive.
// 300 full-size posters are hundreds of megabytes, not the ~15MB the count cap
// assumed, so oldest pictures are dropped until both ceilings are clear.

type ImageSrc = unknown

export const MAX_SHOWN_IMAGES = 300
export const MAX_SHOWN_BYTES = 64 * 1024 * 1024

interface HeldImage {
  image: HTMLImageElement
  bytes: number
}

const shown = new Map<string, HeldImage>()
let heldBytes = 0

/** Estimated RGBA bytes for an image of these decoded dimensions. */
export function imageBytes(width: number, height: number): number {
  return width > 0 && height > 0 ? width * height * 4 : 0
}

export function imageShown(src: ImageSrc) {
  return typeof src === 'string' && shown.has(src)
}

export function rememberImage(src: ImageSrc, el: HTMLImageElement) {
  if (typeof src !== 'string') return
  const held = shown.get(src)
  if (held) {
    shown.delete(src)
    shown.set(src, held)
    return
  }
  const image = new Image()
  image.src = el.currentSrc || el.src
  const bytes = imageBytes(el.naturalWidth, el.naturalHeight)
  shown.set(src, { image, bytes })
  heldBytes += bytes
  while (
    shown.size > MAX_SHOWN_IMAGES ||
    (shown.size > 1 && heldBytes > MAX_SHOWN_BYTES)
  ) {
    const oldest = shown.keys().next().value as string
    const evicted = shown.get(oldest)
    shown.delete(oldest)
    if (evicted) heldBytes -= evicted.bytes
  }
}

export function forgetShownImages() {
  shown.clear()
  heldBytes = 0
}

// `decoding="async"` is what paints a cached picture a frame after its page.
export const instantImageProps = (seen: boolean) =>
  seen ? ({ loading: 'eager', decoding: 'sync' } as const) : {}
