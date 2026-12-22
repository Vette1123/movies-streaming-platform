import { worstWindow } from '@/scripts/lib/layout-shift.mjs'
import { expect, it } from 'vitest'

it('sums shifts that come together and never ones a second apart', () => {
  expect(worstWindow([])).toBe(0)
  expect(
    worstWindow([
      { value: 0.1, at: 100 },
      { value: 0.2, at: 900 },
      { value: 0.25, at: 2500 },
    ])
  ).toBeCloseTo(0.3)
})

it('closes a burst after five seconds, as Google does', () => {
  const steady = Array.from({ length: 10 }, (_, i) => ({
    value: 0.1,
    at: i * 900,
  }))
  expect(worstWindow(steady)).toBeCloseTo(0.6)
})
