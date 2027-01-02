// Describes sounds for "Find similar" away from the page, and finds the nearest ones. It stays, so that the engine is compiled once.
import { loadEngine } from './audio.js'
import { renderBuiltin } from './builtin.js'
import { alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

/** The numbers that `alike_describe` gives. */
export const FEATURES = 23

/** What a sound is like, or null if it is silent. */
export function describe(x, { rate, channels: [left, right = new Float32Array(0)] }) {
  const ptr = alloc(x, FEATURES * 4)
  try {
    const n = lend(x, [left, right], (...parts) => x.alike_describe(rate, ...parts, ptr, FEATURES))
    return n === FEATURES ? new Float32Array(x.memory.buffer, ptr, n).slice() : null
  } finally {
    x.blood_free(ptr, FEATURES * 4)
  }
}

/** The rows of `all`, each `FEATURES` numbers, that are nearest to `want`, the nearest first: `[place, distance, octaves longer, octaves brighter]`. */
export function nearest(x, want, all, most) {
  const size = most * 4 * 8
  const ptr = alloc(x, size)
  try {
    const n = lend(x, [want, all], (...parts) => x.alike_nearest(...parts, ptr, most * 4))
    const found = new Float64Array(x.memory.buffer, ptr, 4 * n)
    return Array.from({ length: n }, (_, i) => [...found.subarray(4 * i, 4 * i + 4)])
  } finally {
    x.blood_free(ptr, size)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  const load = async (bytes) => instantiate(await WebAssembly.compile(await bytes))
  const alike = load(fetchPart(new URL('./alike.wasm', import.meta.url)).then((response) => {
    if (!response.ok) throw Error(`alike.wasm could not be loaded (${response.status})`)
    return response.arrayBuffer()
  }))
  // Reported with the first message.
  alike.catch(() => {})
  let engine
  // What the sounds of this search are like, one row for each. Those not described yet are no numbers.
  let table

  onmessage = async ({ data }) => {
    try {
      const x = await alike
      if (data.count !== undefined) table = new Float32Array(data.count * FEATURES).fill(NaN)
      if (data.rows) {
        for (const [at, words] of data.rows) words ? table.set(words, at * FEATURES) : table.fill(NaN, at * FEATURES, (at + 1) * FEATURES)
        return postMessage({ result: data.want && nearest(x, data.want, table, data.most) })
      }
      engine ??= data.request && load(loadEngine())
      // The same rate everywhere, because what is found out is kept.
      const sample = data.request ? renderBuiltin(await engine, data.request, 48000) : data.sample
      postMessage({ result: describe(x, sample) })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
