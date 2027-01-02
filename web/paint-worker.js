// The "Remove a sound…" tool of a clip: `paintClip` takes painted places out of the part of a recording that a clip plays.
import { instantiate, lend, alloc } from './wasm.js'
import { fetchPart } from './late.js'

// What `Sample.paint_out` wants to know of the sound around a place, and how far a tone is followed each way, in seconds.
const AROUND = 0.75
const FOLLOW = 30
const TONE_WORDS = 1003
const NONE = new Float32Array(0)

/**
 * Takes the places in `settings.steps` out of `{ rate, channels, offset, dur }`, one after the other. The points of a step are
 * seconds of the clip and Hz in turn. `partials` is 0 for the outline of an area, -1 for a point on a tone that is still to be
 * found, -2 for two corners of each box that a brush painted, or the overtones that go with the way of a tone. Only the audio around each place is read and written over.
 * `notes` tells what became of the last step, as `app_paint_found` takes it.
 */
export function paintClip(x, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const { steps } = settings
  const first = Math.round(offset * rate)
  const last = Math.min(channels[0].length, first + Math.ceil(dur * rate - 1e-6))
  const within = (frame) => Math.min(last, Math.max(first, Math.round(frame)))
  let notes
  for (const [i, step] of steps.entries()) {
    let { points, partials } = step
    notes = undefined
    // Until here all numbers are seconds of the clip, from here frames of the part that is handed over.
    if (partials === -1) {
      const at = first + points[0] * rate
      const [from, to] = [within(at - FOLLOW * rate), within(at + FOLLOW * rate)]
      const found = findTone(x, channels.map((data) => data.subarray(from, to)), rate, at - from, points[1])
      if (!found) {
        notes = [0]
        continue
      }
      partials = found[0]
      points = Array.from(found.subarray(1), (v, k) => k % 2 ? v : (v + from - first) / rate)
      notes = [partials, ...points]
    }
    const times = points.filter((_, k) => k % 2 === 0).map((t) => Math.min(last, Math.max(first, first + t * rate)))
    const start = Math.max(0, Math.floor(times.reduce((a, b) => Math.min(a, b)) - AROUND * rate))
    const end = Math.min(channels[0].length, Math.ceil(times.reduce((a, b) => Math.max(a, b)) + AROUND * rate))
    const words = Float64Array.from(points, (v, k) => k % 2 ? v : times[k / 2] - start)
    const result = paint(x, channels.map((data) => data.subarray(start, end)), rate, words, partials, step.gain)
    if (result) notes = [result]
    progress((i + 1) / (steps.length + 1))
  }
  // A clip that plays the whole recording needs no other copy of it.
  const whole = first === 0 && last === channels[0].length
  const made = whole ? channels : channels.map((data) => data.slice(first, last))
  return { channels: made, offset: 0, dur: Math.min(dur, (last - first) / rate), notes: notes && Float64Array.from(notes) }
}

function findTone(x, [left, right = NONE], rate, at, hz) {
  const out = alloc(x, TONE_WORDS * 8)
  try {
    const n = lend(x, [left, right], (l, frames, r, other) => x.repair_tone(l, frames, r, other, rate, at, hz, out, TONE_WORDS))
    return n ? new Float64Array(x.memory.buffer, out, n).slice() : null
  } finally {
    x.blood_free(out, TONE_WORDS * 8)
  }
}

// Writes the result over the channels: 0, or -1 if the place is too large, -2 if nothing changed and -3 if the audio is far too loud.
function paint(x, channels, rate, points, partials, gain) {
  return lend(x, [channels[0], channels[1] ?? NONE, points], (left, frames, right, other, at, count) => {
    const problem = x.repair_paint(left, frames, right, other, rate, at, count, partials, gain)
    if (problem === 2) return -1
    if (problem === 3) return -3
    if (problem) throw Error('This place could not be worked on')
    let changed = false
    for (const [c, data] of channels.entries()) {
      const made = new Float32Array(x.memory.buffer, c ? right : left, frames)
      changed ||= made.some((v, i) => v !== data[i])
      data.set(made)
    }
    return changed ? 0 : -2
  })
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./repair.wasm', import.meta.url))
      if (!response.ok) throw Error(`repair.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const result = paintClip(x, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
