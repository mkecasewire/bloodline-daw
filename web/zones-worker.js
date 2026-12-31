// Work on single recordings of an instrument: how loud they are, where they are silent and where they can repeat.
import { alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

const FADE_SECONDS = 0.02

function numbers(x, count, use) {
  const ptr = alloc(x, 8 * count)
  try {
    const filled = use(ptr)
    const out = new Float64Array(x.memory.buffer, ptr, count).slice()
    return filled ? out : out.fill(0)
  } finally {
    x.blood_free(ptr, 8 * count)
  }
}

/**
 * Does one part of the work that `app_zones_job` asks for, with times in seconds. "measure" gives where the sound begins and
 * ends and its level, "loops" three loops as start, end and fault, or zeros, both as numbers. "fade" gives the
 * channels of a copy whose loop from `from` to `to` repeats without a click.
 */
export function zoneWork(x, { kind, rate, channels, from, to }) {
  const [left, right = new Float32Array(0)] = channels
  const frame = (seconds) => Math.min(left.length, Math.max(0, Math.round(seconds * rate)))
  if (kind === 'measure') {
    const sound = lend(x, [left, right], (l, n, r, m) => numbers(x, 2, (ptr) => x.edits_sound(rate, l, n, r, m, ptr, 2)))
    const level = lend(x, [left, right], (l, n, r, m) => x.edits_level(rate, l, n, r, m))
    return { row: [sound[0] / rate, sound[1] / rate, Math.max(0, level)] }
  }
  if (kind === 'loops') {
    const found = lend(x, [left, right], (l, n, r, m) =>
      numbers(x, 9, (ptr) => x.edits_loops(rate, l, n, r, m, frame(from), frame(to), ptr, 9)))
    return { row: [...found].map((value, i) => (i % 3 < 2 ? value / rate : value)) }
  }
  return {
    channels: channels.map((data) => {
      const ptr = alloc(x, data.byteLength)
      try {
        const done = lend(x, [data], (d, n) => x.edits_fade_loop(d, n, frame(from), frame(to), Math.round(FADE_SECONDS * rate), ptr, n))
        if (!done) throw Error('This loop does not fit the recording')
        return new Float32Array(x.memory.buffer, ptr, data.length).slice()
      } finally {
        x.blood_free(ptr, data.byteLength)
      }
    }),
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let module
  onmessage = async ({ data }) => {
    try {
      if (!module) {
        const response = await fetchPart(new URL('./edits.wasm', import.meta.url))
        if (!response.ok) throw Error(`edits.wasm could not be loaded (${response.status})`)
        module = new WebAssembly.Module(await response.arrayBuffer())
      }
      // A fresh one each time, as its memory never shrinks.
      const result = zoneWork(instantiate(module), data)
      postMessage(result, result.channels?.map((c) => c.buffer) ?? [])
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
