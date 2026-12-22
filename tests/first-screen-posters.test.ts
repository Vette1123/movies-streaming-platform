import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// On a phone the first poster is the largest thing /movies paints, and it was
// lazy with no priority. The prerendered grid and the hydrated one must agree,
// or hydration undoes it.
describe('the first posters of a browse page', () => {
  it.each(['media-list-fallback.tsx', 'filtered-media-content.tsx'])(
    '%s fetches them first',
    (file) => {
      expect(readFileSync(`components/media/${file}`, 'utf8')).toMatch(
        /posterPriority=\{[^}]*< FIRST_SCREEN_POSTERS/
      )
    }
  )

  it('a card without the flag stays lazy', () => {
    const card = readFileSync('components/card.tsx', 'utf8')
    expect(card).toContain('posterPriority = false')
    expect(card).toContain("loading={posterPriority ? 'eager' : 'lazy'}")
    expect(card).toContain("fetchPriority={posterPriority ? 'high' : 'auto'}")
  })
})
