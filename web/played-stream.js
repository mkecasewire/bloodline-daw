// The audio thread's side of an instrument in the companion that is played by hand. See "Playing by hand" in
// docs/architecture.md.

const HEAD = 48
const NOTE = 16
const MOVE = 16
/** The numbers of the wheels among the settings of a plugin. See docs/design/companion.md. */
export const MODULATION = 2 ** 31 + 1
export const BEND = 2 ** 31 + 129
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

const silent = (data, frames) => !data || new Float32Array(data, HEAD, frames * 2).every((x) => Math.abs(x) <= SILENCE)

/**
 * Asks for one block of sound in each block and plays it `lead` blocks later. A block that is not there in time leaves a short
 * gap, and all later ones come one block later, until a silence takes that back. `port` leads to `companion-worker.js`; `held` are keys to let go first.
 * `wheels` are those that the plugin has moved before, or undefined if the companion does not know them.
 */
export class PlayedStream {
  constructor({ port, rate, lead, bpm, beatsPerBar, held, wheels }) {
    Object.assign(this, { port, rate, bpm, beatsPerBar })
    this.wait = lead
    this.asked = this.next = this.at = 0
    this.notes = held.map((key) => ({ key, velocity: 0 }))
    this.held = new Set()
    // Where the hand has each wheel, and where the plugin has it: unknown for those that something else has moved.
    this.wheels = wheels && new Map([[BEND, 0.5], [MODULATION, 0]])
    this.known = new Map([[BEND, 0.5], [MODULATION, 0]])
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

  note(key, velocity, on) {
    // Velocity 0 would let go.
    this.notes.push({ key, velocity: on ? Math.max(velocity, 1 / 127) : 0 })
    if (on) this.held.add(key)
    else this.held.delete(key)
    this.resting = this.tail = 0
  }

  /** Bend from −1 to 1, modulation from 0 to 1. */
  turn(bend, modulation) {
    this.wheels?.set(BEND, Math.min(1, Math.max(0, (bend + 1) / 2))).set(MODULATION, Math.min(1, Math.max(0, modulation)))
  }

  /** The wheels that have moved, each in a straight line through the block. */
  moves(frames) {
    const list = []
    for (const [setting, value] of this.wheels ?? []) {
      const old = this.known.get(setting)
      if (old === value) continue
      if (old !== undefined && frames > 1) list.push({ at: 0, setting, value: old })
      list.push({ at: old === undefined ? 0 : frames - 1, setting, value })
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
    const { notes } = this
    const moves = this.moves(frames)
    const data = new ArrayBuffer(HEAD + frames * 8 + notes.length * NOTE + moves.length * MOVE)
    const view = new DataView(data)
    view.setUint32(12, frames, true)
    view.setFloat64(16, this.at, true)
    view.setFloat64(24, this.bpm, true)
    view.setFloat64(32, this.beatsPerBar, true)
    view.setUint32(40, moves.length, true)
    view.setUint32(44, notes.length, true)
    for (const [i, { key, velocity }] of notes.entries()) {
      const place = HEAD + frames * 8 + i * NOTE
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
    this.port.postMessage({ serial: this.asked++, data }, [data])
  }

  /**
   * Fills the next block. `at` is the place in the song where it plays, in frames, or undefined while the song is stopped.
   * False once the stream is over.
   */
  pull(left, right, at) {
    const frames = left.length
    this.at = at === undefined ? this.at + frames : at + this.lead * frames
    if (this.asked - this.next < MOST_WAITING) this.ask(frames)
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
    const busy = this.held.size > 0 || this.notes.length > 0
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
    this.notes = [...this.held].map((key) => ({ key, velocity: 0 }))
    this.turn(0, 0)
    if (this.notes.length || [...(this.wheels ?? [])].some(([setting, value]) => this.known.get(setting) !== value)) this.ask(1)
    this.port.close()
  }
}
