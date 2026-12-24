import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('styles/globals.css', 'utf8')

/** Every value a token is given, in file order: the dark page, then the light. */
const valuesOf = (token: string): string[] =>
  [...css.matchAll(new RegExp(`^\\s*--${token}:\\s*([^;]+);`, 'gm'))].map(
    (match) => match[1]
  )

/** WCAG relative luminance of an `H S% L%` token. */
function luminance(token: string): number {
  const [h, s, l] = token.split(/\s+/).map((part) => parseFloat(part))
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4)
}

function contrast(one: string, two: string): number {
  const [dark, light] = [luminance(one), luminance(two)].sort((a, b) => a - b)
  return (light + 0.05) / (dark + 0.05)
}

describe('error text', () => {
  const pages = valuesOf('background')
  const texts = valuesOf('destructive-text')

  it('has a colour of its own on both themes', () => {
    expect(pages).toHaveLength(2)
    expect(texts).toHaveLength(2)
    expect(css).toContain(
      '--text-color-destructive: hsl(var(--destructive-text))'
    )
  })

  it('reads at 4.5:1 on the page, dark and light', () => {
    texts.forEach((text, i) =>
      expect(contrast(text, pages[i])).toBeGreaterThanOrEqual(4.5)
    )
  })

  it('cannot go back to the fill colour, which fails on both', () => {
    valuesOf('destructive').forEach((fill, i) =>
      expect(contrast(fill, pages[i])).toBeLessThan(4.5)
    )
  })
})
