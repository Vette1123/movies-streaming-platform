import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { logoPreload } from '@/lib/hero-preload'
import { getLogoImageSrcSet, getLogoImageURL, LOGO_SIZES } from '@/lib/utils'

// A tail page preloads the payload its shell fetches, so the request runs with
// the JS download instead of after hydration (mobile LCP 3.6s -> the baked
// pages' ~1s, 2026-11-09). A preload whose URL or mode differs from the fetch is
// worse than none: the browser downloads the payload twice.
const worker = readFileSync('cloudflare/worker.js', 'utf8')
const shell = (name: string) =>
  readFileSync(`app/${name}/page.tsx`, 'utf8').replace(/target!\./g, '')

describe('tail page data preload', () => {
  it('uses the mode a plain fetch() sends', () => {
    expect(worker).toContain(
      '<link rel="preload" as="fetch" href="${escapeHtml(path)}" crossorigin="anonymous">'
    )
  })

  it('puts the preload in the head block both render paths share', () => {
    expect(worker).toMatch(
      /const headBlock = \(meta, ogType, jsonLd\) =>\s*`\$\{preloadLink\(meta\.preload\)\}/
    )
  })

  it.each([
    ['media-fallback', 'preload: payload ? null : `/api/media/${type}/${id}`'],
    [
      'collection-fallback',
      'preload: payload ? null : `/api/collection/${id}`',
    ],
  ])('%s: the Worker preloads exactly what the shell fetches', (name, line) => {
    expect(worker).toContain(line)
    const path = /preload: [^`]*`([^`]+)`/.exec(line)![1]
    expect(shell(name)).toContain(`\`${path}\``)
  })
})

// The hero <img> of a tail page mounts only after hydration, so its download
// began 2-4s into a phone load and the page read as black until then
// (2026-12-02). The Worker preloads the same candidate set the hero offers.
describe('tail page hero image preload', () => {
  it('writes the hero links into the head block both render paths share', () => {
    expect(worker).toMatch(
      /\$\{preloadLink\(meta\.preload\)\}\$\{heroImageLinks\(meta\.heroArt\)\}/
    )
  })

  it('hands the summary to the head block for a media tail page', () => {
    expect(worker).toContain(
      'heroArt: { ...details, logoPath: logoPathIn(payload) },'
    )
  })

  // On a phone the wordmark is often the largest thing on the first screen, so
  // drawn after hydration it set the LCP (2.6 s on a title whose synopsis was
  // up at 0.1 s, 2026-12-30). The payload that names it is already in the page.
  it('preloads the wordmark the inlined payload names, as the hero draws it', () => {
    const source = /const logoPathIn = \(payload\) =>\s*\/(.+)\/\.exec/.exec(
      worker
    )![1]
    const named = new RegExp(source)
    expect(named.exec('{"a":1,"logoPath":"/tq9b.png","b":2}')?.[1]).toBe(
      '/tq9b.png'
    )
    expect(named.exec('{"logoPath":null}')).toBeNull()
    expect(named.exec('{"logoPath":"/a.png\\"><script>"}')).toBeNull()

    expect(logoPreload('/tq9b.png')).toEqual([
      {
        href: getLogoImageURL('/tq9b.png'),
        imageSrcSet: getLogoImageSrcSet('/tq9b.png'),
        imageSizes: LOGO_SIZES,
      },
    ])
    expect(logoPreload(null)).toEqual([])
    expect(worker).toContain('...logoPreload(art?.logoPath)')
  })

  it('builds the links from the module the hero preload also uses', () => {
    expect(worker).toContain("from '@/lib/hero-preload'")
    expect(readFileSync('components/header/hero-image.tsx', 'utf8')).toContain(
      "from '@/lib/hero-preload'"
    )
  })
})

// The skeleton was near-black until hydration (2-4 s on a phone): the page read
// as dead. The Worker's head paints its backing layer with the backdrop.
describe('tail page skeleton backdrop', () => {
  it('writes the backing rule into the shared head block', () => {
    expect(worker).toMatch(/\$\{heroBackingStyle\(meta\.heroArt\)\}/)
    expect(worker).toContain('<style>${css}</style>')
  })

  it('targets the hook the shell skeleton carries, and nothing in <body>', () => {
    expect(shell('media-fallback')).toContain('HERO_BACKING_ATTR')
    expect(worker).not.toMatch(/heroBacking[^\n]*(afterBegin|prepend)/)
  })
})
