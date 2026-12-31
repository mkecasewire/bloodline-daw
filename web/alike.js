// The host's part of "Sound like this one…": hands the recordings of the clips to the worker and its report to the app.
import { lend, pull } from './wasm.js'

/** `read(clip)` gives a clip's recording with its place, gain and level line; `show` tells what went wrong. */
export function createAlike({ ui, read, show }) {
  let current = null
  function stop() {
    current?.worker?.terminate()
    current = null
  }
  async function start() {
    stop()
    const { exports: x, handle, wake } = ui()
    const mine = (current = {})
    function end(report) {
      if (current !== mine) return
      stop()
      lend(x, [Float64Array.from(report)], (...args) => x.app_alike_found(handle, ...args))
      wake()
    }
    function fail(error) {
      if (current !== mine) return
      show(error.message || 'The clips could not be compared.')
      end([])
    }
    try {
      const clips = pull(x, Float64Array, (ptr, n) => x.app_alike_clips(handle, ptr, n))
      const recordings = await Promise.all(Array.from(clips, read))
      if (current !== mine) return
      mine.worker = new Worker(new URL('./alike-worker.js', import.meta.url), { type: 'module' })
      mine.worker.onerror = fail
      mine.worker.onmessage = ({ data }) => (data.error ? fail(Error(data.error)) : end(data.report))
      mine.worker.postMessage(recordings, recordings.flatMap(({ channels }) => channels.map((c) => c.buffer)))
    } catch (error) {
      fail(error)
    }
  }
  return { start, stop }
}
