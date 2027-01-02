import { describe, expect, it } from 'vitest'

import { serverOwner } from '../scripts/lib/dev-servers.mjs'

const MAIN = 'C:\\repo'
const TREE = 'C:\\repo\\.claude\\worktrees\\one'
const checkouts = [MAIN, TREE]
// A worktree's node_modules is a link to main's, and node prints the real path.
const SERVER = `node.exe ${MAIN}\\node_modules\\.pnpm\\next\\dist\\server\\lib\\start-server.js`
const launcher = (root: string) =>
  `node "${root}\\node_modules\\.bin\\\\..\\next\\dist\\bin\\next" dev`
const owner = (
  processes: Record<number, { parent: number; command: string }>,
  locks = new Map<number, string>(),
  known = checkouts
) =>
  serverOwner(1, {
    processes: new Map(
      Object.entries(processes).map(([pid, row]) => [Number(pid), row])
    ),
    checkouts: known,
    locks,
  })

describe('whose dev server is it', () => {
  // 2027-01-02: `pnpm dev:stop` in a worktree left its own server running, and
  // in main it would have stopped another session's.
  it.each([MAIN, TREE])('the one that launched it: %s', (root) => {
    expect(
      owner({
        1: { parent: 2, command: SERVER },
        2: { parent: 3, command: launcher(root) },
        3: { parent: 0, command: 'bash -c "pnpm dev"' },
      })
    ).toBe(root)
  })

  it('asks the lock file once the launcher is gone', () => {
    const orphan = { 1: { parent: 2, command: SERVER } }
    expect(owner(orphan, new Map([[1, TREE]]))).toBe(TREE)
  })

  // wrangler keeps no lock, and runs from its real path in main.
  it('does not guess when nothing says which checkout it was', () => {
    const orphan = { 1: { parent: 2, command: SERVER } }
    expect(owner(orphan)).toBeUndefined()
    expect(owner(orphan, new Map(), [MAIN])).toBe(MAIN)
  })

  it('leaves another project alone, whatever started it', () => {
    expect(
      owner({
        1: { parent: 2, command: 'node D:\\other\\node_modules\\next\\x.js' },
        2: { parent: 1, command: launcher(MAIN) },
      })
    ).toBeUndefined()
  })
})
