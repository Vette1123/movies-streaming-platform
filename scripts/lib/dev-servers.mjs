/**
 * The checkout that started the server `pid`, or undefined when it is another
 * project's or nothing says.
 *
 * Its own command line cannot say: a worktree's node_modules is a link to main's,
 * and node prints the real path, so every server looks like main's. `next dev`
 * names itself in `.next/dev/lock`. Otherwise the launcher above it says, since
 * it was started through the link. A path inside `.pnpm` is always a real path,
 * so it counts only when main is the one checkout there is.
 * ponytail: `node_modules/.bin/wrangler` typed in Git Bash resolves the link
 * itself and reads as main's; `pnpm preview` does not.
 *
 * @param {number} pid
 * @param {{
 *   processes: Map<number, { parent: number, command: string }>,
 *   checkouts: string[],
 *   locks: Map<number, string>,
 * }} known `locks` is the checkout whose dev lock names each pid.
 */
export function serverOwner(pid, { processes, checkouts, locks }) {
  if (locks.has(pid)) return locks.get(pid)
  const roots = checkouts.map((root) => [root, `${root}\\`.toLowerCase()])
  const lineOf = (at) => processes.get(at)?.command.toLowerCase() ?? ''
  if (!roots.some(([, prefix]) => lineOf(pid).includes(prefix)))
    return undefined

  const launchedFrom = (line) =>
    roots.find(
      ([, prefix]) =>
        line.includes(`${prefix}node_modules\\`) &&
        (roots.length === 1 || !line.includes(`${prefix}node_modules\\.pnpm\\`))
    )?.[0]
  let owner
  const seen = new Set()
  for (let at = pid; processes.has(at) && !seen.has(at);) {
    seen.add(at)
    owner = launchedFrom(lineOf(at)) ?? owner
    at = processes.get(at).parent
  }
  return owner
}
