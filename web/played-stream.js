// The audio thread's side of an instrument in the companion that is played by hand. See "Playing by hand" in
// docs/architecture.md.

import { clockIn } from './plugin-clock.js'

const HEAD = 48
const NOTE = 16
const MOVE = 16
/** The numbers of the wheels among the settings of a plugin. See docs/design/companion.md. */
export const PEDAL = 2 ** 31 + 64
export const MODULATION = 2 ** 31 + 1
export const BEND = 2 ** 31 + 129
export const PRESSURE = 2 ** 31 + 128
const SILENCE = 1e-5
// The stream ends when it was silent for this long with no key down, or so long after the last key.
const REST_S = 1
const TAIL_S = 10
// Answers that were never needed for this long make the next silence shorter, so that later sound comes sooner.
const WATCH_S = 0.5
// Without an answer for this long, the plugin has gone.
const STALL_S = 1
// The companion refuses more than 32 messages in waiting for one plugin.
const MOST_WAITING = 24
// The place in the song moves by a few blocks as the delay changes. Further away it is a jump.
const SLACK = MOST_WAITING * 128

// Plugins on a group are tried again after answers were there in time for this long, and twice as long after each new gap.
const AGAIN_S = 0.5
const MOST_AGAIN_S = 8

/**
 * The part of a curve that repeats at a time, `{ from, length, until }`, if one does. `round` has the time from which it repeats
 * without an end and how long that takes, and then for each part before: from when, how long, and until when.
 */
export function roundAt(round, time) {
  if (time >= round[0]) return { from: round[0], length: round[1], until: Infinity }
  // The last part that has begun.
  let [low, high] = [0, (round.length - 2) / 3]
  while (low < high) {
    const middle = (low + high) >> 1
    if (round[2 + middle * 3] <= time) low = middle + 1
    else high = middle
  }
  const [from, length, until] = round.slice(low * 3 - 1, low * 3 + 2)
  return low && time < until ? { from, length, until } : null
}

/**
 * The points of a plugin's lanes in `frames` from frame `at` on: `{ at, setting, value }`, with one on the first and the last
 * frame. `moves` has rows of `{ setting, points }`, seconds and value by turns, and lines are straight between them. With
 * `round`, as `roundAt` takes it, parts of a row repeat.
 */
export function movesIn(moves, at, frames, rate) {
  if (moves.some(({ round }) => round)) return moves.flatMap((row) => (row.round ? roundsIn(row, at, frames, rate) : movesIn([row], at, frames, rate)))
  const made = []
  for (const { setting, points } of moves) {
    const count = points.length / 2
    const frame = (i) => Math.round(points[i * 2] * rate)
    // The first point after a frame.
    const after = (place) => {
      let [low, high] = [0, count]
      while (low < high) {
        const middle = (low + high) >> 1
        if (frame(middle) <= place) low = middle + 1
        else high = middle
      }
      return low
    }
    const value = (place) => {
      const next = after(place)
      if (!next) return points[1]
      const old = points[next * 2 - 1]
      if (next === count) return old
      return old + ((points[next * 2 + 1] - old) * (place - frame(next - 1))) / (frame(next) - frame(next - 1))
    }
    const last = at + frames - 1
    const put = (place, x) => {
      if (made.at(-1)?.setting === setting && made.at(-1).at === place - at) made.pop()
      made.push({ at: place - at, setting, value: Math.min(1, Math.max(0, x)) })
    }
    put(at, value(at))
    for (let i = after(at); i < count && frame(i) <= last; i++) {
      // Before a jump the line ends one frame earlier.
      if (i + 1 < count && frame(i + 1) === frame(i)) {
        if (frame(i) - 1 > at) put(frame(i) - 1, points[i * 2 + 1])
        continue
      }
      put(frame(i), points[i * 2 + 1])
    }
    if (last > at) put(last, value(last))
  }
  return made
}

/** The points of one row that goes round, piece by piece: each round reads the same points. */
function roundsIn({ setting, points, round }, at, frames, rate) {
  const made = []
  for (let place = at; place < at + frames; ) {
    // The part that repeats here, or the next one. Up to the end of its first round nothing does. Half a frame more, as frames are rounded.
    const part = roundAt(round, (place + 0.5) / rate)
    const next = round.findIndex((time, i) => i % 3 === 2 && time * rate > place)
    const { from, length, until } = part ?? (next < 0 ? { from: round[0], length: round[1], until: Infinity } : { from: round[next], length: round[next + 1], until: round[next + 2] })
    const count = Math.max(0, Math.floor((place - Math.round(from * rate)) / (length * rate)))
    const shift = Math.round(count * length * rate)
    let end = Math.min(Math.round((from + (count + 1) * length) * rate), Math.round(until * rate))
    end = Math.max(place + 1, Math.min(at + frames, end))
    for (const move of movesIn([{ setting, points }], place - shift, end - place, rate)) made.push({ ...move, at: move.at + place - at })
    place = end
  }
  return made
}

