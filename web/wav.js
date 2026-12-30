// Rendering a mix to a WAV file.
import { breathe, mixPlan, planSeconds } from './wasm.js'

const BLOCK = 4096
// About 12 ms of work between pauses on a typical machine.
const BLOCKS_PER_SLICE = 16
const HEADER_BYTES = 44
const FRAME_BYTES = 6
const MAX_FRAMES = Math.floor((0xffffffff - HEADER_BYTES) / FRAME_BYTES)

/** Renders a whole arrangement. The engine must already hold its samples. */
export async function renderMix(engine, plan, rate) {
  const frames = Math.round(planSeconds(plan) * rate)
  if (!frames) throw Error('There is nothing to export yet')
  if (frames > MAX_FRAMES) throw Error('The arrangement is too long for a WAV file')
  const code = engine.plan(mixPlan(plan))
  if (code) throw Error(`The engine refused the arrangement (code ${code})`)
  engine.x.bl_play(engine.handle, 0)
  const blocks = []
  let peak = 0
  for (let at = 0; at < frames; at += BLOCK) {
    engine.render(Math.min(BLOCK, frames - at))
    const block = [engine.left.slice(), engine.right.slice()]
    for (const data of block) for (const value of data) peak = Math.max(peak, Math.abs(value))
    blocks.push(block)
    if (blocks.length % BLOCKS_PER_SLICE === 0) await breathe()
  }
  return { blocks, frames, peak }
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
