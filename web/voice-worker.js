// The "Tidy a voice…" tool of a clip: `tidyVoice` turns down pops, breaths and mouth clicks, and its worker.
import { CHUNK, alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

const STEP = 65536
const NONE = new Float32Array(0)
const REFUSED = 'This voice could not be tidied up'

/**
 * Finds what disturbs in `{ settings, rate, channels, offset, dur }`, with times in seconds, and turns it down. `settings` holds
 * a gain for each kind, `gains: [pops, breaths, clicks]`, and in `leave` the numbers of the marks that stay as they are. The
 * result holds only the part the clip plays and is written over `channels`. `notes` is what `app_voice_found` takes.
 */
export function tidyVoice(x, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const first = Math.round(offset * rate)
  const last = Math.min(channels[0].length, first + Math.ceil(dur * rate - 1e-6))
  const input = channels.map((data) => data.subarray(first, last))
  const frames = last - first
  const handle = x.voice_new(rate, input.length === 2, frames)
  if (!handle) throw Error(REFUSED)
  const ptrs = []
  try {
    for (let at = 0; at < frames; at += CHUNK) {
      const [left, right = NONE] = input.map((data) => data.subarray(at, at + CHUNK))
      if (!lend(x, [left, right], (l, n, r, m) => x.voice_feed(handle, l, n, r, m))) throw Error(REFUSED)
    }
    for (let done = 0; done < 1; ) {
      done = x.voice_step(handle, STEP)
      if (done < 0) throw Error(REFUSED)
      progress(done * 0.9)
    }
    const words = marks(x, handle)
    if (words.length === 1) throw Error('No pops, breaths or mouth clicks were found in this clip')
    const leave = new Set(settings.leave)
    const gains = Float64Array.from({ length: (words.length - 1) / 3 }, (_, i) => leave.has(i) ? 1 : settings.gains[words[1 + i * 3]])
    if (!lend(x, [gains], (ptr, n) => x.voice_turn(handle, ptr, n))) throw Error(REFUSED)
    for (const _ of input) ptrs.push(alloc(x, CHUNK * 4))
    for (let at = 0; at < frames; at += CHUNK) {
      const n = Math.min(CHUNK, frames - at)
      if (!x.voice_read(handle, at, ptrs[0], n, ptrs[1] ?? 0, ptrs[1] ? n : 0)) throw Error(REFUSED)
      for (const [c, data] of input.entries()) data.set(new Float32Array(x.memory.buffer, ptrs[c], n), at)
    }
    // A clip that plays the whole recording needs no other copy of it.
    const made = input.map((data) => data.byteLength === data.buffer.byteLength ? data : data.slice())
    const notes = words.map((v, i) => i === 0 || i % 3 === 1 ? v : v / rate)
    return { channels: made, offset: 0, dur: Math.min(dur, frames / rate), notes }
  } finally {
    for (const ptr of ptrs) x.blood_free(ptr, CHUNK * 4)
    x.voice_close(handle)
  }
}

function marks(x, handle) {
  const n = x.voice_marks(handle, 0, 0)
  if (!n) throw Error(REFUSED)
  const ptr = alloc(x, n * 8)
  try {
    x.voice_marks(handle, ptr, n)
    return new Float64Array(x.memory.buffer, ptr, n).slice()
  } finally {
    x.blood_free(ptr, n * 8)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./voice.wasm', import.meta.url))
      if (!response.ok) throw Error(`voice.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const result = tidyVoice(x, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