/**
 * The key switches of the last playing style before a frame, as the plugin has to hear them after a jump: `{ key, velocity, held }`,
 * `held` if the key is still down then.
 */
export function styleBefore(presses, frame) {
  const found = []
  for (let i = after(presses, frame) - 1; i >= 0; i--) {
    const { at, key, velocity, style } = presses[i]
    if (found.length && at < found[0].at) break
    if (style) found.unshift({ at, key, velocity, held: holds(presses, key, frame) })
  }
  return found
}

const silent = (data, frames) => !data || new Float32Array(data, HEAD, frames * 2).every((x) => Math.abs(x) <= SILENCE)

/**
 * Asks for one block of sound in each block and plays it `lead` blocks later. A block that is not there in time leaves a short
 * gap, and all later ones come one block later, until a silence takes that back. `port` leads to `companion-worker.js`; `held` are keys to let go first.
 * `wheels` are those that the plugin has moved before, or undefined if the companion does not know them. `lanes` has those of each
 * plugin, as `movesIn` takes them, for while the song plays, and `clock` is what `clockOf` returns.
 */
export class PlayedStream {
  constructor({ port, rate, lead, bpm, beatsPerBar, clock, held, wheels, lanes = [[]] }) {
    Object.assign(this, { port, rate, bpm, beatsPerBar, clock, lanes })
    this.playing = false
    this.wait = lead
    this.asked = this.next = this.at = 0
    this.notes = held.map((key) => ({ at: 0, key, velocity: 0 }))
    this.held = new Set()
    // The notes of the song, the keys that they hold, and the frame up to which they were asked for.
    this.song = null
    this.sung = new Set()
    this.upTo = undefined
    // Where the hand has each wheel, and where the plugin has it: unknown for those that something else has moved.
    this.known = new Map([[BEND, 0.5], [MODULATION, 0], [PRESSURE, 0], [PEDAL, 0]])
    this.wheels = wheels && new Map(this.known)
    for (const setting of wheels ?? []) this.known.delete(setting)
    this.answers = new Map()
    this.resting = this.tail = this.stalled = 0
    this.watch()
    this.last = [0, 0]
    this.cut = false
    port.onmessage = ({ data }) => this.answers.set(data.serial, data.data)
  }

  /** Blocks between a key and its sound. */
  get lead() {
    return this.asked - this.next + this.wait
  }

  /** `at` is the frame in the next block. */
  note(key, velocity, on, at = 0) {
    // Velocity 0 would let go.
    if (on) {
      this.press(key, Math.max(velocity, 1 / 127), at)
      this.held.add(key)
    } else {
      this.held.delete(key)
      // The song still holds it.
      if (!this.sung.has(key)) this.notes.push({ at, key, velocity: 0 })
    }
    this.resting = this.tail = 0
  }

  /** Starts a key again if the hand or the song holds it already. */
  press(key, velocity, at) {
    if (this.held.has(key) || this.sung.has(key)) this.notes.push({ at, key, velocity: 0 })
    this.notes.push({ at, key, velocity })
  }

  /**
   * Plays the notes of the song too while it plays, or no longer with null: `{ presses, loop, early }`. `presses` are as from
   * `pressesOf`, `loop` has `{ start, end }` in frames or is null, and the plugins answer `early` frames late.
   */
  sing(song) {
    this.song = song
    for (const key of this.sung) if (!song || !holds(song.presses, key, this.upTo)) this.unsing(key, 0)
  }

  unsing(key, at) {
    this.sung.delete(key)
    if (!this.held.has(key)) this.notes.push({ at, key, velocity: 0 })
  }

  unsingAll(at = 0) {
    for (const key of this.sung) this.unsing(key, at)
  }

