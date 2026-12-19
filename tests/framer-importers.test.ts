import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.join(__dirname, '..')

function componentFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...componentFiles(full))
    else if (/\.(tsx?|mts)$/.test(entry.name)) out.push(full)
  }
  return out
}

const importsMotion = (source: string) =>
  /^\s*import\s+(?!type\b)[^;]*from\s+['"]framer-motion['"]/m.test(source)

describe('framer-motion stays out of list and detail bundles', () => {
  // The motion runtime is ~48 KB brotli. On 2026-12-17 Card, WatchedItemCard
  // and DetailsHero still imported it statically, so ~2,600 of 2,646 built
  // pages shipped it for a hover lift or a 300ms exit. They are CSS now. Only
  // the drag-driven home hero and swipe deck keep framer (LazyMotion was
  // built, measured and rejected — lessons/2026-11-17-lazy-motion-rejected.md).
  it('only the drag-driven components import framer-motion', () => {
    const importers = componentFiles(path.join(root, 'components'))
      .filter((file) => importsMotion(readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file).replaceAll('\\', '/'))
      .sort()

    expect(importers).toEqual([
      'components/carousel.tsx',
      'components/header/hero-slide.tsx',
      'components/header/hero-trailer-preview.tsx',
      'components/match-night/swipe-deck.tsx',
    ])
  })

  it('the card hover lift is a spring-sampled CSS transition, not motion', () => {
    const css = readFileSync(path.join(root, 'styles/globals.css'), 'utf8')
    const card = readFileSync(path.join(root, 'components/card.tsx'), 'utf8')
    const start = css.indexOf('\n.card-lift {')
    expect(start).toBeGreaterThan(-1)
    const rule = css.slice(start, css.indexOf('\n}', start))
    expect(rule).toMatch(/linear\(\s*0,\s*0\.073/)
    expect(rule).toMatch(/translate|scale/)
    expect(css).toMatch(
      /@media \(hover: hover\) and \(prefers-reduced-motion: no-preference\) \{\s*\.group\\\/card:hover \.card-lift/
    )
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.card-lift/
    )
    expect(card).toContain('card-lift')
    expect(card).not.toMatch(/motion\./)
  })
})
