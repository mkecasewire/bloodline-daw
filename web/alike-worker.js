// Compares clips of a voice with one that sounds right, for "Sound like this one…".
import { shapeLevel } from './clip-job.js'
import { instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

const PIECE = 1 << 16

/** The report of `reference_voices_finish`. The good recording comes first; each is heard as its clip plays it, with its gain and level line. */
export function compareVoices(x, recordings) {
  const h = x.reference_voices_open()
  try {
    recordings.forEach(({ rate, channels, offset, dur, gain, line }, i) => {
      if (!x.reference_voices_begin(h, i === 0, rate)) throw Error('Unsupported sample rate')
      const from = Math.min(channels[0].length, Math.max(0, Math.round(offset * rate)))
      const to = Math.min(channels[0].length, from + Math.max(0, Math.round(dur * rate)))
      for (let at = from; at < to; at += PIECE) {
        const part = channels.map((data) => data.slice(at, Math.min(to, at + PIECE)).map((v) => v * gain))
        shapeLevel(part, rate, at / rate, line)
        const [left, right] = part
        if (!lend(x, [left, right ?? new Float32Array(0)], (...args) => x.reference_voices_feed(h, ...args))) throw Error('This sound could not be measured')
      }
    })
    return pull(x, Float64Array, (ptr, n) => x.reference_voices_finish(h, ptr, n))
  } finally {
    x.reference_voices_close(h)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  self.onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./reference.wasm', import.meta.url))
      if (!response.ok) throw Error(`reference.wasm could not be loaded (${response.status})`)
      const x = instantiate(await WebAssembly.compile(await response.arrayBuffer()))
      self.postMessage({ report: compareVoices(x, data) })
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
