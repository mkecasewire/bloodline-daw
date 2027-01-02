// One instance of engine.wasm. Used by the audio thread and, for exports, by the page.
import { familiesIn, joinFamilies, usesFamilies } from './families.js'
import { CHUNK, alloc, instantiate, lend } from './wasm.js'

const MAX_BLOCK = 4096
// `HAND_WORDS` in engine/hand.blood.
const HAND_WORDS = 2048
// The same there.
const HELD_WORDS = 129
const MAX_METERS = 2 + 2 * 256

const NO_KEYS = []

export class Engine {
  /** Audio of the last `render`. Valid until the next call on this engine. */
  left = new Float32Array(0)
  right = this.left
  #outletLeft = this.left
  #outletRight = this.left

  constructor(module, rate) {
    const x = instantiate(module)
    // Whether it has the instruments of blood-sound.
    this.families = !!familiesIn(module)
    this.omitFamilies = WebAssembly.Module.customSections(module, 'omit-families').length > 0
    this.x = x
    this.handle = x.bl_open(rate)
    if (!this.handle) throw Error(`The audio engine does not support ${rate} Hz`)
    this.leftPtr = alloc(x, MAX_BLOCK * 4)
    this.rightPtr = alloc(x, MAX_BLOCK * 4)
    this.meterPtr = alloc(x, MAX_METERS * 4)
    this.chunkPtr = alloc(x, CHUNK * 4)
    this.inputPtr = alloc(x, MAX_BLOCK * 8)
    this.keysPtr = alloc(x, HAND_WORDS * 8)
    this.outletPtr = alloc(x, MAX_BLOCK * 8)
  }

