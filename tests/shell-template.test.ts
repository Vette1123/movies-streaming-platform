import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { firstScreen } from '@/lib/first-screen'
import {
  HERO_ACTION_CAPTION,
  HERO_ACTION_ROW,
  HERO_COPY_COLUMN,
  HERO_PLAY,
  HERO_TRAILER,
  HERO_WHOLE,
} from '@/lib/hero-box'
import { monthYear } from '@/lib/seo-facts'
import { dateFormatter } from '@/lib/utils'
import { HERO_TITLE_TEXT } from '@/components/header/hero-wordmark'

import { SHELL_SLOTS, splitShell } from '../scripts/lib/shell-template.mjs'

// A title page built on request showed grey bars until React ran: nothing to
// read for 3.3 s on a phone (p75, 2026-12-30) while the Worker held the title
// and the synopsis. It now writes them into the loading screen, at the cuts
// scripts/lib/shell-template.mjs makes in the exported shell.
const FILE = 'media-fallback.html'
const slot = (tag: string, name: string) =>
  `<${tag} class="a [&amp;&gt;p]:b" data-shell-text="${name}"></${tag}>`
const shell = (body: string) =>
  '<!DOCTYPE html><html><head><title>Reely</title>' +
  '<meta name="robots" content="noindex, nofollow"/>' +
  `<link rel="canonical" href="https://x/"/></head><body class="z">${body}</body></html>`
const BODY = `<div hidden></div><section>${slot('h1', 'title')}${slot('p', 'tagline')}${slot('div', 'facts')}${slot('p', 'overview')}</section>`

const page = readFileSync('app/media-fallback/page.tsx', 'utf8')
const worker = readFileSync('cloudflare/worker.js', 'utf8')

describe('splitShell', () => {
  it('cuts inside each slot, so words land in the element', () => {
    const { slots, body } = splitShell(FILE, shell(BODY))
    expect(slots).toEqual(['title', 'tagline', 'facts', 'overview'])
    const words = [
      'Heat',
      'A Los Angeles crime saga',
      '<b>1995</b>',
      'A thief and a cop.',
    ]
    const filled = body.map((part, i) => part + (words[i] ?? '')).join('')
    expect(filled).toContain('data-shell-text="title">Heat</h1>')
    expect(filled).toContain(
      'data-shell-text="overview">A thief and a cop.</p>'
    )
    expect(filled.startsWith('<div hidden></div>')).toBe(true)
  })

  it('loses nothing but the metadata the Worker writes itself', () => {
    const parts = splitShell(FILE, shell(BODY))
    const whole =
      parts.beforeTitle +
      'Reely' +
      parts.afterTitle +
      parts.afterHead +
      parts.body.join('')
    expect(whole).toBe(
      shell(BODY)
        .replace(/<meta name="robots"[^>]*>/, '')
        .replace(/<link rel="canonical"[^>]*>/, '')
    )
  })

  it.each([
    ['a slot is gone', BODY.replace(slot('p', 'overview'), '')],
    ['a slot repeats', BODY + slot('p', 'title')],
    [
      'a slot moved',
      slot('p', 'overview') +
        slot('h1', 'title') +
        slot('p', 'tagline') +
        slot('div', 'facts'),
    ],
    [
      'a slot is not empty',
      BODY.replace('"title"></h1>', '"title"><b></b></h1>'),
    ],
  ])('stops the build when %s', (_, body) => {
    expect(() => splitShell(FILE, shell(body))).toThrow(/text slots/)
  })

  it('leaves a shell with no slots in one piece', () => {
    const { slots, body } = splitShell('lists.html', shell('<main></main>'))
    expect(slots).toEqual([])
    expect(body).toEqual(['<main></main></body></html>'])
  })
})

