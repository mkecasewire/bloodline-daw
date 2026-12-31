// Bloodline: a press on a place without a control leaves the keyboard with the whole surface. Tab then goes on from that
// place, as on any page, and not from the first control.

/**
 * The control from which Tab goes on after a press at `x`, `y`: the closest one. `lands` tells that it is itself the next one
 * in the direction of the key, `back` with Shift. `rects` are `[left, top, width, height]`. Null without controls.
 */
export function fromHere(rects, x, y, back) {
  let at = -1, least = Infinity
  rects.forEach(([left, top, w, h], i) => {
    const far = Math.hypot(Math.max(left - x, 0, x - left - w), Math.max(top - y, 0, y - top - h))
    if (far < least) [at, least] = [i, far]
  })
  if (at < 0) return null
  const [left, top] = rects[at]
  return { at, lands: (left > x || top > y) !== back }
}

/** Remembers the last press until one Tab has used it or a control has the keyboard. After that Tab starts at the first control again. */
export function pressPlace() {
  let place = null
  return {
    press: ({ clientX, clientY }) => { place = [clientX, clientY] },
    forget: () => { place = null },
    take: () => {
      const last = place
      place = null
      return last
    },
  }
}
