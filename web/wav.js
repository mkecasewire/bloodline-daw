// Rendering a mix to a WAV file, and taking WAV files with many channels apart.
import { breathe, mixPlan, planLanesEnd, planSeconds } from './wasm.js'

const BLOCK = 4096
// About 12 ms of work between pauses on a typical machine.
const BLOCKS_PER_SLICE = 16
// As much for copying a file.
const FRAMES_PER_SLICE = 1 << 20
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
  const parts = [header({ rate, size: frames * FRAME_BYTES, channels: 2, bits: 24, code: 1 })]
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

function header({ rate, size, channels, bits, code }) {
  const view = new DataView(new ArrayBuffer(HEADER_BYTES))
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  const frameBytes = (channels * bits) / 8
  text(0, 'RIFF')
  view.setUint32(4, HEADER_BYTES - 8 + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, code, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * frameBytes, true)
  view.setUint16(32, frameBytes, true)
  view.setUint16(34, bits, true)
  text(36, 'data')
  view.setUint32(40, size, true)
  return new Uint8Array(view.buffer)
}

/** Where the audio of an uncompressed WAV file is and what it looks like, or null for any other file. */
function wavFormat(bytes) {
  const view = new DataView(bytes)
  const text = (at) => (at + 4 <= bytes.byteLength ? view.getUint32(at) : 0)
  if (text(0) !== 0x52494646 || text(8) !== 0x57415645) return null // 'RIFF', 'WAVE'
  let format = null
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const from = at + 8
    const size = Math.min(view.getUint32(at + 4, true), bytes.byteLength - from)
    if (text(at) === 0x666d7420 && size >= 16) { // 'fmt '
      const channels = view.getUint16(from + 2, true)
      const code = view.getUint16(from, true)
      format = {
        channels,
        rate: view.getUint32(from + 4, true),
        width: view.getUint16(from + 12, true) / channels,
        // The long header keeps the real code further on.
        code: code === 0xfffe && size >= 26 ? view.getUint16(from + 24, true) : code,
      }
    }
    if (text(at) === 0x64617461) return format && { ...format, from, size } // 'data'
    at = from + size + (size % 2)
  }
  return null
}

/**
 * Takes a WAV file with more than two channels apart into mono files, and passes any other file on as it is. Browsers
 * cannot be trusted with the former: Firefox makes noise of 24-bit 5.1, and WebKit can crash.
 */
export async function* monoFiles(bytes) {
  const { channels, rate, width, code, from, size } = wavFormat(bytes) ?? {}
  if (!(channels > 2) || ![1, 2, 3, 4, 8].includes(width) || (code !== 1 && code !== 3)) return yield bytes
  const source = new Uint8Array(bytes)
  const frames = Math.floor(size / (channels * width))
  for (let channel = 0; channel < channels; channel++) {
    const file = new Uint8Array(HEADER_BYTES + frames * width)
    file.set(header({ rate, size: frames * width, channels: 1, bits: width * 8, code }))
    let to = HEADER_BYTES
    for (let frame = 0; frame < frames; frame++) {
      const at = from + (frame * channels + channel) * width
      for (let i = 0; i < width; i++) file[to++] = source[at + i]
      if (frame % FRAMES_PER_SLICE === FRAMES_PER_SLICE - 1) await breathe()
    }
    yield file.buffer
  }
}