describe('the loading screen of a tail title', () => {
  it('marks the slots the build cuts at, in order, and hands React none', () => {
    const marked = [...page.matchAll(/data-shell-text="([a-z]+)"/g)].map(
      (match) => match[1]
    )
    expect(marked).toEqual(SHELL_SLOTS[FILE])
    // React would clear the words, or throw #418, over an element it renders
    // as plain empty.
    expect(page.match(/\{\.\.\.WRITTEN_BY_WORKER\}/g)).toHaveLength(4)
  })

  // 58 letters with no break ran off a phone, and an Arabic name was laid out
  // left to right. The loading screen and the hero take the same treatment, or
  // the words move when React arrives.
  it('wraps an unbreakable title and follows the direction of its text', () => {
    expect(HERO_TITLE_TEXT).toContain('wrap-anywhere')
    for (const slot of ['title', 'tagline', 'overview']) {
      expect(page).toMatch(
        new RegExp(`data-shell-text="${slot}"\\s+dir="auto"`)
      )
    }
    const hero = readFileSync('components/details-hero.tsx', 'utf8')
    expect(hero.match(/<p dir="auto" className=\{HERO_/g)).toHaveLength(2)
  })

  // A paint half way through the download showed the title low, and the lines
  // after it pushed it up: 0.15 of layout shift on a phone.
  it.each([
    'app/media-fallback/page.tsx',
    'components/details-hero.tsx',
    'components/header/hero-slide.tsx',
  ])('holds the copy in %s until the whole of it has arrived', (file) => {
    const source = readFileSync(file, 'utf8')
    const column = source.search(/cn\(\s*HERO_(COPY_COLUMN|WHOLE),/)
    expect(HERO_COPY_COLUMN).toContain(HERO_WHOLE)
    expect(column).toBeGreaterThan(-1)
    // Its last child, and inside it: a marker outside the column would hide the
    // hero for good. The formatter keeps a tag and its closing tag in line.
    const open = source.slice(0, column).match(/^( *)<div(?![\s\S]*^ *<div)/m)!
    const [, indent] = /^ {2}( *)<span \{\.\.\.HERO_END\} \/>\n\1<\/div>/m.exec(
      source.slice(column)
    )!
    expect(indent).toBe(open[1])
  })

  // One circle too few and the real row wrapped where this one did not, which
  // moved the words 79px on a 320px phone and 56px at 650px. The row now holds
  // six from 320px up, so a title with no trailer keeps its height too.
  it('stands in for all six actions of a title with a trailer', () => {
    const drawn = /const ACTIONS = \[([^\]]+)\]/.exec(page)![1].split(',')
    const hero = readFileSync('components/details-hero.tsx', 'utf8')
    // Episodes is the series' own, Watched the film's: one or the other.
    expect(drawn).toHaveLength(
      hero.match(/<HeroAction$|<HeroAction /gm)!.length - 1
    )
    expect(page).toContain("action === 'trailer' && 'md:w-33'")
    // 320px less the gutters, six 44px captions and five gaps.
    expect(HERO_ACTION_CAPTION).toContain('max-[358px]:w-11')
    expect(HERO_ACTION_ROW).toContain('max-[358px]:gap-x-0.5')
    expect(6 * 44 + 5 * 2).toBeLessThanOrEqual(320 - 2 * 20)
  })

  it('keeps the title on screen when the hero arrives with a wordmark', () => {
    expect(page.match(/^\s+titleUp$/gm)).toHaveLength(2)
    // Drop it anywhere on the way down and the title blinks out until the logo
    // has decoded.
    for (const file of [
      'components/media/details-hero.tsx',
      'components/series/details-hero.tsx',
      'components/details-hero.tsx',
    ])
      expect(readFileSync(file, 'utf8'), file).toContain('titleUp={titleUp}')
    expect(
      readFileSync('components/header/hero-wordmark.tsx', 'utf8')
    ).toContain('graceElapsed: titleUp ||')
  })

  // The row holds six from 640px up only while Play stays slim and Trailer is a
  // circle. "Resume S10 · E12" is 220px in the slim pill; a wrapped row moves
  // the words up 56px.
  it('leaves Play room for a returning viewer label on a tablet', () => {
    const hero = readFileSync('components/details-hero.tsx', 'utf8')
    expect(HERO_PLAY).toContain('sm:max-lg:px-5 sm:max-lg:text-lg')
    expect(hero).toContain('className={HERO_TRAILER}')
    expect(HERO_TRAILER).toContain('sm:max-md:w-11')
    // 640px less the gutters, six circles and six gaps.
    expect(640 - 2 * 32 - 6 * 44 - 6 * 6).toBeGreaterThan(220)
  })

  it('is filled the same way by both of the Worker render paths', () => {
    expect(worker.match(/firstScreenHtml\(meta, slot\)/g)).toHaveLength(2)
    expect(worker).toContain("const slot = el.getAttribute('data-shell-text')")
  })

  // The title is a visible <h1> now; a second one is a duplicate-heading report.
  it('steps the crawler heading down to an h2', () => {
    const page = worker.slice(
      worker.indexOf('async function handleDetailFallback')
    )
    const body = page.slice(0, page.indexOf('\n}\n'))
    expect(body).toContain('shellHasH1: true')
    expect(body).toContain('firstScreen: firstScreen({')
  })
})

describe('firstScreen', () => {
  // chip.tsx put 35 KB of React into the Worker for one class string.
  it('brings no React into the Worker', () => {
    const seen = new Set<string>()
    const packages = new Set<string>()
    const walk = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      const imports = /^(?:import|export)(?! type)[^;]*? from '([^']+)'/gm
      for (const [, name] of source.matchAll(imports)) {
        if (name.endsWith('.json')) continue
        if (!name.startsWith('@/')) {
          packages.add(name)
          continue
        }
        const path = name.slice(2)
        walk(existsSync(`${path}.ts`) ? `${path}.ts` : `${path}.tsx`)
      }
    }
    walk('lib/first-screen.ts')
    expect([...seen]).toContain('components/ui/chip-variants.ts')
    expect(
      [...packages].filter((name) => /react|next|motion/.test(name))
    ).toEqual([])
  })

  const media = {
    title: 'Tom & <Jerry>',
    tagline: '"Fun"',
    overview: '<img src=x onerror=alert(1)>',
    original_language: 'en',
    release_date: '2010-08-06',
    genres: [
      { id: 1, name: 'Sci-Fi & Fantasy' },
      { id: 2, name: 'Drama' },
    ],
  }
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').trim()

  it('fills every slot the shell has', () => {
    expect(Object.keys(firstScreen(media))).toEqual(SHELL_SLOTS[FILE])
  })

  it("escapes TMDB's text, which is written by strangers", () => {
    const slots = firstScreen(media)
    expect(slots.title).toBe('Tom &amp; &lt;Jerry&gt;')
    expect(slots.tagline).toBe('&quot;Fun&quot;')
    expect(slots.overview).not.toContain('<')
    expect(slots.facts).toContain('Sci-Fi &amp; Fantasy')
  })

  it('prints the facts in the order the real row does', () => {
    expect(text(firstScreen(media).facts).split(/ {2,}/)).toEqual([
      'en',
      'August 2010',
      'Sci-Fi &amp; Fantasy',
      'Drama',
    ])
    const bare = firstScreen({ title: 'Untitled' })
    expect(bare.overview).toBe('')
    expect(text(bare.facts)).toBe('N/A')
  })

  it('says Adult where the real row does', () => {
    expect(text(firstScreen({ ...media, adult: true }).facts)).toMatch(
      /^en\s+Adult\s+August 2010/
    )
    expect(firstScreen(media).facts).not.toContain('Adult')
  })

  // The same words before and after React, or the row changes under the reader.
  it.each(['2010-08-06', '1999-12-31', '2026-01-01', ''])(
    'writes the date %s as the hero does',
    (date) => {
      expect(monthYear(date) || 'N/A').toBe(dateFormatter(date))
    }
  )
})
