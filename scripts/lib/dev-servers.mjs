/**
 * The checkout that started the server `pid`, or undefined for another project's.
 *
 * Its own command line cannot say: a worktree's node_modules is a link to main's,
 * and node prints the real path, so every server looks like main's. The launcher
 * above it was started through the link. When that has exited, `.next/dev/lock`
 * still names the server.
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
  let owner
  const seen = new Set()
  for (let at = pid; processes.has(at) && !seen.has(at);) {
    seen.add(at)
    const { parent, command } = processes.get(at)
    const line = command.toLowerCase()
    owner =
      checkouts.find((root) =>
        line.includes(`${root.toLowerCase()}\\node_modules\\`)
      ) ?? owner
    at = parent
  }
  return owner
}
