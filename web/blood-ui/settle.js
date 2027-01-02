// Bloodline: the elements of the page are only for the keyboard and screen readers; the pointer does not reach them. Moving
// hundreds of them costs more than a frame has time for, so while they move on and on they stay and follow after it.
import { CTRL_OVERLAY, ROLE } from './abi.js'

// What moves less often than this does not go on moving.
const SLOW_MS = 250
// Fewer controls that moved are no trouble, and may be what a person is changing.
const MANY = 8
// How long a value that goes on changing may be late, as those of meters and automated knobs are while the song plays.
const VALUES_MS = 250

export const isClip = (control) => !!control.value?.startsWith('\u0001clip')

/** Whether two controls say the same and lie in the same place. */
const sameControl = (x, y) =>
  x === y || (x.id === y.id && x.role === y.role && x.flags === y.flags && x.name === y.name && x.value === y.value && x.rect.every((v, k) => v === y.rect[k]))
const alike = (a, b) => a.length === b.length && a.every((x, i) => sameControl(x, b[i]))

/** Whether the page may wait: what a person types in, what floats above the page and what has the focus is never late. */
function mayWait(controls, shown, focus) {
  if (controls.some((c) => c.flags & CTRL_OVERLAY) || shown.some((c) => c.flags & CTRL_OVERLAY)) return false
  const now = (list) => list.filter((c) => c.role === ROLE.textField || c.id === focus)
  return alike(now(controls), now(shown))
}

/** Whether only values differ, and only such that may be late: not what a person types in, what floats above the page or what has
 * the focus. */
const valuesDiffer = (controls, shown, focus) => controls.length === shown.length && controls.every((c, i) => {
  const was = shown[i]
  return sameControl(c, was) || (sameControl({ ...c, value: was.value }, was) &&
    c.id !== focus && c.role !== ROLE.textField && !(c.flags & CTRL_OVERLAY))
})

/** Whether a view scrolls: many controls moved, and most of them by the same way. When a panel opens or the window changes, they
 * go to different places, and a person may press one of them next. */
function scrolls(controls, seen) {
  const before = new Map(seen.map((c) => [c.id, c.rect])), ways = new Map()
  let moved = 0
  for (const { id, rect } of controls) {
    const was = before.get(id)
    if (!was || rect.every((v, k) => v === was[k])) continue
    moved++
    const way = `${Math.round(rect[0] - was[0])} ${Math.round(rect[1] - was[1])}`
    ways.set(way, (ways.get(way) ?? 0) + 1)
  }
  return moved >= MANY && Math.max(...ways.values()) > moved / 2
}

/** Remembers when something moved last, and how long nothing has to move until it rests: 50 ms for each of `pictures`. A slow
 * computer may need longer than that for a single one, so once it goes on and on, it is the time of that many. */
export function pace(now, pictures = 3) {
  const least = 50 * pictures
  let at = -Infinity, rest = least, times = 0
  return {
    get rest() { return rest },
    moving: () => now() - at < rest,
    moved() {
      const gap = now() - at
      times = gap > SLOW_MS ? 0 : times + 1
      // Now and then two pictures come close together.
      rest = times < 3 ? least : Math.max(least, pictures * gap, 0.7 * rest)
      at = now()
    },
    /** What moved before counts no more. */
    stop() {
      at = -Infinity
      rest = least
      times = 0
    },
  }
}

/**
 * Returns a function that takes the controls of a frame, its focus and the size of the surface, and gives the controls that the
 * page should have now. Nothing waits when the size changes: everything lies somewhere else then, also if it all moved one way.
 * It calls `later(ms)` when the page has to ask again. Controls that did not change are the same objects as before.
 */
export function settling(later, now = () => performance.now()) {
  let shown = [], seen = [], focus = null, size = ''
  // The same for the whole page.
  let page = [], last = []
  const clipPace = pace(now), pagePace = pace(now)
  let valuesAt = -Infinity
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
  return (controls, nextFocus, nextSize = '') => {
    const resized = nextSize !== size
    size = nextSize
    if (resized) {
      clipPace.stop()
      pagePace.stop()
    }
    const waits = nextFocus === focus && pagePace.moving() && !alike(controls, page) && mayWait(controls, page, nextFocus)
    if (!resized && scrolls(controls, last)) pagePace.moved()
    last = controls
    if (waits) {
      later(pagePace.rest)
      return page
    }
    const next = clipsWait(controls, nextFocus)
    if (!resized && nextFocus === focus && !alike(next, page) && valuesDiffer(next, page, nextFocus)) {
      const left = valuesAt + VALUES_MS - now()
      if (left > 0) {
        later(left)
        return page
      }
      valuesAt = now()
    }
    page = next
    focus = nextFocus
    return page
  }
}
