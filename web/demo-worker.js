// Synthesises the demo loops away from the page, in parallel workers ordered nearest-to-playhead first.
import { demoLoop, instantiate } from './wasm.js'

/** Order in which demo stems enter the arrangement: Chords (bar 0), Drums & Bass (bar 4), Lead (bar 8). */
export const DEMO_ORDER = [2, 0, 1, 3]

/** Bounds the worker pool to the available cores and stem count (at most 4). */
export function demoWorkerCount(concurrency, count = DEMO_ORDER.length) {
  if (count <= 0) return 0
  const cores = Number.isFinite(concurrency) && concurrency > 0 ? Math.floor(concurrency) : 4
  return Math.max(1, Math.min(4, count, cores))
}

/** Handles either a single-stem request (`index` set) or a legacy all-stems request. */
export function renderDemoMessage(x, { index, count = DEMO_ORDER.length, bpm, rate }) {
  if (Number.isInteger(index)) {
    const channels = demoLoop(x, index, bpm, rate)
    return { message: { index, channels }, transfer: channels.map((data) => data.buffer) }
  }
  const loops = Array.from({ length: count }, (_, i) => demoLoop(x, i, bpm, rate))
  return { message: loops, transfer: loops.flat().map((data) => data.buffer) }
}

/** Builds the priority queue for `count` stems, starting with `order`. */
function buildQueue(count, order) {
  const seen = new Set()
  const queue = []
  for (const index of order) {
    if (Number.isInteger(index) && index >= 0 && index < count && !seen.has(index)) {
      seen.add(index)
      queue.push(index)
    }
  }
  for (let i = 0; i < count; i++) {
    if (!seen.has(i)) queue.push(i)
  }
  return queue
}

/**
 * Renders `count` demo stems across up to 4 parallel workers, prioritized by `order`.
 * Returns `{ promise, cancel }`; `cancel()` immediately terminates all active workers and discards late messages.
 */
export function startDemoPool({ createWorker, wasm, count, bpm, rate, concurrency, order = DEMO_ORDER, onStem }) {
  const queue = buildQueue(count, order)
  const total = queue.length
  const results = new Array(count)
  const active = new Map()
  let completed = 0
  let settled = false
  let cancelled = false
  let rejectRun = null

  function release(entry) {
    if (!active.has(entry.worker)) return
    active.delete(entry.worker)
    entry.detach?.()
    entry.worker.terminate()
  }

  function releaseAll() {
    for (const entry of [...active.values()]) release(entry)
  }

  function fail(error) {
    if (settled) return
    settled = true
    releaseAll()
    rejectRun?.(error)
  }

  function cancel() {
    if (settled) return false
    cancelled = true
    settled = true
    releaseAll()
    const error = Error('cancelled')
    error.name = 'AbortError'
    rejectRun?.(error)
    return true
  }

  const promise = new Promise((resolve, reject) => {
    rejectRun = reject
    if (total === 0) {
      settled = true
      return resolve(results)
    }

    const poolSize = demoWorkerCount(concurrency, total)

    function dispatch(entry, index, first) {
      entry.index = index
      const payload = first ? { wasm, index, bpm, rate } : { index, bpm, rate }
      entry.worker.postMessage(payload)
    }

    function spawn() {
      const index = queue.shift()
      if (index === undefined) return
      const created = createWorker()
      const worker = created.worker ?? created
      const detach = typeof created.detach === 'function' ? created.detach : null
      const entry = { worker, detach, index }
      active.set(worker, entry)

      worker.onmessageerror = () => {
        if (cancelled || settled) return
        fail(Error('a background task failed'))
      }
      worker.onerror = (event) => {
        if (cancelled || settled) return
        fail(Error(event.message?.replace(/^Uncaught Error: /, '') || 'a background task failed'))
      }
      worker.onmessage = ({ data }) => {
        if (cancelled || settled) return
        const stemIndex = Number.isInteger(data?.index) ? data.index : entry.index
        const channels = data?.channels ?? data
        results[stemIndex] = channels
        completed++
        try {
          onStem?.(stemIndex, channels)
        } catch (error) {
          return fail(error)
        }
        if (completed >= total) {
          settled = true
          releaseAll()
          resolve(results)
          return
        }
        if (queue.length > 0) {
          dispatch(entry, queue.shift(), false)
        } else {
          release(entry)
        }
      }

      dispatch(entry, index, true)
    }

    for (let i = 0; i < poolSize; i++) spawn()
  })

  return { promise, cancel }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let cachedWasm = null
  let cachedInstance = null

  onmessage = ({ data }) => {
    if (data.wasm && data.wasm !== cachedWasm) {
      cachedWasm = data.wasm
      cachedInstance = instantiate(new WebAssembly.Module(data.wasm))
    }
    if (!cachedInstance) return
    const { message, transfer } = renderDemoMessage(cachedInstance, data)
    postMessage(message, transfer)
  }
}
