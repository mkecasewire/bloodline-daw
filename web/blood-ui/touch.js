// What fingers and pens on the surface mean. It knows nothing of the page: events go in, actions come out.
//
// One finger moves what is made to be moved, and scrolls everywhere else. Two fingers scroll and zoom. Held still, a finger
// or a pen opens the menu. A pen takes hold of whatever it touches, as the mouse does.

/** What the app says about a place (`app_pointer`): what a finger that sets off there does. */
export const ZONE = { hold: 0, scroll: 1, sideways: 2, upright: 3, press: 4, pad: 5 }

/** Added to a zone where a finger is on a handle that the app draws, which keeps it. */
export const ON_HANDLE = 8

// Whatever can be pressed takes at least this many pixels each way for a finger.
const TARGET = 40
// Beside a small mark with nothing around it a finger may land this far from its edge.
const BESIDE = 16

/**
 * Where a finger that lands at x and y presses: there, or at the edge of the nearest small control beside it.
 * `controls` are those of the page, each with `rect` (left, top, width, height), `value` and whether it lies `over` the page.
 * What the finger hit itself keeps it, except that a larger control around small ones, such as a track header, gives way to them.
 */
export function aim(controls, x, y) {
  const beside = ([left, top, w, h]) => [Math.max(left - x, x - left - w, 0), Math.max(top - y, y - top - h, 0)]
  const inside = ([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h
  const size = (c) => c.rect[2] * c.rect[3]
  const hit = controls.filter((c) => inside(c.rect)).sort((a, b) => b.over - a.over || size(a) - size(b))[0]
  const around = ([left, top, w, h]) => !hit || (left >= hit.rect[0] && top >= hit.rect[1] && left + w <= hit.rect[0] + hit.rect[2] && top + h <= hit.rect[1] + hit.rect[3])
  let best = null, least = Infinity
  for (const c of controls) {
    const [, , w, h] = c.rect
    // The app itself widens the ends of clips.
    if (c === hit || !(w > 0 && h > 0) || c.value?.startsWith('\u0001clip') || (hit && c.over !== hit.over) || !around(c.rect)) continue
    const spare = !hit && w < TARGET && h < TARGET ? BESIDE : 0
    const [dx, dy] = beside(c.rect)
    if (dx > Math.max((TARGET - w) / 2, spare) || dy > Math.max((TARGET - h) / 2, spare)) continue
    const off = Math.hypot(dx, dy)
    if (off < least) [best, least] = [c.rect, off]
  }
  if (!best) return { x, y }
  const [left, top, w, h] = best
  const within = (v, from, size) => Math.min(Math.max(v, from + Math.min(1, size / 2)), from + size - Math.min(1, size / 2))
  return { x: within(x, left, w), y: within(y, top, h) }
}

/**
 * Where the press of a finger at x goes on a slider that jumps to the place that is pressed: to its handle, so that the finger moves it
 * from where it stands. Such a slider names the place of its handle, from 0 to 1, after its explanation (`describe_placed` in the app).
 */
export function grip({ rect: [left, , wide], value }, x) {
  const [, kind, , , , place] = value?.split('\u0001') ?? []
  // The very edge is outside.
  return kind === 'slider' && place ? left + Math.min(wide * place, wide - 1 / 16) : x
}

/** The controls that a finger can reach where these lie: what is over the page covers the rest, and while the page waits for a dialog, nothing else counts. */
export const reachable = (controls, modal) => (modal || controls.some((c) => c.over) ? controls.filter((c) => c.over) : controls)

/** Where the press of a finger at x and y goes: to the control that `aim` finds and, if that is a slider, to its handle. */
export function landing(controls, modal, x, y) {
  const to = aim(modal ? reachable(controls, true) : controls, x, y)
  const there = controls.filter(({ rect: [left, top, w, h] }) => to.x >= left && to.x < left + w && to.y >= top && to.y < top + h)
  const slider = reachable(there, modal).find((c) => c.value?.startsWith('\u0001slider'))
  return { x: slider ? grip(slider, to.x) : to.x, y: to.y }
}

/** Pixels a finger may tremble before it moves something. */
export const SLOP = 8
const PEN_SLOP = 4
/** Milliseconds until a still finger opens the menu. */
export const HOLD_MS = 500
// A palm often lands just after the pen was near.
const PEN_NEAR_MS = 1000
/** A touch wider than this, in pixels, is a palm. */
export const PALM = 70
// The distance between two fingers has to change by this before they zoom, so that scrolling with two does not.
const SPREAD = 16
const TWICE_MS = 350
const TWICE_PX = 28
// So long the app takes two presses for a double click.
const DOUBLE_MS = 400
// A finger that rests before it is lifted throws nothing.
const STILL_MS = 60

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Returns a function that takes an event and gives the actions it causes.
 *
 * An event is `{ type, id, x, y, t }`: type `down`, `move`, `up`, `cancel` (without an id, of all), or `time` once
 * HOLD_MS may have passed. `pen` marks a pen.
 * A `down` also has `zone` (see ZONE) and `wide`, the size of the touch.
 * An action is `[name, x, y, ...]`: `down`, `move`, `up` and `cancel` of a press, `menu`, `scroll` by dx and dy, `zoom` by a
 * factor, and `throw` with the speed in pixels a millisecond at which a scrolling finger was lifted.
 * `other(a, b)` tells whether there is a control at `b` that is not at `a`, so that a second tap there is not one at `a`.
 */
export function gestures(other = () => false) {
  // idle, wait (nothing decided), hold (the app has the press), scroll, two, rest (until all are lifted)
  let state = 'idle'
  let first = null
  let second = null
  let spread = 0
  let zooming = false
  let speed = { x: 0, y: 0, t: 0 }
  let tapped = null
  let penSeen = -Infinity
  // Fingers on the glass that count; those of a palm do not.
  const fingers = new Set()

  const rest = () => {
    state = fingers.size ? 'rest' : 'idle'
    first = second = null
  }
  const giveUp = () => {
    const held = state === 'hold'
    rest()
    return held ? [['cancel']] : []
  }
  const scrollTo = (e) => {
    const [dx, dy] = [e.x - first.x, e.y - first.y]
    const past = Math.max(1, e.t - speed.t)
    // Mostly the newest speed, with some of the one before against jumps.
    speed = { x: 0.7 * (dx / past) + 0.3 * speed.x, y: 0.7 * (dy / past) + 0.3 * speed.y, t: e.t }
    first = { ...first, x: e.x, y: e.y }
    return dx || dy ? [['scroll', e.x, e.y, dx, dy]] : []
  }

  function down(e) {
    if (e.pen) {
      const actions = giveUp()
      penSeen = e.t
      fingers.clear()
      fingers.add(e.id)
      state = 'hold'
      first = { ...e, from: e, still: true }
      return [...actions, ['down', e.x, e.y]]
    }
    if (e.wide > PALM || e.t - penSeen < PEN_NEAR_MS || (state === 'hold' && first.pen)) return []
    fingers.add(e.id)
    if (state === 'idle') {
      first = { ...e, from: e, still: true }
      speed = { x: 0, y: 0, t: e.t }
      state = e.zone === ZONE.press || e.zone === ZONE.pad ? 'hold' : 'wait'
      return state === 'hold' ? [['down', e.x, e.y]] : []
    }
    if (state === 'wait' || state === 'scroll') {
      second = e
      spread = far(first, second)
      zooming = false
      state = 'two'
    }
    return []
  }

  function moveTwo(e) {
    const middle = () => ({ x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 })
    const [before, wide] = [middle(), far(first, second)]
    if (e.id === first.id) first = { ...first, x: e.x, y: e.y }
    else second = { ...second, x: e.x, y: e.y }
    const [now, wider] = [middle(), far(first, second)]
    const actions = [['scroll', now.x, now.y, now.x - before.x, now.y - before.y]]
    if (!zooming && Math.abs(wider - spread) > SPREAD) zooming = true
    // Fingers that nearly touch would zoom wildly.
    if (zooming && wide > 24 && wider > 24) actions.push(['zoom', now.x, now.y, wider / wide])
    return actions
  }

  function move(e) {
    if (e.pen) penSeen = e.t
    if (state === 'two' && (e.id === first.id || e.id === second.id)) return moveTwo(e)
    if (!first || e.id !== first.id) return []
    if (state === 'hold') {
      if (first.still && far(e, first.from) > (first.pen ? PEN_SLOP : SLOP)) first.still = false
      return [['move', e.x, e.y]]
    }
    if (state === 'scroll') return scrollTo(e)
    if (state !== 'wait' || far(e, first.from) <= SLOP) return []
    const across = Math.abs(e.x - first.from.x) > Math.abs(e.y - first.from.y)
    const zone = first.from.zone
    if (zone === ZONE.hold || (zone === ZONE.sideways && across) || (zone === ZONE.upright && !across)) {
      state = 'hold'
      first.still = false
      // A drag soon after a tap is no double click, which a cancel makes the app forget.
      return [...(tapped && e.t - tapped.t <= DOUBLE_MS ? [['cancel']] : []), ['down', first.from.x, first.from.y], ['move', e.x, e.y]]
    }
    state = 'scroll'
    return scrollTo(e)
  }

  function up(e) {
    if (e.pen) penSeen = e.t
    if (!fingers.delete(e.id)) return []
    if (state === 'two' && (e.id === first.id || e.id === second.id)) {
      // The other finger goes on scrolling.
      first = e.id === first.id ? second : first
      second = null
      speed = { x: 0, y: 0, t: e.t }
      state = 'scroll'
      return []
    }
    if (state === 'rest' || !first || e.id !== first.id) {
      if (!fingers.size && state === 'rest') state = 'idle'
      return []
    }
    const was = state
    const { from } = first
    rest()
    if (was === 'hold') return [['up', e.x, e.y]]
    if (was === 'scroll') return e.t - speed.t < STILL_MS && Math.hypot(speed.x, speed.y) > 0.1 ? [['throw', e.x, e.y, speed.x, speed.y]] : []
    // Fingers are less exact than a mouse, so a second tap close by counts as one in the same place.
    const at = tapped && e.t - tapped.t < TWICE_MS && far(from, tapped) < TWICE_PX && !other(tapped, from) ? tapped : from
    tapped = { x: at.x, y: at.y, t: e.t }
    return [['down', at.x, at.y], ['up', at.x, at.y]]
  }

  function time(e) {
    if (!first?.still || e.t - first.from.t < HOLD_MS || (state !== 'wait' && !(state === 'hold' && (first.pen || first.from.zone === ZONE.pad)))) return []
    // Keys are held down to sound. Pads are too, but have a menu.
    if (first.from.zone === ZONE.press) return []
    const { x, y } = first.from
    return [...giveUp(), ['menu', x, y]]
  }

  function cancel(e) {
    // Everything ends, as when the window loses the focus.
    if (e.id === undefined) {
      fingers.clear()
      return giveUp()
    }
    if (!fingers.delete(e.id)) return []
    if (first?.id === e.id || second?.id === e.id) return giveUp()
    if (!fingers.size && state === 'rest') state = 'idle'
    return []
  }

  const steps = { down, move, up, cancel, time }
  return (e) => steps[e.type](e)
}
