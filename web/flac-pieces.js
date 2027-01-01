// Import native FLAC with the engine's streaming decoder. Only a compressed slice and the current
// block cross the wasm boundary. The consumer decides when to read the next block.
import { lend, pull } from './wasm.js'

const MORE = 0, AUDIO = 1, END = 2
const INPUT = 256 * 1024

function push(x, handle, bytes) {
  if (!lend(x, [bytes], (p, n) => x.bl_flac_dec_push(handle, p, n))) throw Error('Could not read FLAC data')
}

// The four-byte marker, four-byte metadata header and 34 bytes of STREAMINFO are sufficient.
// Close this handle before handing back the source, even if the caller decides against importing.
function streamInfo(x, header) {
  const handle = x.bl_flac_dec_open()
  if (!handle) throw Error('Could not open FLAC decoder')
  try {
    push(x, handle, header)
    const info = x.bl_flac_dec_step(handle) === MORE && pull(x, Uint32Array, (p, n) => x.bl_flac_dec_info(handle, p, n), 5)
    if (info.length !== 5) throw Error('Invalid FLAC header')
    return info
  } finally {
    x.bl_flac_dec_close(handle)
  }
}

async function* decode(x, blob) {
  const handle = x.bl_flac_dec_open()
  if (!handle) throw Error('Could not open FLAC decoder')
  let at = 0, finished = false
  try {
    for (;;) {
      const state = x.bl_flac_dec_step(handle)
      if (state === END) return
      if (state === AUDIO) {
        yield pull(x, Int32Array, (p, n) => x.bl_flac_dec_take(handle, p, n))
      } else if (state !== MORE || finished) {
        throw Error('Damaged or incomplete FLAC audio')
      } else if (at === blob.size) {
        if (!x.bl_flac_dec_finish(handle)) throw Error('Could not finish FLAC decoding')
        finished = true
      } else {
        const end = Math.min(blob.size, at + INPUT)
        const bytes = new Uint8Array(await blob.slice(at, end).arrayBuffer())
        if (bytes.length !== end - at) throw Error('Incomplete FLAC data')
        push(x, handle, bytes)
        at = end
      }
    }
  } finally {
    x.bl_flac_dec_close(handle)
  }
}

/** Describes a FLAC file and yields one block of planar audio at a time. Other formats return null. */
export async function flacSource(x, blob) {
  const header = new Uint8Array(await blob.slice(0, 42).arrayBuffer())
  if (header[0] !== 0x66 || header[1] !== 0x4c || header[2] !== 0x61 || header[3] !== 0x43) return null
  const [rate, count, bits, lo, hi] = streamInfo(x, header)
  let frames = lo + hi * 2 ** 32
  // Recorders that cannot seek can leave the length unset. Count once without keeping the sound.
  if (!frames) {
    for await (const data of decode(x, blob)) frames += data.length / count
    if (!frames) throw Error('Empty FLAC audio')
  }
  async function* blocks() {
    const scale = 2 ** (1 - bits)
    let left = frames, last
    for await (const data of decode(x, blob)) {
      const size = data.length / count
      if (!Number.isInteger(size) || !size || size > left) throw Error('Invalid FLAC block length')
      const channels = Array.from({ length: count }, () => new Float32Array(size))
      for (let ch = 0; ch < count; ch++) {
        const channel = channels[ch]
        for (let i = 0; i < size; i++) channel[i] = data[i * count + ch] * scale
      }
      left -= size
      // Even callers that stop at the declared frame count must see a failed checksum.
      if (left) yield channels
      else last = channels
    }
    if (left) throw Error('Incomplete FLAC audio')
    yield last
  }
  return { rate, count, frames, blocks }
}
