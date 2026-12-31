// The edits of the "Edit audio" menu: `editClip` on the part of a recording that a clip plays, and its worker.
import { alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

/** The number each edit has in `edits_render`. */
const KINDS = { Reverse: 0, 'Make mono': 3, 'Swap left and right': 4, 'Remove offset': 5 }
const NAMES = [...Object.keys(KINDS), 'Normalise', 'Remove silence']

/** Lets the clip jobs find the tools of this file. A tool's settings name it as `edit`. */
export function registerEdits(jobs) {
  for (const name of NAMES) jobs.register(name, new URL(import.meta.url))
}

/**
 * Edits `{ settings, rate, channels, offset, dur }`, with times in seconds. The result holds only the part the clip plays,
 * except for Remove silence, which gives the same recording back with a shorter range.
 */
export function editClip(x, { settings, rate, channels, offset, dur }) {
  const tool = settings.edit
  const from = Math.round(offset * rate)
  // A frame more rather than less, without one for a rounding error.
  const to = Math.min(channels[0].length, from + Math.ceil(dur * rate - 1e-6))
  const [left, right = new Float32Array(0)] = channels.map((data) => data.subarray(from, to))
  if (tool === 'Remove silence') {
    const keep = lend(x, [left, right], (l, n, r, m) => pullPair(x, (ptr) => x.edits_sound(rate, l, n, r, m, ptr, 2)))
    if (!keep) throw Error('This clip is silent from start to end, so nothing was removed')
    if (keep[0] === 0 && keep[1] === left.length) throw Error('There is no silence at the ends of this clip')
    const start = keep[0] ? (from + keep[0]) / rate : offset
    const end = keep[1] < left.length ? (from + keep[1]) / rate : offset + dur
    return { channels, offset: start, dur: end - start }
  }
  if (tool === 'Make mono' && !right.length) throw Error('This clip is already mono')
  if (tool === 'Swap left and right' && !right.length) throw Error('This clip is mono, so it has no left and right to swap')
  if (tool === 'Normalise' && !settings.loudness && ![left, right].some((data) => data.some((v) => v !== 0))) {
    throw Error('This clip is silent, so it has no level to change')
  }
  const kind = tool === 'Normalise' ? (settings.loudness ? 2 : 1) : KINDS[tool]
  const result = render(x, kind, settings.target ?? 0, rate, left, right)
  if (!result) throw Error(kind === 2 ? 'This clip is too short or too quiet to measure its loudness' : 'This clip could not be edited')
  return { channels: result, offset: 0, dur: Math.min(dur, left.length / rate) }
}

function pullPair(x, read) {
  const ptr = alloc(x, 16)
  try {
    return read(ptr) ? new Float64Array(x.memory.buffer, ptr, 2).slice() : null
  } finally {
    x.blood_free(ptr, 16)
  }
}

function render(x, kind, target, rate, left, right) {
  const bytes = left.byteLength
  const outs = []
  try {
    outs.push(alloc(x, bytes), alloc(x, bytes))
    const count = lend(x, [left, right], (l, n, r, m) =>
      x.edits_render(kind, target, rate, l, n, r, m, outs[0], left.length, outs[1], left.length))
    return count && outs.slice(0, count).map((ptr) => new Float32Array(x.memory.buffer, ptr, left.length).slice())
  } finally {
    for (const ptr of outs) x.blood_free(ptr, bytes)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./edits.wasm', import.meta.url))
      if (!response.ok) throw Error(`edits.wasm could not be loaded (${response.status})`)
      const x = instantiate(new WebAssembly.Module(await response.arrayBuffer()))
      const result = editClip(x, data)
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
