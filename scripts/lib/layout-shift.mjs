/**
 * Google's CLS: the worst burst of shifts, gaps under 1s, 5s at most.
 * @param {{ value: number, at: number }[]} shifts in the order they happened
 */
export function worstWindow(shifts) {
  let worst = 0
  let sum = 0
  let first = 0
  let last = -Infinity
  for (const { value, at } of shifts) {
    if (at - last > 1000 || at - first > 5000) {
      sum = 0
      first = at
    }
    sum += value
    last = at
    worst = Math.max(worst, sum)
  }
  return worst
}
