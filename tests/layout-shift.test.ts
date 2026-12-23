import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(file, 'utf8')

const css = read('styles/globals.css')
const rails = ['components/list.tsx', 'components/main-page/static-rail.tsx']

const HEADING = 32
const HEADING_GAP = 16
// Tailwind's w-40 is 10rem; the other tiers name their pixels.
const cardWidths = (source: string) => ({
  base: /\bw-40\b/.test(source) ? 160 : NaN,
  sm: Number(source.match(/\bsm:w-\[(\d+)px\]/)?.[1]),
  lg: Number(source.match(/\blg:w-\[(\d+)px\]/)?.[1]),
  '2xl': Number(source.match(/\b2xl:w-\[(\d+)px\]/)?.[1]),
})

// The four contain-intrinsic-size heights, smallest screen first.
const claimed = [...css.matchAll(/contain-intrinsic-size: auto (\d+)px/g)].map(
  (match) => Number(match[1])
)

describe('the height a rail claims before it has rendered', () => {
  it.each(rails)('is the content box of the rail in %s', (file) => {
    const contentHeights = Object.values(cardWidths(read(file))).map(
      (width) => HEADING + HEADING_GAP + Math.round(width * 1.5)
    )
    // Padding must NOT be in here: contain-intrinsic-size sizes the content box
    // and the browser adds the rail's padding itself.
    expect(claimed).toEqual(contentHeights)
  })
})

describe('what sits under an infinite list', () => {
  it('waits for the last page, the sponsor card as well as the footer', () => {
    const rule = css.match(
      /body\[data-list-has-more='true'\] ([^{]+)\{\s*display: none/
    )?.[1]
    expect(rule).toContain('footer')
    expect(rule).toContain('.sponsor-slot')
  })
})

describe('a page still fetching its title', () => {
  // One screen of placeholder leaves the footer in view for anyone scrolled,
  // and the content then pushes it away.
  it.each(['app/media-fallback/page.tsx', 'app/collection-fallback/page.tsx'])(
    'keeps the footer out of reach in %s',
    (file) => {
      const pending = read(file).split('if (!data)')[1].slice(0, 200)
      expect(pending).toContain('shell-reserve')
      expect(css).toMatch(/\.shell-reserve \{\s*min-height: 300svh/)
    }
  )

  // Three screens are shorter than a long series page: the restored scroll was
  // clamped onto the footer, and the episodes pushed it off (0.92 on Back).
  it('takes the footer off the page until the title is there', () => {
    expect(css).toContain('body:has(.shell-reserve) :is(footer, .sponsor-slot)')
  })
})

it('gives each page its own footer, so Back never moves a shared one', () => {
  expect(read('app/layout.tsx')).toMatch(/<PerPage>\s*<Footer \/>/)
  expect(read('components/layouts/per-page.tsx')).toContain(
    'key={usePathname()}'
  )
})

describe('a list that is still loading more', () => {
  it('takes the footer and the sponsor card off the page', () => {
    expect(css).toContain(
      "body[data-list-has-more='true'] :is(footer, .sponsor-slot)"
    )
  })

  // The genre and mood grid had no flag at all: 0.49 on a genre page.
  it.each(['media-content', 'filtered-media-content', 'discover-grid'])(
    'is said by %s',
    (name) => {
      expect(read(`components/media/${name}.tsx`)).toMatch(
        /useHoldFooter\([^;]*hasNextPage[^;]*!isError/
      )
    }
  )
})
