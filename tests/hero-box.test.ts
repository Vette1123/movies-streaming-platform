import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { heroBox } from '@/lib/hero-box'

// The copy hangs from the bottom of the hero. In a box locked to one screen,
// whatever did not fit left through the top, out of reach of any scrolling: the
// title at y -56 on a phone on its side, and at -708 with 200% text.

describe('the detail hero box', () => {
  it('may grow past one screen until play', () => {
    const { section, copy, copyClass } = heroBox(false)
    expect(section).toEqual({ minHeight: '100svh' })
    expect(copy).toEqual({ minHeight: '100svh' })
    expect(copyClass).not.toContain('absolute')
  })

  it('is exactly one screen while playing, with the copy out of flow', () => {
    const { section, copyClass } = heroBox(true)
    expect(section).toEqual({ height: '100svh' })
    expect(copyClass).toContain('absolute inset-0')
  })

  it('is the only thing that sizes the hero', () => {
    const hero = readFileSync('components/details-hero.tsx', 'utf8')
    expect(hero).toContain('style={box.section}')
    expect(hero).not.toMatch(/height: '100svh'/)
  })
})
