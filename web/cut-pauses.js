// Finds the sound in a clip for the panel "Cut out pauses…", in a worker.
import { lend, pull } from './wasm.js'

/** `start` listens to one clip and always answers `app_pauses`: a lone -1 says that the recording could not be heard. */
export function createCutPauses({ ui, store, open = () => new Worker(new URL('./repair-worker.js', import.meta.url), { type: 'module' }) }) {
  let worker
  let nextId = 0
  let current = 0
  function stop() {
    current = 0
    worker?.terminate()
    worker = undefined
  }
  async function start(clip) {
    stop()
    const id = current = ++nextId
    const { exports: x, handle, wake } = ui()
    const answer = (rows) => {
      if (id !== current || ui().handle !== handle) return
      stop()
      lend(x, [Float64Array.from(rows)], (p, n) => x.app_pauses(handle, clip, p, n))
      wake()
    }
    try {
      const [sample, offset, dur, threshold, gapS] = pull(x, Float64Array, (p, n) => x.app_pauses_job(handle, clip, p, n))
      const audio = sample && await store.sample(sample)
      if (id !== current || ui().handle !== handle) return
      if (!audio) return answer([-1])
      const { rate, channels } = audio
      const first = Math.round(offset * rate)
      const last = Math.min(channels[0].length, first + Math.ceil(dur * rate - 1e-6))
      const [left, right = new Float32Array(0)] = channels.map((data) => data.slice(first, last))
      const w = worker = open()
      w.onmessage = ({ data }) => {
        if (data?.type !== 'sound' || data.id !== id) return
        answer(data.error ? [-1] : Array.from(data.spans, (at) => Math.min(offset + dur, (first + at) / rate)))
      }
      w.onerror = () => answer([-1])
      const gap = Math.max(1, Math.round(gapS * rate))
      w.postMessage({ type: 'sound', id, rate, left, right, threshold, gap, padding: 0 }, right.length ? [left.buffer, right.buffer] : [left.buffer])
    } catch { answer([-1]) }
  }
  return { start, stop }
}
