import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Opening the filters took 640ms on a slowed phone CPU (live, 22 Dec 2026): the
// tap built every filter section, and because the page held the open flag it
// re-rendered the whole poster grid too. `pnpm tap:probe --only filters` is the
// measurement; this pins the two causes.
const read = (file: string) => readFileSync(`components/media/${file}`, 'utf8')

describe('opening the filters', () => {
  it('mounts the filter body after the panel has painted', () => {
    expect(read('filter-sheet.tsx')).toMatch(
      /\{bodyReady && \(\s*<FilterSidebar/
    )
  })

  it('does not re-render the page behind it', () => {
    expect(read('filtered-media-content.tsx')).not.toMatch(
      /isFilterOpen|isOpen=/
    )
  })
})
