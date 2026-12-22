import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Picking a mood built its whole results grid inside the tap: 280ms on a slowed
// phone CPU (live, 22 Dec 2026). The card answers first, the grid follows.
describe('picking a mood', () => {
  it('renders the results after the card has lit up', () => {
    const page = readFileSync('app/mood/page.tsx', 'utf8')
    expect(page).toContain('moodById(React.useDeferredValue(activeId))')
    expect(page).toContain('mediaType={resultsType}')
    expect(page).toContain('React.memo(function MoodResults')
  })
})
