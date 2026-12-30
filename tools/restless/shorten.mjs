/**
 * Leaves steps out for as long as `fails(steps)` still says yes, and returns the shortest list found.
 * It starts with large pieces from the front, as the end is what matters. It stops at the time `end`.
 */
export async function shorten(steps, fails, end = Infinity) {
  let size = Math.ceil(steps.length / 2)
  while (steps.length > 1) {
    let shorter = false
    for (let at = 0; at < steps.length && steps.length > 1; ) {
      if (Date.now() >= end) return steps
      const rest = [...steps.slice(0, at), ...steps.slice(at + size)]
      if (rest.length && (await fails(rest))) {
        steps = rest
        shorter = true
      } else at += size
    }
    if (size === 1 && !shorter) break
    size = Math.max(1, Math.floor(size / 2))
  }
  return steps
}