  /** Copies what outlet `number` gave in the last `render` into `left` and `right`, or silence. See `bl_outlet`. */
  outlet(number, left, right) {
    const { length } = left
    this.x.bl_outlet_read(this.handle, number, this.outletPtr, length, this.outletPtr + 4 * MAX_BLOCK, length)
    const { buffer } = this.x.memory
    if (this.#outletLeft.buffer !== buffer || this.#outletLeft.length !== length) {
      this.#outletLeft = new Float32Array(buffer, this.outletPtr, length)
      this.#outletRight = new Float32Array(buffer, this.outletPtr + 4 * MAX_BLOCK, length)
    }
    left.set(this.#outletLeft)
    right.set(this.#outletRight)
  }

  /** The same for the second output. See `bl_second`. */
  second(left, right) {
    const { length } = left
    this.x.bl_second_read(this.handle, this.outletPtr, length, this.outletPtr + 4 * MAX_BLOCK, length)
    left.set(new Float32Array(this.x.memory.buffer, this.outletPtr, length))
    right.set(new Float32Array(this.x.memory.buffer, this.outletPtr + 4 * MAX_BLOCK, length))
  }

  /** Gives it the compiled families.wasm. */
  join(families) {
    if (!this.families) joinFamilies(this.x, families)
    this.families = true
  }

  /** Returns 0, or the engine's error code. With `late`, instruments that are not loaded yet are silent; only a confirmed export can omit them. */
  plan(words, late = false) {
    if (!late && !this.families && !this.omitFamilies && usesFamilies(words)) throw Error('The instruments of blood-sound have not been loaded.')
    return lend(this.x, [words], (ptr, length) => this.x.bl_plan(this.handle, ptr, length))
  }

  /** Adds a sample, silent until written. */
  begin(id, channels, frames) {
    return !!this.x.bl_sample_begin(this.handle, id, channels, frames)
  }

  /** Writes one chunk of every channel. */
  write(id, at, parts) {
    return parts.every((data, channel) => {
      new Float32Array(this.x.memory.buffer, this.chunkPtr, data.length).set(data)
      return !!this.x.bl_sample_write(this.handle, id, channel, at, this.chunkPtr, data.length)
    })
  }

  /** Adds a paged sample, silent until pieces are written and marked ready. */
  beginPaged(id, channels, frames, pieceFrames) {
    return !!this.x.bl_sample_begin_paged(this.handle, id, channels, frames, pieceFrames)
  }

  /** Writes one chunk of every channel of a paged sample piece. */
  writePiece(id, piece, at, parts) {
    return parts.every((data, channel) => {
      new Float32Array(this.x.memory.buffer, this.chunkPtr, data.length).set(data)
      return !!this.x.bl_sample_write_piece(this.handle, id, channel, piece, at, this.chunkPtr, data.length)
    })
  }

  /** Marks a written piece of a paged sample as ready to play. */
  readyPiece(id, piece) {
    return !!this.x.bl_sample_piece_ready(this.handle, id, piece)
  }

  /** Whether a clip was silent because a piece was not there. */
  missed() {
    return !!this.x.bl_sample_missed(this.handle)
  }

  /** Drops one piece of a paged sample to free memory. */
  dropPiece(id, piece) {
    return !!this.x.bl_sample_drop_piece(this.handle, id, piece)
  }

  /** Gives the next `render` the sound of input `number`. False while no track hears it. See `bl_input`. */
  hear(number, left, right) {
    const { length } = left
    const view = new Float32Array(this.x.memory.buffer, this.inputPtr, 2 * length)
    view.set(left)
    view.set(right, length)
    return !!this.x.bl_input(this.handle, number, this.inputPtr, length, this.inputPtr + 4 * length, length)
  }

  /** Gives the next `render` sound for a track that is played by hand outside the engine. See `bl_played`. */
  played(track, left, right) {
    const { length } = left
    const view = new Float32Array(this.x.memory.buffer, this.inputPtr, 2 * length)
    view.set(left)
    view.set(right, length)
    this.x.bl_played(this.handle, track, this.inputPtr, length, this.inputPtr + 4 * length, length)
  }

  /** Gives the next `render` what came back to the place of a device. See `bl_outside_give`. */
  giveOutside(device, left, right) {
    const { length } = left
    const view = new Float32Array(this.x.memory.buffer, this.inputPtr, 2 * length)
    view.set(left)
    view.set(right, length)
    this.x.bl_outside_give(this.handle, device, this.inputPtr, length, this.inputPtr + 4 * length, length)
  }

  /** Puts what left there in the last `render` into `outLeft` and `outRight`. Returns its place in the song in seconds, or −1. */
  takeOutside(device, frames) {
    const at = this.x.bl_outside_take(this.handle, device, this.inputPtr, frames, this.inputPtr + 4 * frames, frames)
    this.outLeft = new Float32Array(this.x.memory.buffer, this.inputPtr, frames)
    this.outRight = new Float32Array(this.x.memory.buffer, this.inputPtr + 4 * frames, frames)
    return at
  }

  /** Puts effects between keys played by hand and the instrument. Returns the keys that have to end. See `bl_note_effects`. */
  noteEffects(words) {
    const count = lend(this.x, [words], (ptr, length) => this.x.bl_note_effects(this.handle, ptr, length, this.keysPtr, HAND_WORDS)) >>> 0
    return count === 0xffffffff ? [] : [...new Float64Array(this.x.memory.buffer, this.keysPtr, count)]
  }

  /** What the effects make of the keys in the next `frames`, as `[key, velocity]`, with velocity 0 for a key that ends. */
  keys(frames) {
    const count = this.x.bl_note_keys(this.handle, frames, this.keysPtr, HAND_WORDS)
    if (!count) return NO_KEYS
    const words = new Float64Array(this.x.memory.buffer, this.keysPtr, 2 * count)
    return Array.from({ length: count }, (_, i) => [words[2 * i], words[2 * i + 1]])
  }

  /** What the Hold at this place among those effects plays now, as `bl_held_notes` writes it, or null if none is there. */
  held(place) {
    return this.x.bl_held_notes(this.handle, place, this.keysPtr, HELD_WORDS) ? new Float64Array(this.x.memory.buffer, this.keysPtr, HELD_WORDS) : null
  }

  /** What keys that repeat do in the next `frames`, as `[frame, key, velocity]`, with velocity 0 for one that ends. See `bl_repeat_hits`. */
  hits(frames) {
    const count = this.x.bl_repeat_hits(this.handle, frames, this.keysPtr, HAND_WORDS)
    if (!count) return NO_KEYS
    const words = new Float64Array(this.x.memory.buffer, this.keysPtr, 3 * count)
    return Array.from({ length: count }, (_, i) => [words[3 * i], words[3 * i + 1], words[3 * i + 2]])
  }

  /** Renders the next `frames` (up to 4096) into `left` and `right`. */
  render(frames, realtime = false) {
    // Exports need the room from the first frame. The worklet schedules its own steps.
    if (!realtime) while (this.x.bl_room_step?.(this.handle)) {}
    this.x.bl_render(this.handle, this.leftPtr, frames, this.rightPtr, frames)
    const { buffer } = this.x.memory
    if (this.left.buffer !== buffer || this.left.length !== frames) {
      this.left = new Float32Array(buffer, this.leftPtr, frames)
      this.right = new Float32Array(buffer, this.rightPtr, frames)
    }
  }

  /** Peaks since the last call, as a new array. */
  meters() {
    const count = this.x.bl_meters(this.handle, this.meterPtr, MAX_METERS)
    return new Float32Array(this.x.memory.buffer, this.meterPtr, count).slice()
  }
}
