// Finds the hits of a clip for the "Cut at hits" panel: `createSlicing` on the page, and its worker.
import { alloc, instantiate, lend, pull } from './wasm.js'
import { fetchPart, workerFault } from './late.js'

/** Rows of [seconds, sensitivity, fade seconds] from `stretch_hits`, or none if it refuses the audio. */
export function findHits(x, rate, [left, right = new Float32Array(0)]) {
  // Enough for most recordings, so that they are listened to only once.
  let room = 3 * 4096
  return lend(x, [left, right], (l, n, r, m) => {
    for (;;) {
      const ptr = alloc(x, room * 8)
      const need = x.stretch_hits(rate, l, n, r, m, ptr, room) >>> 0
      const words = new Float64Array(x.memory.buffer, ptr, Math.min(need, room)).slice()
      x.blood_free(ptr, room * 8)
      if (need <= room) return words.map((word, i) => (i % 3 === 1 ? word : word / rate))
      room = need
    }
  })
}

/** Listens to one clip at a time. A new request or `stop` drops the one before. */
export function createSlicing({ ui, store, report = () => {} }) {
  let current

  function stop() {
    current?.worker?.terminate()
    current?.resolve?.(new Float64Array(0))
    current = undefined
  }

  async function listen(job, clip) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (p, n) => x.app_clip_source(handle, clip, p, n))
    const audio = sample && await store.sample(sample)
    if (!audio || job !== current) return new Float64Array(0)
    const { rate, channels } = audio
    const from = Math.round(offset * rate)
    const parts = channels.map((data) => data.slice(from, from + Math.round(dur * rate)))
    return new Promise((resolve) => {
      job.resolve = resolve
      const worker = job.worker = new Worker(new URL(import.meta.url), { type: 'module' })
      const fail = (text) => {
        report(text)
        resolve(new Float64Array(0))
      }
      worker.onmessage = ({ data }) => (data.error ? fail(data.error) : resolve(data))
      worker.onerror = (event) => fail(workerFault(event))
      worker.postMessage({ rate, channels: parts }, parts.map((data) => data.buffer))
    })
  }

  async function start(clip) {
    stop()
    const job = current = {}
    const { exports: x, handle, wake } = ui()
    const rows = await listen(job, clip).catch(() => new Float64Array(0))
    if (job !== current || ui().handle !== handle) return false
    stop()
    const taken = lend(x, [rows], (p, n) => x.app_hits(handle, clip, p, n))
    wake()
    return !!taken
  }

  return { start, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data: { rate, channels } }) => {
    try {
      const response = await fetchPart(new URL('./stretch.wasm', import.meta.url))
      if (!response.ok) throw Error(`stretch.wasm could not be loaded (${response.status})`)
      postMessage(findHits(instantiate(new WebAssembly.Module(await response.arrayBuffer())), rate, channels))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
