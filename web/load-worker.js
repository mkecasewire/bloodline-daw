// Measure copies of the effects. No extra clocks, copying or allocations on the audio thread.
import { alloc, instantiate, planBpm, planEffects } from './wasm.js'
import { fetchPart } from './late.js'

const BLOCK = 128
const BATCH = 32

/** Each open or edit replaces the previous comparison. A blocked worker, an unsupported
 * device or a missing clock leaves the labelled estimates in place. */
export function createComparison(readPlan, rate, show, start = () => new Worker(new URL('./load-worker.js', import.meta.url), { type: 'module' })) {
  let worker
  return open => {
    worker?.terminate()
    worker = null
    if (!open) return
    const sampleRate = rate()
    if (!sampleRate) return
    const plan = readPlan()
    const effects = planEffects(plan)
    if (!effects.length) return
    try {
      const current = start()
      worker = current
      current.onmessage = ({ data }) => {
        if (current !== worker) return
        current.terminate()
        worker = null
        if (data?.length) show(data)
      }
      current.onerror = () => {
        current.terminate()
        if (current === worker) worker = null
      }
      current.postMessage({ effects, rate: sampleRate, bpm: planBpm(plan) })
    } catch {
      worker?.terminate()
      worker = null
    }
  }
}

/** Microseconds per stereo block, with the same input for every effect. Keep setup
 * and the first call (which can prepare a room response) outside the timed section. */
function cost(x, effect, rate, bpm, input, now) {
  const handle = x.process_new(effect.kind, rate, bpm, 0)
  if (!handle) return null
  const bytes = input.byteLength
  let ptr
  try {
    if (!effect.values.every((value, index) => x.process_set(handle, index, value))) return null
    ptr = alloc(x, bytes)
    const run = () => x.process_run(handle, ptr, BLOCK, ptr + 4 * BLOCK, BLOCK)
    new Float32Array(x.memory.buffer, ptr, 2 * BLOCK).set(input)
    if (!run()) return null
    // Room setup may have grown memory and invalidated earlier views.
    const stereo = new Float32Array(x.memory.buffer, ptr, 2 * BLOCK)
    for (let i = 0; i < 8; i++) {
      stereo.set(input)
      if (!run()) return null
    }
    // Scheduling a worker can take longer than the calculation itself. Discard
    // the extremes so a single interruption cannot dominate the ranking.
    const times = []
    for (let part = 0; part < 3; part++) {
      const start = now()
      for (let i = 0; i < BATCH; i++) {
        stereo.set(input)
        if (!run()) return null
      }
      times.push(now() - start)
    }
    const elapsed = times.sort((a, b) => a - b)[1]
    return elapsed > 0 ? elapsed * 1000 / BATCH : null
  } finally {
    if (ptr) x.blood_free(ptr, bytes)
    x.process_close(handle)
  }
}

/** A complete comparison, or null so reference costs from another computer are never
 * mixed with local measurements. Identical settings share the same result. */
export function timeEffects(x, { effects, rate, bpm }, now = () => performance.now()) {
  const input = Float32Array.from({ length: BLOCK * 2 }, (_, i) => 0.25 * Math.sin(i * 0.31) + 0.12 * Math.cos(i * 0.73))
  const times = new Float32Array(3 * effects.length)
  const seen = new Map()
  for (let i = 0; i < effects.length; i++) {
    const effect = effects[i]
    const key = effect.kind + ':' + effect.values.join(',')
    if (!seen.has(key)) seen.set(key, cost(x, effect, rate, bpm, input, now))
    const us = seen.get(key)
    if (!us) return null
    times[3 * i] = effect.id & 65535
    times[3 * i + 1] = effect.id >>> 16
    times[3 * i + 2] = us
  }
  return times
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const response = await fetchPart(new URL('./process.wasm', import.meta.url))
      if (!response.ok) return postMessage(null)
      const x = instantiate(await WebAssembly.compile(await response.arrayBuffer()))
      postMessage(timeEffects(x, data))
    } catch {
      postMessage(null)
    }
  }
}
