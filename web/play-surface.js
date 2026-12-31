// Follows fingers, a pen or the mouse on the surface to play. See "Playing on a surface" in docs/architecture.md.
import { PALM } from './blood-ui/touch.js'

// Up and down: how far a finger may tremble, and how much further it goes for the most.
const DOWN_SLOP = 8
const REACH = 56
/** With Snap, a finger that has not slid for so long rests, and its note settles on the key under it. */
export const REST_MS = 120
// Less than this is no slide, and a finger that rests has to go this far to bend again.
const CREEP = 2
const BREAK = 5
const GLIDE_STEPS = 6
const GLIDE_MS = 10

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/**
 * `element` is what the app is drawn on. `at(event, row)` says what lies under a pointer, null beside the surface: `{ pitch, place, velocity,
 * snap, modulation, x, y }` as in `app_surface_at`; `row` is the `y` where a finger began. `send` and `touch` take notes and moves as
 * `createNoteInput` gives them, and `modulate(value)` moves the wheel for all of them. `now()` is the audio clock.
 * Create it before the UI host, which must not see these pointers.
 */
export function createPlaySurface({ element, at, send, touch, modulate, now }) {
  const deviceId = 'surface'
  // Each pointer to the note it plays.
  const notes = new Map()
  // Pointers that began here belong to the surface until they are lifted, also after their note ended.
  const mine = new Set()
  let keys = 0
  let wheel = 0

  function turn() {
    const value = Math.max(0, ...[...notes.values()].map(({ up }) => up))
    if (value === wheel) return
    wheel = value
    modulate(value)
  }

  function end(id) {
    const note = notes.get(id)
    if (!note) return
    notes.delete(id)
    clearTimeout(note.timer)
    send({ type: 'off', pitch: note.pitch, velocity: 0, time: now(), channel: id, source: 'surface', deviceId })
    turn()
  }

  function releaseAll() {
    for (const id of [...notes.keys()]) end(id)
  }

  const finger = ({ bend, pressure }) => ({ bend, brightness: 0, pressure })
  const tell = (id, note) => touch({ pitch: note.pitch, finger: finger(note), time: now(), channel: id, deviceId })

  function begin(id, place) {
    end(id)
    const { pitch, x, y, snap, modulation } = place
    const note = { pitch, x, y, snap, modulation, under: pitch, offset: 0, bend: snap ? 0 : place.place - pitch, pressure: 0, up: 0, resting: snap, timer: 0 }
    notes.set(id, note)
    send({ type: 'on', pitch, velocity: place.velocity, time: now(), channel: id, source: 'surface', deviceId, finger: finger(note) })
  }

  // The finger rests: its note glides to the key under it.
  function settle(id, note) {
    note.resting = true
    const [from, to] = [note.bend, note.under - note.pitch]
    let step = 0
    const glide = () => {
      step += 1
      note.bend = clamp(from + ((to - from) * step) / GLIDE_STEPS, -48, 48)
      tell(id, note)
      if (step < GLIDE_STEPS) note.timer = setTimeout(glide, GLIDE_MS)
    }
    if (from !== to) glide()
  }

  function bend(id, note, { pitch, place, x }) {
    const at = place - note.pitch
    if (!note.snap) return clamp(at, -48, 48)
    note.under = pitch
    if (note.resting) {
      if (Math.abs(x - note.x) < BREAK) return note.bend
      // It goes on from what is heard, without a jump.
      note.resting = false
      note.offset = note.bend - at
    } else if (Math.abs(x - note.x) < CREEP) return clamp(at + note.offset, -48, 48)
    note.x = x
    clearTimeout(note.timer)
    note.timer = setTimeout(() => settle(id, note), REST_MS)
    return clamp(at + note.offset, -48, 48)
  }

  function move(id, note, event) {
    const place = at(event, note.y)
    if (!place) return end(id)
    const up = clamp((Math.abs(place.y - note.y) - DOWN_SLOP) / REACH, 0, 1)
    const before = [note.bend, note.pressure]
    note.bend = bend(id, note, place)
    if (note.modulation) {
      note.up = up
      turn()
    } else note.pressure = up
    if (note.bend !== before[0] || note.pressure !== before[1]) tell(id, note)
  }

  function onDown(event) {
    const id = event.pointerId
    // The pointer went up where nobody saw it.
    end(id)
    mine.delete(id)
    if (!keys || !element.contains(event.target) || (event.pointerType === 'mouse' && event.button !== 0)) return
    const place = at(event)
    if (!place) return
    event.preventDefault()
    event.stopPropagation()
    mine.add(id)
    // What was touched may be drawn again meanwhile, and its events would be lost.
    try {
      element.setPointerCapture(id)
    } catch {}
    if (event.pointerType !== 'touch' || Math.max(event.width || 0, event.height || 0) <= PALM) begin(id, place)
  }

  function onMove(event) {
    const id = event.pointerId
    if (!mine.has(id)) return
    if (event.pointerType !== 'touch' && !event.buttons) {
      end(id)
      mine.delete(id)
      return
    }
    event.stopPropagation()
    const note = notes.get(id)
    if (note) move(id, note, event)
  }

  function onEnd(event) {
    const id = event.pointerId
    if (!mine.delete(id)) return
    event.stopPropagation()
    end(id)
  }

  // Another element than ours loses the pointer at once, as the first touch of it gave it to what lay under the finger.
  const onLost = (event) => event.target === element && onEnd(event)
  const onHidden = () => {
    if (document.hidden) releaseAll()
  }

  // Pointers are caught before the host sees them. A blur caught that way would be that of any text field too.
  const heard = [
    [window, 'pointerdown', onDown, true], [window, 'pointermove', onMove, true], [window, 'pointerup', onEnd, true], [window, 'pointercancel', onEnd, true],
    [window, 'lostpointercapture', onLost, true], [window, 'blur', releaseAll], [window, 'pagehide', releaseAll], [document, 'visibilitychange', onHidden],
  ]
  for (const [target, ...how] of heard) target.addEventListener(...how)

  return {
    /** Which keys the surface has, 0 while it is closed; see `app_surface_keys`. Notes end when they change. */
    use(next) {
      if (next === keys) return
      keys = next
      releaseAll()
    },
    releaseAll,
    close() {
      releaseAll()
      for (const [target, ...how] of heard) target.removeEventListener(...how)
    },
  }
}
