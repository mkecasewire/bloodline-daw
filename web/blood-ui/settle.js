// Bloodline: the elements of the page are only for the keyboard and screen readers; the pointer does not reach them. Moving
// hundreds of them costs more than a frame has time for, so while they move on and on they stay and follow after it.
import { CTRL_OVERLAY, ROLE } from './abi.js'

const LONGEST_MS = 600
// Fewer controls that moved are no trouble, and may be what a person is changing.
const MANY = 8

export const isClip = (control) => !!control.value?.startsWith('\u0001clip')

/** Whether two controls say the same and lie in the same place. */
export const sameControl = (x, y) =>
  x === y || (x.id === y.id && x.role === y.role && x.flags === y.flags && x.name === y.name && x.value === y.value && x.rect.every((v, k) => v === y.rect[k]))
const alike = (a, b) => a.length === b.length && a.every((x, i) => sameControl(x, b[i]))

/** Whether the page may wait: what a person types in, what floats above the page and what has the focus is never late. */
function mayWait(controls, shown, focus) {
  if (controls.some((c) => c.flags & CTRL_OVERLAY) || shown.some((c) => c.flags & CTRL_OVERLAY)) return false
  const now = (list) => list.filter((c) => c.role === ROLE.textField || c.id === focus)
  return alike(now(controls), now(shown))
}

/** Whether many controls came or moved, as when a view scrolls. */
function scrolls(controls, seen) {
  const before = new Map(seen.map((c) => [c.id, c]))
  let moved = 0
  for (const c of controls) {
    const was = before.get(c.id)
    if (!was || c.rect.some((v, k) => v !== was.rect[k])) moved++
  }
  return moved >= MANY
}

/** Remembers when something moved last, and how long nothing has to move until it rests: 50 ms for each of `pictures`. A slow
 * computer may need longer than that for a single one, so there it is the time of that many. */
export function pace(now, pictures = 3) {
  const least = 50 * pictures
  let at = -Infinity, rest = least
  return {
    get rest() { return rest },
    moving: () => now() - at < rest,
    moved() {
      const gap = now() - at
      rest = gap > LONGEST_MS ? least : Math.min(LONGEST_MS, Math.max(least, pictures * gap, 0.7 * rest)) // Now and then two come close together.
      at = now()
    },
  }
}

/**
 * Returns a function that takes the controls of a frame and its focus, and gives the controls that the page should have now.
 * It calls `later(ms)` when the page has to ask again. Controls that did not change are the same objects as before.
 */
export function settling(later, now = () => performance.now()) {
  let shown = [], seen = [], focus = null
  // The same for the whole page.
  let page = [], last = []
  const clipPace = pace(now), pagePace = pace(now)
  const clipsWait = (controls, nextFocus) => {
    const clips = controls.filter(isClip)
    const moved = !alike(clips, seen)
    // One change is shown at once. Only what goes on moving waits.
    const waits = clips.length > 0 && shown.length > 0 && nextFocus === focus && clipPace.moving() && !alike(clips, shown)
    if (moved) {
      clipPace.moved()
      seen = clips
    }
    if (waits) later(clipPace.rest)
    else if (!alike(clips, shown)) shown = clips
    if (!clips.length) return controls
    const at = controls.indexOf(clips[0])
    return [...controls.slice(0, at), ...shown, ...controls.slice(at).filter((control) => !isClip(control))]
  }
  return (controls, nextFocus) => {
    const waits = nextFocus === focus && pagePace.moving() && !alike(controls, page) && mayWait(controls, page, nextFocus)
    if (scrolls(controls, last)) pagePace.moved()
    last = controls
    if (waits) {
      later(pagePace.rest)
      return page
    }
    page = clipsWait(controls, nextFocus)
    focus = nextFocus
    return page
  }
}
