import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 20 search placeholders took 595ms of every second on a desktop: each block
// pulsed while its ::before swept, and Chrome runs that pair on the main thread
// every frame. Either animation alone goes to the compositor. The other half is
// `transition-all`, which eases whatever a later change happens to touch.

const sources = execSync('git ls-files app components', { encoding: 'utf8' })
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file))
const strings = (file: string) =>
  readFileSync(file, 'utf8').match(/(["'`])(?:(?!\1)[\s\S])*\1/g) ?? []

describe('placeholders run one animation each', () => {
  it('the shared Skeleton sweeps and does not also pulse', () => {
    const code = strings('components/ui/skeleton.tsx').join(' ')
    expect(code).toContain('before:animate-[shimmer')
    expect(code).not.toMatch(/(^|[\s'"`])animate-/)
  })

  it('no <Skeleton> is handed a second animation', () => {
    const doubled = sources.filter((file) =>
      /<Skeleton\b[^>]*[\s"'`]animate-/.test(readFileSync(file, 'utf8'))
    )
    expect(doubled).toEqual([])
  })
})

describe('a group of placeholders pulses as one element', () => {
  // The next-page cells sit loose in the results grid, with no wrapper to pulse.
  const LOOSE = 'components/loaders/grid-skeleton-cells.tsx'

  it('no repeated placeholder carries its own pulse', () => {
    const each = sources.filter(
      (file) =>
        file !== LOOSE &&
        /key=\{[^}]*\}\s+className="[^"]*animate-pulse/.test(
          readFileSync(file, 'utf8')
        )
    )
    expect(each).toEqual([])
  })

  it('the episode list has one pulse, not one per bar', () => {
    const code = strings('components/series/episodes.tsx').join('\n')
    expect(code.match(/animate-pulse/g)).toHaveLength(1)
  })
})

describe('transitions name what they ease', () => {
  it('nothing uses transition-all', () => {
    const lazy = sources.filter((file) =>
      strings(file).some((s) => /(^|[\s'"`:])transition-all\b/.test(s))
    )
    expect(lazy).toEqual([])
  })
})