  /** Adds what the song presses in the next block, which is heard at frame `at`; `here` is where the song is. */
  follow(at, here, frames) {
    const { presses, loop, early } = this.song
    const inside = loop && here < loop.end
    const length = inside ? loop.end - loop.start : 0
    let to = at + this.lead * frames + early
    if (inside && to >= loop.end) to = loop.start + ((to - loop.start) % length)
    let behind = to - this.upTo
    if (inside && Math.abs(behind) > length / 2) behind -= Math.sign(behind) * length
    if (!(Math.abs(behind) <= SLACK)) {
      this.unsingAll()
      // What was too soon to ask for in time comes late, rather than not at all.
      this.upTo = Math.max(Math.min(at, to), to - SLACK)
      behind = to - this.upTo
      this.style(presses, 0, frames)
      // Long notes start in the middle, as in the engine.
      for (const { key, velocity, style } of sounding(presses, this.upTo, this.rate)) if (!style) this.start(key, velocity, 0)
    }
    let left = behind + frames
    while (left > 0) {
      const wraps = inside && this.upTo < loop.end && this.upTo + left >= loop.end
      const end = wraps ? loop.end : this.upTo + left
      const place = (frame) => Math.min(frames - 1, Math.max(0, frames - left + frame - this.upTo))
      for (let i = after(presses, this.upTo); i < presses.length && presses[i].at < end; i++) {
        const { at: frame, key, velocity } = presses[i]
        if (velocity) this.start(key, velocity, place(frame))
        else if (this.sung.has(key)) this.unsing(key, place(frame))
      }
      left -= end - this.upTo
      this.upTo = end
      if (!wraps) break
      this.unsingAll(Math.min(frames - 1, Math.max(0, frames - left)))
      this.upTo = loop.start
      this.style(presses, Math.min(frames - 1, Math.max(0, frames - left)), frames)
      for (const { key, velocity, style } of sounding(presses, this.upTo, this.rate)) if (!style) this.start(key, velocity, Math.min(frames - 1, Math.max(0, frames - left)))
    }
  }

  /** A key of the song goes down. */
  start(key, velocity, at) {
    this.press(key, velocity, at)
    this.sung.add(key)
  }

  /** Sends the playing style that holds at `upTo` once more. */
  style(presses, at, frames) {
    for (const { key, velocity, held } of styleBefore(presses, this.upTo)) {
      if (held) this.start(key, velocity, at)
      else this.notes.push({ at, key, velocity }, { at: frames - 1, key, velocity: 0 })
    }
  }

  /** A controller that a playing style moves by hand, from 0 to 1. */
  control(setting, value) {
    this.wheels?.set(setting, Math.max(0, Math.min(1, value)))
  }

  /** Bend from −1 to 1, modulation and pressure from 0 to 1. */
  turn(bend, modulation, pressure) {
    this.wheels?.set(BEND, Math.min(1, Math.max(0, (bend + 1) / 2))).set(MODULATION, Math.min(1, Math.max(0, modulation))).set(PRESSURE, Math.min(1, Math.max(0, pressure)))
  }

  /** The pedal changes on the same frame as the keys, without a ramp. */
  pedal(value) {
    this.wheels?.set(PEDAL, Math.max(0, Math.min(1, value)))
  }

  /** The wheels that have moved, each in a straight line through the block. */
  moves(frames) {
    const list = []
    for (const [setting, value] of this.wheels ?? []) {
      const old = this.known.get(setting)
      if (old === value) continue
      const ramp = (setting === BEND || setting === MODULATION || setting === PRESSURE) && old !== undefined && frames > 1
      if (ramp) list.push({ at: 0, setting, value: old })
      list.push({ at: ramp ? frames - 1 : 0, setting, value })
      this.known.set(setting, value)
    }
    return list
  }

  watch() {
    this.watched = 0
    this.spare = Infinity
  }

  /** Leaves out silent blocks if later ones have always been there early, except for one to be safe. */
  hurry(frames) {
    this.spare = Math.min(this.spare, this.answers.size)
    this.watched += frames
    if (this.watched < WATCH_S * this.rate) return
    while (this.spare > 1 && silent(this.answers.get(this.next), frames)) {
      this.answers.delete(this.next++)
      this.spare--
    }
    if (this.spare <= 1) this.watch()
  }

