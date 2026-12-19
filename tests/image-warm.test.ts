import { preloadImageUrls, warmImageUrls } from '@/scripts/lib/image-warm.mjs'
import { describe, expect, it } from 'vitest'

const wsrv = (id: string, w: number) =>
  `https://wsrv.nl/?url=https://image.tmdb.org/t/p/original/${id}.jpg&amp;w=${w}&amp;q=65&amp;output=webp&amp;we&amp;default=1`

const heroLink = (
  id: string,
  widths: number[],
  {
    media,
    camel = true,
    href = false,
  }: { media?: string; camel?: boolean; href?: boolean } = {}
) => {
  const attr = camel ? 'imageSrcSet' : 'imagesrcset'
  const srcset = widths.map((w) => `${wsrv(id, w)} ${w}w`).join(', ')
  const sizes = camel ? 'imageSizes' : 'imagesizes'
  return (
    `<link rel="preload" as="image" fetchPriority="high"` +
    (media ? ` media="${media}"` : '') +
    (href
      ? ` href="${wsrv(id, 1920)}"`
      : ` ${attr}="${srcset}" ${sizes}="100vw"`) +
    '/>'
  )
}

describe('preloadImageUrls', () => {
  it('reads imagesrcset candidates, decodes &amp; and dedupes', () => {
    const html =
      `<head>` +
      heroLink('aaa', [640, 1920], { media: '(min-width: 641px)' }) +
      heroLink('aaa', [640, 1920], {
        camel: false,
        media: '(max-width: 640px)',
      }) +
      `</head>`
    expect(preloadImageUrls(html)).toEqual([
      'https://wsrv.nl/?url=https://image.tmdb.org/t/p/original/aaa.jpg&w=640&q=65&output=webp&we&default=1',
      'https://wsrv.nl/?url=https://image.tmdb.org/t/p/original/aaa.jpg&w=1920&q=65&output=webp&we&default=1',
    ])
  })

  it('ignores font/script preloads and non-wsrv image preloads', () => {
    const html =
      `<link rel="preload" href="/f.woff2" as="font">` +
      `<link rel="preload" as="script" href="/a.js">` +
      `<link rel="preload" as="image" imagesrcset="https://www.reely.space/promo/a.png 1x">` +
      heroLink('bbb', [480])
    expect(preloadImageUrls(html)).toHaveLength(1)
    expect(preloadImageUrls(html)[0]).toContain('bbb.jpg')
  })

  it('accepts a plain href on an image preload and any attribute order', () => {
    const html = `<link as="image" href="${wsrv('ccc', 1920)}" rel="preload">`
    expect(preloadImageUrls(html)).toEqual([
      'https://wsrv.nl/?url=https://image.tmdb.org/t/p/original/ccc.jpg&w=1920&q=65&output=webp&we&default=1',
    ])
  })

  it('ignores rel tokens other than preload and respects max', () => {
    const html =
      `<link rel="prefetch" as="image" href="${wsrv('no', 640)}">` +
      heroLink('ddd', [256, 320, 384, 640], { href: true })
    expect(
      preloadImageUrls(heroLink('ddd', [256, 320, 384, 640]), { max: 2 })
    ).toHaveLength(2)
    expect(preloadImageUrls(html)).toHaveLength(1)
  })
})

describe('warmImageUrls', () => {
  it('fetches every URL with bounded concurrency and sums bytes', async () => {
    let live = 0
    let peak = 0
    const fetchImpl = async () => {
      peak = Math.max(peak, ++live)
      await new Promise((r) => setTimeout(r, 5))
      live -= 1
      return new Response(new Uint8Array(10), { status: 200 })
    }
    const urls = ['https://wsrv.nl/a', 'https://wsrv.nl/b', 'https://wsrv.nl/c']
    const result = await warmImageUrls(urls, { fetchImpl, concurrency: 2 })
    expect(result).toMatchObject({
      total: 3,
      ok: 3,
      bytes: 30,
      failed: [],
    })
    expect(peak).toBe(2)
  })

  it('records HTTP and network failures without throwing', async () => {
    const fetchImpl = (async (url: string | URL | Request) => {
      const u = String(url)
      if (u.endsWith('/bad-status')) return new Response('', { status: 502 })
      if (u.endsWith('/throws')) throw new Error('boom')
      return new Response(new Uint8Array(4), { status: 200 })
    }) as typeof fetch
    const result = await warmImageUrls(
      [
        'https://wsrv.nl/ok',
        'https://wsrv.nl/bad-status',
        'https://wsrv.nl/throws',
      ],
      { fetchImpl }
    )
    expect(result.ok).toBe(1)
    expect(result.bytes).toBe(4)
    expect(result.failed).toHaveLength(2)
    expect(
      result.failed.find((f) => f.url.endsWith('/bad-status'))
    ).toMatchObject({
      status: 502,
      error: 'HTTP 502',
    })
    expect(result.failed.find((f) => f.url.endsWith('/throws'))).toMatchObject({
      error: 'boom',
    })
  })

  it('handles an empty list', async () => {
    const result = await warmImageUrls([])
    expect(result).toMatchObject({ total: 0, ok: 0, failed: [], bytes: 0 })
  })
})
