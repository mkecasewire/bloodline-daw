// Stretches the window of a loop so that its end goes on into its beginning. Stretched on its own, a recording begins and
// ends without the sound around it, and the two do not meet.

import { stretch } from './wasm.js'

/** Seconds of the loop that sound before and after it, at the slowest speed, so that the stretching runs in and out. */
const AROUND = 0.25
/** Seconds of the blend before the seam. */
const BLEND = 0.02

/** What a stretch asked for by the app sounds like, with `x` the engine: the whole recording or a window as a loop. */
export function stretchPart(x, change, sample) {
  return change.dur ? stretchLoop(change, sample, (piece) => stretch(x, change, piece)) : stretch(x, change, sample)
}

/**
 * `run(sample)` stretches `{ rate, channels }` by `speed`. Returns one cycle of the `dur` seconds from `from`, `dur / speed`
 * seconds long and rounded up. The engine would fade out a clip that ends before its sound does.
 */
export function stretchLoop({ speed, from, dur }, { rate, channels }, run) {
  const start = Math.round(from * rate)
  const length = Math.max(1, Math.round(dur * rate))
  // The loop goes round before and after itself.
  const around = Math.ceil(AROUND * Math.max(1, speed) * rate)
  const rounds = channels.map((data) => {
    const out = new Float32Array(length + 2 * around)
    for (let i = 0; i < out.length; i++) out[i] = data[start + ((((i - around) % length) + length) % length)] ?? 0
    return out
  })
  const stretched = run({ rate, channels: rounds })
  const first = Math.round(around / speed)
  const frames = Math.ceil(length / speed)
  const blend = Math.min(first, Math.floor(frames / 4), Math.round(BLEND * rate))
  const alike = likeness(stretched, first, frames, blend)
  return stretched.map((data) => {
    const out = new Float32Array(frames)
    for (let i = 0; i < frames; i++) out[i] = data[first + i] ?? 0
    // The last moments turn into what comes before the beginning. The beginning itself, often a hit, stays as it is.
    for (let i = 0; i < blend; i++) {
      const to = (i + 1) / (blend + 1)
      const level = Math.sqrt((1 - to) ** 2 + to ** 2 + 2 * to * (1 - to) * alike)
      const at = frames - blend + i
      out[at] = (out[at] * (1 - to) + data[first - blend + i] * to) / level
    }
    return out
  })
}

/** From 0 to 1, how alike the two sides of a blend are. The less alike, the more a plain blend would dip. */
function likeness(channels, first, frames, blend) {
  let [both, a, b] = [0, 0, 0]
  for (const data of channels) {
    for (let i = first - blend; i < first; i++) {
      both += data[i] * data[i + frames]
      a += data[i] ** 2
      b += data[i + frames] ** 2
    }
  }
  return a && b ? Math.max(0, Math.min(1, both / Math.sqrt(a * b))) : 1
}