  ask(frames) {
    // Those of the hand and of the song, in order.
    const notes = this.notes.sort((a, b) => a.at - b.at)
    const [first, ...others] = this.lanes.map((lanes) => (this.playing ? movesIn(lanes, this.at, frames, this.rate) : []))
    const clock = this.playing ? clockIn(this.clock, this.at, frames, this.rate) : []
    const moves = [...this.moves(frames), ...first, ...clock]
    const data = new ArrayBuffer(HEAD + frames * 8 + notes.length * NOTE + moves.length * MOVE)
    const view = new DataView(data)
    view.setUint32(12, frames, true)
    view.setFloat64(16, this.at, true)
    view.setFloat64(24, this.bpm, true)
    view.setFloat64(32, this.beatsPerBar, true)
    view.setUint32(40, moves.length, true)
    view.setUint32(44, notes.length, true)
    for (const [i, { at, key, velocity }] of notes.entries()) {
      const place = HEAD + frames * 8 + i * NOTE
      view.setUint32(place, at, true)
      view.setUint32(place + 4, key, true)
      view.setFloat32(place + 8, velocity, true)
    }
    for (const [i, { at, setting, value }] of moves.entries()) {
      const place = HEAD + frames * 8 + notes.length * NOTE + i * MOVE
      view.setUint32(place, at, true)
      view.setUint32(place + 4, setting, true)
      view.setFloat64(place + 8, value, true)
    }
    this.notes = []
    const later = others.map((moves) => packMoves([...moves, ...clock]))
    const message = { serial: this.asked++, data, moves: later }
    if (this.sides && frames > 1) this.pending = { message, frames }
    else this.port.postMessage(message, [data, ...later])
  }

  // The keys go out in this same quantum, once its side inputs are available.
  after() {
    if (!this.pending) return
    const { message, frames } = this.pending
    this.pending = undefined
    this.sides.send(this.port, message, frames)
  }

  /**
   * Fills the next block. `at` is the place in the song where it plays, in frames, or undefined while the song is stopped.
   * With `waits` more notes may come without a key, so silence does not end the stream. `transport` is where the song is, which is
   * before `at` if effects look ahead. False once it is over.
   */
  pull(left, right, at, waits = false, transport = at) {
    const frames = left.length
    waits ||= !!this.song
    if (this.song && at !== undefined) this.follow(at, transport, frames)
    else if (this.upTo !== undefined) {
      this.unsingAll()
      this.upTo = undefined
    }
    this.playing = at !== undefined
    this.at = at === undefined ? this.at + frames : this.sides ? at : at + this.lead * frames
    if (this.asked - this.next < MOST_WAITING) this.ask(frames)
    // They are late already.
    else for (const note of this.notes) note.at = 0
    const here = !this.wait && this.answers.has(this.next)
    const data = here && this.answers.get(this.next)
    left.fill(0)
    right.fill(0)
    if (data) {
      left.set(new Float32Array(data, HEAD, frames))
      right.set(new Float32Array(data, HEAD + frames * 4, frames))
    }
    if (here) {
      this.answers.delete(this.next++)
      this.hurry(frames)
    } else {
      if (this.wait) this.wait--
      this.watch()
    }
    this.stalled = here || !this.asked ? 0 : this.stalled + frames
    this.smooth([left, right], !!data)
    const loud = left.some((x) => Math.abs(x) > SILENCE) || right.some((x) => Math.abs(x) > SILENCE)
    const busy = waits || this.held.size > 0 || this.notes.length > 0
    this.tail = busy ? 0 : this.tail + frames
    this.resting = busy || loud || !here ? 0 : this.resting + frames
    return this.stalled < STALL_S * this.rate && this.resting < REST_S * this.rate && this.tail < TAIL_S * this.rate
  }

  /** A gap fades out from the last sample and in again. */
  smooth(sides, here) {
    for (const [side, data] of sides.entries()) {
      if (!here && this.last[side]) for (let i = 0; i < data.length; i++) data[i] = this.last[side] * (1 - (i + 1) / data.length)
      if (here && this.cut) for (let i = 0; i < data.length; i++) data[i] *= (i + 1) / data.length
      this.last[side] = data.at(-1)
    }
    this.cut = !here
  }

  /** Lets go of what is still down, wheels too. */
  end() {
    // A key let go since the last block still needs its queued release.
    for (const key of [...this.sung, ...this.notes.map((note) => note.key)]) this.held.add(key)
    this.notes = [...this.held].map((key) => ({ at: 0, key, velocity: 0 }))
    this.turn(0, 0, 0)
    this.pedal(0)
    if (this.notes.length || [...(this.wheels ?? [])].some(([setting, value]) => this.known.get(setting) !== value)) this.ask(1)
    this.sides?.close()
    this.port.close()
  }
}

