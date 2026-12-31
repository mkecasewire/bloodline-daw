// The "Effect…" tool of a clip: `processClip` puts one effect on the part of a recording that a clip plays, and its worker.
import { alloc, instantiate } from './wasm.js'
import { fetchPart } from './late.js'

const PIECE = 4096
/** The most that is kept of what rings on after the clip, in seconds. */
const TAIL = 10
// Quieter than -80 dBFS counts as over. An end shorter than 50 ms is left out, so that a loop keeps its exact length.
const QUIET = 1e-4
const SHORTEST = 0.05

/**
 * Processes `{ settings, rate, channels, offset, dur }`, with times in seconds. `settings` holds the number of the effect,
 * its `values`, the `bpm` and `beat` where the clip starts, the `room` before the next clip and the clip's own fade-out, both
 * in seconds of the recording. The result holds only the part the clip plays, and what rings on after it as far as
 * there is room. `progress` gets the part done.
 */
export function processClip(x, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const from = Math.round(offset * rate)
  // A frame more rather than less, without one for a rounding error.
  const to = Math.min(channels[0].length, from + Math.ceil(dur * rate - 1e-6))
  const input = channels.map((data) => data.subarray(from, to))
  const frames = to - from
  let out = render(x, settings, rate, input, progress)

  let ring = out[0].length
  while (ring > frames && out.every((c) => Math.abs(c[ring - 1]) < QUIET)) ring--
  ring -= frames
  if (ring < SHORTEST * rate) ring = 0
  // A frame less, so that rounding never cuts into the next clip.
  const keep = Math.min(ring, Math.max(0, Math.floor(Math.min(TAIL, settings.room) * rate) - 1))

  // The clip's fade-out moves to the new end, so the sound itself has to fade before the effect.
  const fall = Math.min(frames, Math.round(settings.fade * rate))
  if (keep && fall) {
    const faded = input.map((data) => {
      const copy = data.slice()
      for (let i = 1; i <= fall; i++) copy[frames - i] *= i / fall
      return copy
    })
    out = render(x, settings, rate, faded, progress)
  }

  const total = frames + keep
  // What still rings where the clip has to end fades out instead of clicking: up to half a second of what is kept.
  if (ring > keep || ring === TAIL * rate) {
    const fade = Math.min(total, Math.round(Math.max(0.01 * rate, Math.min(keep, 0.5 * rate))))
    for (const c of out) for (let i = 1; i <= fade; i++) c[total - i] *= (i - 1) / fade
  }
  // One channel is enough for a mono recording that is still the same on both sides.
  if (channels.length === 1 && out[0].every((v, i) => i >= total || v === out[1][i])) out.pop()
  return { channels: out.map((c) => c.slice(0, total)), offset: 0, dur: keep ? total / rate : Math.min(dur, frames / rate) }
}

// Both channels of the input and the ten seconds after it, without the delay of the effect.
function render(x, { kind, values, bpm, beat }, rate, input, progress) {
  const handle = x.process_new(kind, rate, bpm, beat)
  const ptrs = []
  try {
    if (!handle || !values.every((value, index) => x.process_set(handle, index, value))) throw Error('This effect cannot use these settings')
    ptrs.push(alloc(x, PIECE * 4), alloc(x, PIECE * 4))
    const late = x.process_latency(handle)
    const length = input[0].length + Math.round(TAIL * rate)
    const out = [new Float32Array(length), new Float32Array(length)]
    for (let at = 0; at < length + late; at += PIECE) {
      const n = Math.min(PIECE, length + late - at)
      for (const c of [0, 1]) {
        const piece = new Float32Array(x.memory.buffer, ptrs[c], n)
        piece.fill(0)
        piece.set((input[c] ?? input[0]).subarray(at, at + n))
      }
      if (!x.process_run(handle, ptrs[0], n, ptrs[1], n)) throw Error('This effect could not be used on the clip')
      const skip = Math.min(n, Math.max(0, late - at))
      for (const c of [0, 1]) out[c].set(new Float32Array(x.memory.buffer, ptrs[c], n).subarray(skip), at + skip - late)
      if (at / PIECE % 64 === 0) progress(at / (length + late))
    }
    if (!out.every((c) => c.every(Number.isFinite))) throw Error('This effect became too loud with these settings')
    return out
  } finally {
    for (const ptr of ptrs) x.blood_free(ptr, PIECE * 4)
    if (handle) x.process_close(handle)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./process.wasm', import.meta.url))
      if (!response.ok) throw Error(`process.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const result = processClip(x, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
