// The host's part of "Find its parts…": gives the recording of a clip to a worker, piece by piece.
import { lend, pull } from './wasm.js'
import { workerFault } from './late.js'

// Frames in a piece, about five seconds.
const PIECE = 2 ** 18

/** `start` listens to one clip and tells `app_parts_found` how far it is, and at last the parts, or -1 if that failed. */
export function createFindParts({ ui, store, report, open = () => new Worker(new URL('./sections-worker.js', import.meta.url), { type: 'module' }) }) {
  let worker
  let turn = 0

  function stop() {
    turn++
    worker?.terminate()
    worker = undefined
  }

  async function start(clip) {
    stop()
    const mine = turn
    const { exports: x, handle, wake } = ui()
    const current = () => mine === turn && ui().handle === handle
    function tell(progress, rows = []) {
      const wanted = lend(x, [Float64Array.from(rows)], (ptr, n) => x.app_parts_found(handle, clip, progress, ptr, n))
      wake()
      if (!wanted || progress < 0 || progress === 1) stop()
    }
    function fail(message) {
      if (!current()) return
      tell(-1)
      report(message)
    }
    try {
      const [sample, offset, dur, ...bars] = pull(x, Float64Array, (ptr, n) => x.app_parts_job(handle, clip, ptr, n))
      const audio = sample && await store.sample(sample)
      if (!current()) return
      if (!audio) return fail('The recording for this clip is missing.')
      const { rate, channels } = audio
      const from = Math.round(offset * rate)
      const to = Math.min(channels[0].length, from + Math.round(dur * rate))
      let at = from
      const w = worker = open()
      w.onerror = (event) => fail(workerFault(event))
      w.onmessage = ({ data }) => {
        if (!current()) return
        if (data.error) return fail(data.error)
        if (data.rows) return tell(1, data.rows)
        // Finishing takes a moment too.
        tell(0.9 * (at - from) / Math.max(1, to - from))
        if (!current()) return
        if (at >= to) return w.postMessage({ bars })
        const end = Math.min(to, at + PIECE)
        const piece = channels.map((data) => data.slice(at, end))
        at = end
        w.postMessage({ channels: piece }, piece.map((data) => data.buffer))
      }
      w.postMessage({ rate })
    } catch (error) {
      fail(error.message)
    }
  }
  return { start, stop }
}
