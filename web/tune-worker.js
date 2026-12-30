// "Correct pitch…" on the part of a recording that a clip plays: `tuneClip` and its worker.
import { alloc, chunks, instantiate, lend, pull } from './wasm.js'

/**
 * Corrects `{ settings, rate, channels, offset, dur }`, with times in seconds. The result holds only the part the clip
 * plays, and as `notes` the start, end, pitch sung and target of every note. Throws if there is no single voice.
 */
export function tuneClip(x, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const from = Math.round(offset * rate)
  // A frame more rather than less, without one for a rounding error.
  const to = Math.min(channels[0].length, from + Math.ceil(dur * rate - 1e-6))
  const parts = channels.map((data) => data.subarray(from, to))
  const frames = parts[0].length
  const none = new Float32Array(0)
  const job = x.tune_open(rate)
  if (!job) throw Error('The pitch of this recording cannot be read')
  try {
    for (const { at, parts: [left, right = none] } of chunks(parts)) {
      if (!lend(x, [left, right], (l, n, r, m) => x.tune_feed(job, l, n, r, m))) {
        throw Error('This clip is too long to correct in one go. Split it first.')
      }
      progress(0.7 * at / frames)
    }
    const { root, steps, own, strength, glide, vibrato } = settings
    const notes = lend(x, [Float64Array.from(own)], (ptr, n) =>
      pull(x, Float64Array, (out, room) => x.tune_find(job, root, steps, ptr, n, out, room)))
    if (!notes.length) throw Error('No clear single voice was found in this clip, so it was not changed')
    progress(0.7)
    const [left, right = none] = parts
    const outs = []
    try {
      for (const part of parts) outs.push(alloc(x, part.byteLength))
      const done = lend(x, [left, right], (l, n, r, m) =>
        x.tune_correct(job, strength, glide, vibrato, l, n, r, m, outs[0], n, outs[1] ?? 0, m))
      if (!done) throw Error('The pitch of this clip could not be corrected')
      const result = outs.map((ptr) => new Float32Array(x.memory.buffer, ptr, frames).slice())
      return { channels: result, offset: 0, dur: Math.min(dur, frames / rate), notes }
    } finally {
      for (const ptr of outs) x.blood_free(ptr, left.byteLength)
    }
  } finally {
    x.tune_close(job)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetch(new URL('./tune.wasm', import.meta.url))
      if (!response.ok) throw Error(`tune.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const result = tuneClip(x, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
