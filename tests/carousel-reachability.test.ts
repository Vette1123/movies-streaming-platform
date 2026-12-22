import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The carousel marks off-stage slides unreachable on every frame of its spring.
// The answer changes about twice a swipe, so the rest of the writes are waste.
describe('carousel reachability', () => {
  it('writes to a slide only when its answer changed', () => {
    const source = readFileSync('components/carousel.tsx', 'utf8')
    const guard = source.indexOf('if (el.inert === !reachable')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(source.indexOf("el.toggleAttribute('inert'"))
  })
})