/** The place of the first press from a frame on. */
function after(presses, frame) {
  let [low, high] = [0, presses.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (presses[middle].at < frame) low = middle + 1
    else high = middle
  }
  return low
}

/** Whether a key is down just before a frame. */
function holds(presses, key, frame) {
  for (let i = after(presses, frame) - 1; i >= 0; i--) if (presses[i].key === key) return presses[i].velocity > 0
  return false
}

/** The notes of at least a second that a frame lies in. */
function sounding(presses, frame, least) {
  const down = new Map()
  const place = after(presses, frame)
  for (const press of presses.slice(0, place)) press.velocity ? down.set(press.key, press) : down.delete(press.key)
  const all = []
  for (let i = place; i < presses.length && down.size; i++) {
    const { at, key } = presses[i]
    const press = down.get(key)
    if (press && at > frame && at - press.at >= least) all.push(press)
    down.delete(key)
  }
  return all
}

/** The moves of a block as a companion takes them. */
function packMoves(moves) {
  const view = new DataView(new ArrayBuffer(moves.length * MOVE))
  for (const [i, { at, setting, value }] of moves.entries()) {
    view.setUint32(i * MOVE, at, true)
    view.setUint32(i * MOVE + 4, setting, true)
    view.setFloat64(i * MOVE + 8, value, true)
  }
  return view.buffer
}

/**
 * The audio thread's side of plugins on a group, a return or the main track that is mixed live. What leaves the engine at the place of
 * `device` goes to the companion and comes back exactly `lead` blocks later. Where nothing is there in time the engine plays on without
 * the plugins, and `late(times)` hears of it. `moves` has the lanes of each plugin, as `movesIn` takes them.
 */
export class BusStream {
  constructor({ device, port, rate, lead, bpm, beatsPerBar, clock, moves, late }) {
    Object.assign(this, { device, port, rate, lead, bpm, beatsPerBar, clock, moves, late })
    this.block = this.unanswered = this.misses = this.streak = 0
    this.wanted = 1
    this.heard = false
    // The blocks that left and are not due yet, and their answers.
    this.sent = new Set()
    this.answers = new Map()
    port.onmessage = ({ data: { serial, data } }) => {
      this.unanswered--
      if (this.sent.has(serial)) this.answers.set(serial, data)
    }
  }

  /** Before a block is rendered: gives the engine what is due. */
  before(engine, frames) {
    const due = this.block - this.lead
    const data = this.answers.get(due)
    this.answers.delete(due)
    if (!this.sent.delete(due)) return
    if (!data || data.byteLength < HEAD + frames * 8) {
      this.streak = 0
      if (!this.heard) return
      this.heard = false
      this.wanted = Math.min(MOST_AGAIN_S, AGAIN_S * 2 ** this.misses++) * (this.rate / frames)
      return this.late(this.misses)
    }
    if (++this.streak < this.wanted) return
    this.heard = true
    engine.giveOutside(this.device, new Float32Array(data, HEAD, frames), new Float32Array(data, HEAD + frames * 4, frames))
  }

  /** After it was rendered: sends what left. */
  after(engine, frames) {
    const serial = this.block++
    if (this.unanswered >= MOST_WAITING) return
    const seconds = engine.takeOutside(this.device, frames)
    if (seconds < 0) return
    const at = Math.round(seconds * this.rate)
    const clock = clockIn(this.clock, at, frames, this.rate)
    const [first, ...others] = this.moves.map((moves) => packMoves([...movesIn(moves, at, frames, this.rate), ...clock]))
    const data = new ArrayBuffer(HEAD + frames * 8 + first.byteLength)
    const view = new DataView(data)
    view.setUint32(12, frames, true)
    view.setFloat64(16, at, true)
    view.setFloat64(24, this.bpm, true)
    view.setFloat64(32, this.beatsPerBar, true)
    view.setUint32(40, first.byteLength / MOVE, true)
    new Float32Array(data, HEAD, frames).set(engine.outLeft)
    new Float32Array(data, HEAD + frames * 4, frames).set(engine.outRight)
    new Uint8Array(data).set(new Uint8Array(first), HEAD + frames * 8)
    this.unanswered++
    this.sent.add(serial)
    const message = { serial, data, moves: others }
    if (this.sides) this.sides.send(this.port, message, frames)
    else this.port.postMessage(message, [data, ...others])
  }

  end() {
    this.sides?.close()
    this.port.close()
  }
}
