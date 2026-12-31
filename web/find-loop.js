import { loops } from './listen.js'
import { lend, pull } from './wasm.js'

/** Finds loops for a sampler of the app. An answer of one number says that the recording could not be searched. */
export function createFindLoop({ ui, store }) {
  async function search(device) {
    const { exports: x, handle } = ui()
    const [sample, start, end] = pull(x, Float64Array, (p, n) => x.app_loop_source(handle, device, p, n))
    const audio = sample && await store.sample(sample)
    if (!audio) return [-1]
    const { channels, rate } = audio
    const length = channels[0].length
    const from = Math.ceil(start * length)
    const found = await loops({ rate, channels: channels.map((c) => c.subarray(from, Math.round(end * length))) })
    return found.loops.flatMap(([a, b, blend, score]) => [(from + a) / length, (from + b) / length, blend / rate, score])
  }

  return async function find(device) {
    const { handle } = ui()
    const rows = await search(device).catch(() => [-1])
    const { exports: x, handle: now, wake } = ui()
    if (now !== handle) return false
    const taken = lend(x, [Float64Array.from(rows)], (p, n) => x.app_loop_found(handle, device, p, n))
    wake()
    return !!taken
  }
}
