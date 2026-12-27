import { describe, expect, it } from 'vitest'

import { getMediaShareImage } from '@/lib/media'
import { buildDetailsOgImages } from '@/lib/media-page'

// og:image used to be the 2560-wide original (0.2-1 MB, past WhatsApp's
// preview limit) while og:image:width claimed 1280. The size a page states
// must be the size the URL names.
describe('share image', () => {
  it('names the width it declares', () => {
    const [backdrop] = buildDetailsOgImages('/b.jpg', '/p.jpg', 'Fight Club')
    expect(backdrop.url).toContain(`/w${backdrop.width}/b.jpg`)
    expect(backdrop.width).toBe(1280)
    expect(backdrop.height).toBe(720)
  })

  it('falls back to the w500 poster at its real size, then to nothing', () => {
    expect(getMediaShareImage(null, '/p.jpg')).toMatchObject({
      width: 500,
      height: 750,
    })
    expect(getMediaShareImage(null, '/p.jpg')?.url).toContain('/w500/p.jpg')
    expect(getMediaShareImage(null, null)).toBeNull()
  })
})
