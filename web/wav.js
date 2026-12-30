// Rendering a mix to a WAV file.
import { breathe, mixPlan, planLanesEnd, planSeconds } from './wasm.js'

const BLOCK = 4096
// About 12 ms of work between pauses on a typical machine.
const BLOCKS_PER_SLICE = 16
const HEADER_BYTES = 44
// -100 dB. What rings on below this is cut from the end of an export.
const SILENCE = 1e-5
const FRAME_BYTES = 6
// The engine lets nothing ring for longer after a stop.
const TAIL_S = 30
const MAX_FRAMES = Math.floor((0xffffffff - HEADER_BYTES) / FRAME_BYTES)

/** Renders a whole arrangement and lets its effects ring out, without the delay they add at the start. The engine must already hold its samples. */
export async function renderMix(engine, plan, rate) {
  const frames = Math.round(planSeconds(plan) * rate)
  if (!frames) throw Error('There is nothing to export yet')
  if (frames > MAX_FRAMES) throw Error('The arrangement is too long for a WAV file')
  const code = engine.plan(mixPlan(plan))
  if (code) throw Error(`The engine refused the arrangement (code ${code})`)
  engine.x.bl_play(engine.handle, 0)
  const blocks = []
  // Frames still to leave out, before the first frame of the arrangement arrives.
  let early = engine.x.bl_latency(engine.handle)
  let peak = 0
  let length = 0
  // The end of the clips, or of the last sound after them.
  let end = frames
  async function add(size) {
    engine.render(size)
    const from = Math.min(early, size)
    early -= from
    const block = [engine.left.slice(from), engine.right.slice(from)]
    const kept = size - from
    for (const data of block) {
      for (let i = 0; i < kept; i++) {
        const level = Math.abs(data[i])
        peak = Math.max(peak, level)
        if (level > SILENCE) end = Math.max(end, length + i + 1)
      }
    }
    blocks.push(block)
    length += kept
    if (blocks.length % BLOCKS_PER_SLICE === 0) await breathe()
  }
  // Automation stands still once the song stops, so it plays on while there is some left for what still rings.
  const played = Math.max(frames, Math.min(MAX_FRAMES, Math.round(Math.min(planLanesEnd(plan), planSeconds(plan) + TAIL_S) * rate)))
  for (let left = played; left > 0; left -= BLOCK) await add(Math.min(BLOCK, left))
  engine.x.bl_stop(engine.handle)
  while ((engine.x.bl_ringing(engine.handle) || length < frames) && length < MAX_FRAMES) await add(Math.min(BLOCK, MAX_FRAMES - length))
  while (length > end) {
    const last = blocks.pop()
    length -= last[0].length
    if (length < end) {
      blocks.push(last.map((data) => data.slice(0, end - length)))
      break
    }
  }
  return { blocks, frames: end, peak }
}

/** The parts of a 24-bit stereo WAV file, scaled down only if the mix would clip. */
export async function encodeWav({ blocks, frames, peak }, rate) {
  const scale = 0x7fffff / Math.max(1, peak)
  const parts = [header(frames, rate)]
  for (const [left, right] of blocks) {
    const bytes = new Uint8Array(left.length * FRAME_BYTES)
    let to = 0
    for (let i = 0; i < left.length; i++) {
      for (const value of [left[i], right[i]]) {
        const word = Math.round(value * scale)
        bytes[to++] = word
        bytes[to++] = word >> 8
        bytes[to++] = word >> 16
      }
    }
    parts.push(bytes)
    if (parts.length % BLOCKS_PER_SLICE === 0) await breathe()
  }
  return parts
}

function header(frames, rate) {
  const view = new DataView(new ArrayBuffer(HEADER_BYTES))
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  const size = frames * FRAME_BYTES
  text(0, 'RIFF')
  view.setUint32(4, HEADER_BYTES - 8 + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // integer PCM
  view.setUint16(22, 2, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * FRAME_BYTES, true)
  view.setUint16(32, FRAME_BYTES, true)
  view.setUint16(34, 24, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  return new Uint8Array(view.buffer)
}
