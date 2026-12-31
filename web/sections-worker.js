// Finds the parts of a recording away from the page. It asks for one piece of the recording after another, so that the page never
// copies all of it at once.
import { CHUNK, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

/** Listens piece by piece. `feed` takes the channels of one, `finish` returns the numbers of `sections_finish`. */
export function listener(x, rate) {
  const job = x.sections_open(rate)
  if (!job) throw Error('This recording cannot be searched for parts')
  return {
    feed([left, right = new Float32Array(0)]) {
      for (let at = 0; at < left.length; at += CHUNK) {
        const parts = [left.subarray(at, at + CHUNK), right.subarray(at, at + CHUNK)]
        if (!lend(x, parts, (...args) => x.sections_feed(job, ...args))) throw Error('This recording is too long or damaged')
      }
    },
    finish(bars) {
      const rows = lend(x, [Float64Array.from(bars)], (bar, n) => pull(x, Float64Array, (ptr, room) => x.sections_finish(job, bar, n, ptr, room)))
      x.sections_close(job)
      return rows
    },
  }
}

async function open(rate) {
  const response = await fetchPart(new URL('./sections.wasm', import.meta.url))
  if (!response.ok) throw Error(`sections.wasm could not be loaded (${response.status})`)
  return listener(instantiate(await WebAssembly.compile(await response.arrayBuffer())), rate)
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let job
  onmessage = async ({ data }) => {
    try {
      if (data.rate) job = await open(data.rate)
      else if (data.channels) job.feed(data.channels)
      postMessage(data.bars ? { rows: job.finish(data.bars) } : { next: true })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
