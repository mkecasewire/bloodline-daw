import { lend, pull } from './wasm.js'
import { workerFault } from './late.js'

/** Moves clips to fit the first of them: `start()` looks away from the page and tells the app, `cancel()` stops that, and `clip(id)` reads the audio of a clip. */
export function createLineUp({ ui, store, report }) {
  let worker = null
  let turn = 0

  function cancel() {
    turn++
    worker?.terminate()
    worker = null
  }

  async function clip(id) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur, , , gain, ...line] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, id, ptr, n))
    const found = sample && await store.sample(sample)
    if (!found) throw Error('The recording for one of the clips is missing.')
    return { id, rate: found.rate, channels: found.channels.map((data) => data.slice()), offset, dur, gain, line }
  }

  async function start() {
    cancel()
    const mine = turn
    const { exports: x, handle, wake } = ui()
    function fail(message) {
      if (turn !== mine) return
      cancel()
      report(message)
      wake()
    }
    // An ordinary array: a typed one cannot hold what `clip` gives back.
    const ids = Array.from(pull(x, Float64Array, (ptr, n) => x.app_align_targets(handle, ptr, n)))
    if (ids.length < 2) return
    try {
      const [ref, ...targets] = await Promise.all(ids.map(clip))
      if (turn !== mine) return
      worker = new Worker(new URL('./align-worker.js', import.meta.url), { type: 'module' })
      worker.onerror = (event) => fail(workerFault(event))
      worker.onmessage = ({ data }) => {
        if (turn !== mine) return
        if (data.error) return fail(data.error)
        const { exports: x, handle } = ui()
        if (typeof data.progress === 'number') {
          x.app_align_progress(handle, Math.min(0.99, Math.max(0, data.progress)))
          wake()
        }
        if (data.done && Array.isArray(data.results)) {
          const { results } = data
          const resIds = Uint32Array.from(results.map((r) => r.id >>> 0))
          const resOk = Uint32Array.from(results.map((r) => (r.ok ? 1 : r.several ? 2 : 0)))
          const resOff = Float64Array.from(results.map((r) => (r.ok && Number.isFinite(r.offsetS) ? r.offsetS : 0)))
          const resConf = Float64Array.from(results.map((r) => (r.ok && Number.isFinite(r.confidence) ? r.confidence : 0)))
          const resFlip = Uint32Array.from(results.map((r) => (r.flipped ? 1 : 0)))
          cancel()
          lend(x, [resIds, resOk, resOff, resConf, resFlip], (...args) => x.app_align_apply(handle, ...args))
          wake()
        }
      }
      worker.postMessage({ ref, targets }, [ref, ...targets].flatMap(({ channels }) => channels.map((data) => data.buffer)))
    } catch (error) {
      fail(error.message)
    }
  }

  return { start, cancel, clip }
}
