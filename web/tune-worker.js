// "Correct pitch…" on the part of a recording that a clip plays: `tuneClip` and its worker. The recording comes and the result
// goes in pieces, so that neither the page nor the worker ever copies all of it.
import { alloc, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

/** Frames in a piece. */
const PIECE = 1 << 17
/** Seconds of the recording to find notes in between two signs of progress. */
const STEP = 10
const NONE = new Float32Array(0)

/**
 * Corrects a clip `{ settings, rate, frames, dur }`, of which `read(from, to)` gives the channels between two frames. Hands every
 * piece of the result to `write(at, channels)`, in order, which has to copy it, and to `found` the notes that are known so far,
 * whenever there are more, or none if it ends without a single voice. Returns all of them: start, end, pitch sung and target of each. Throws if there is no single voice.
 */
export async function tuneClip(x, { settings, rate, frames, dur }, { read, write, progress = () => {}, found = () => {} }) {
  const { root, steps, own, strength, glide, vibrato } = settings
  async function* pieces() {
    for (let at = 0; at < frames; at += PIECE) yield { at, parts: await read(at, Math.min(frames, at + PIECE)) }
  }
  const job = x.tune_open(rate)
  if (!job) throw Error('The pitch of this recording cannot be read')
  const notes = (find) => lend(x, [Float64Array.from(own)], (ptr, n) =>
    pull(x, Float64Array, (out, room) => find(job, root, steps, ptr, n, out, room)))
  try {
    for await (const { at, parts: [left, right = NONE] } of pieces()) {
      if (!lend(x, [left, right], (l, n, r, m) => x.tune_feed(job, l, n, r, m))) {
        throw Error('This clip is too long to correct in one go. Split it first.')
      }
      progress(0.2 * at / frames)
    }
    let known = 0
    for (let done = 0; done >= 0 && done < 1;) {
      done = x.tune_hear(job, STEP)
      const first = notes(x.tune_first)
      if (first.length > known) found(first)
      known = first.length
      progress(0.2 + 0.5 * Math.max(0, done))
    }
    const all = notes(x.tune_find)
    if (!all.length) {
      // The first notes must not stand beside the message.
      found(all)
      throw Error('No clear single voice was found in this clip, so it was not changed')
    }
    let sent = x.tune_start(job, strength, glide, vibrato) ? 0 : -1
    const outs = [alloc(x, PIECE * 4), alloc(x, PIECE * 4)]
    const change = async (left, right, stereo) => {
      const count = lend(x, [left, right], (l, n, r, m) =>
        x.tune_change(job, l, n, r, m, outs[0], PIECE, outs[1], stereo ? PIECE : 0)) >>> 0
      if (count) await write(sent, outs.slice(0, stereo ? 2 : 1).map((ptr) => new Float32Array(x.memory.buffer, ptr, count)))
      sent += count
      return count
    }
    try {
      let stereo = false
      if (sent === 0) {
        for await (const { at, parts: [left, right] } of pieces()) {
          stereo = !!right
          await change(left, right ?? NONE, stereo)
          progress(0.7 + 0.3 * at / frames)
        }
        while (sent < frames && await change(NONE, NONE, stereo));
      }
      if (sent !== frames) throw Error('The pitch of this clip could not be corrected')
    } finally {
      for (const ptr of outs) x.blood_free(ptr, PIECE * 4)
    }
    return { offset: 0, dur: Math.min(dur, frames / rate), notes: all }
  } finally {
    x.tune_close(job)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let deliver
  onmessage = async ({ data }) => {
    if (data.parts) return deliver(data.parts)
    try {
      const response = await fetchPart(new URL('./tune.wasm', import.meta.url))
      if (!response.ok) throw Error(`tune.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const { settings, rate, offset, dur } = data
      const start = Math.round(offset * rate)
      // A frame more rather than less, without one for a rounding error.
      const frames = Math.min(data.frames - start, Math.ceil(dur * rate - 1e-6))
      // The same memory goes back and forth: new memory for every piece would pile up until the browser clears it away.
      let parts = Array.from({ length: data.count }, () => new Float32Array(PIECE))
      const exchange = async (message) => {
        const back = new Promise((resolve) => { deliver = resolve })
        postMessage({ ...message, parts }, parts.map((c) => c.buffer))
        parts = await back
      }
      postMessage(await tuneClip(x, { settings, rate, frames, dur }, {
        async read(from, to) {
          await exchange({ need: [start + from, start + to] })
          return parts.map((c) => c.subarray(0, to - from))
        },
        write(at, piece) {
          piece.forEach((part, i) => parts[i].set(part))
          return exchange({ made: { at, count: piece[0].length, frames } })
        },
        progress: (progress) => postMessage({ progress }),
        found: (found) => postMessage({ found }),
      }))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
