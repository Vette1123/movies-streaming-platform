import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import {
  getMediaCrawlerImageUrl,
  getMediaShareImage,
  toListEntries,
} from '@/lib/media'
import { apiConfig, crawlerSrc } from '@/lib/tmdbConfig'
import { getImageURL, getPosterImageURL } from '@/lib/utils'
import { BlurredImage } from '@/components/blurred-image'

// Vitest does not read next.config.mjs, which is where the loader is named.
vi.mock('next/image', async (original) => {
  const { default: Image } = await original<{
    default: (typeof import('next/image'))['default']
  }>()
  const { default: loader } = await import('@/lib/image-loader')
  return {
    default: (props: Parameters<typeof Image>[0]) =>
      createElement(Image, { loader, ...props }),
  }
})

// Google obeys robots.txt on an image's own host. wsrv.nl's ends with
// `User-agent: *` / `Disallow: /*?*`, and every wsrv URL is a query string, so
// Search Console flagged all 13,896 sitemap images (2026-11-22). Whatever a
// crawler reads bare (image sitemap, JSON-LD) must be a URL it may fetch.
const crawlable = (url: string | null | undefined) => {
  const u = new URL(url ?? '')
  return u.host === 'image.tmdb.org' && u.search === ''
}

describe('crawler-facing images', () => {
  it('crawlerImage is a TMDB origin URL with no query string', () => {
    const url = apiConfig.crawlerImage('/6pJB2t3MbQUy9m5pFIBHXLqnqNd.jpg')
    expect(url).toBe(
      'https://image.tmdb.org/t/p/w500/6pJB2t3MbQUy9m5pFIBHXLqnqNd.jpg'
    )
    expect(crawlable(url)).toBe(true)
  })

  it('a title JSON-LD image prefers the backdrop, falls back to the poster', () => {
    expect(getMediaCrawlerImageUrl('/b.jpg', '/p.jpg')).toBe(
      'https://image.tmdb.org/t/p/w1280/b.jpg'
    )
    expect(getMediaCrawlerImageUrl(null, '/p.jpg')).toBe(
      'https://image.tmdb.org/t/p/w500/p.jpg'
    )
    expect(getMediaCrawlerImageUrl(null, null)).toBeNull()
  })

  // Both hubs build their ItemList by hand, and both once named wsrv there.
  it.each(['people', 'collections'])('/%s lists crawlable images', (hub) => {
    const page = readFileSync(`app/${hub}/page.tsx`, 'utf8')
    expect(page).toContain('apiConfig.crawlerImage(')
    expect(page).not.toContain('getPosterImageURL')
  })

  it('a share image is crawlable: Googlebot and X obey robots.txt too', () => {
    expect(crawlable(getMediaShareImage('/b.jpg', '/p.jpg')?.url)).toBe(true)
    expect(crawlable(getMediaShareImage(null, '/p.jpg')?.url)).toBe(true)
  })

  it('crawlerSrc maps a wsrv URL to a sized TMDB file, and nothing else', () => {
    expect(crawlerSrc(getPosterImageURL('/p.jpg'))).toBe(
      'https://image.tmdb.org/t/p/w500/p.jpg'
    )
    // `/original` is several megabytes, so a crawler gets the 1280 wide one.
    expect(crawlerSrc(getImageURL('/b.jpg'))).toBe(
      'https://image.tmdb.org/t/p/w1280/b.jpg'
    )
    expect(crawlerSrc('https://image.tmdb.org/t/p/w500/p.jpg')).toBeUndefined()
    expect(crawlerSrc('/local.png')).toBeUndefined()
    expect(crawlerSrc({ src: '/local.png' })).toBeUndefined()
  })

  // Google reads the <img> src. Browsers read the srcset, so they stay on wsrv.
  it.each([
    ['a poster card', { width: 250, height: 375 }, getPosterImageURL('/p.jpg')],
    ['a hero', { fill: true, intro: true }, getImageURL('/b.jpg')],
    ['a banner', { fill: true }, getImageURL('/b.jpg')],
  ])('%s names TMDB in src and wsrv in srcset', (_, props, src) => {
    const html = renderToStaticMarkup(
      createElement(BlurredImage, { alt: 'x', className: '', src, ...props })
    )
    const attr = (name: string) =>
      new RegExp(`<img[^>]* ${name}="([^"]*)"`, 'i').exec(html)?.[1]
    expect(crawlable(attr('src'))).toBe(true)
    const candidates = attr('srcset')?.split(', ') ?? []
    expect(candidates.length).toBeGreaterThan(1)
    for (const candidate of candidates) {
      expect(candidate).toMatch(/^https:\/\/wsrv\.nl\//)
    }
  })

  it('ItemList entries carry crawlable images', () => {
    const [entry] = toListEntries(
      [{ id: 550, title: 'Fight Club', poster_path: '/p.jpg' }],
      'movie'
    )
    expect(crawlable(entry.image)).toBe(true)
  })
})
