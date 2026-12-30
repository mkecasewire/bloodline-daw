// Looks for the beats of one clip at a time, for the Beats panel. A new search or a closed panel ends the one before.
import { lend, pull } from './wasm.js'

const WORKER = new URL('./beats-worker.js', import.meta.url)

/** Lets the clip jobs find the tool that makes beats even, and gives back the search: a function of the clip's id. */
export function connectBeats({ ui, store, jobs, report }) {
  jobs.register('Straighten', WORKER)
  let worker

  return async (clip) => {
    worker?.terminate()
    const mine = worker = new Worker(WORKER, { type: 'module' })
    const { exports: x, handle, wake } = ui()

    function reply(progress, words = []) {
      if (worker !== mine) return false
      const wanted = lend(x, [Float64Array.from(words)], (ptr, n) => x.app_beats(handle, clip, progress, ptr, n))
      if (!wanted || progress === 1) stop()
      wake()
      return wanted
    }
    function stop() {
      mine.terminate()
      if (worker === mine) worker = undefined
    }
    function fail(message) {
      if (reply(-1)) report(message)
      stop()
    }

    mine.onerror = (event) => fail(event.message || 'The search for beats failed')
    mine.onmessage = ({ data }) => {
      if (data.error) fail(data.error)
      else if (data.words) {
        if (worker === mine && !reply(1, data.words)) stop()
      } else reply(Math.min(0.99, data.progress))
    }
    try {
      const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
      const audio = sample && await store.sample(sample)
      if (worker !== mine) return
      if (!audio) throw Error('The recording for this clip is missing.')
      const { rate, channels } = audio
      const from = Math.round(offset * rate)
      const parts = channels.map((data) => data.slice(from, from + Math.round(dur * rate)))
      mine.postMessage({ rate, channels: parts, bar: x.app_beats_bar(handle) }, parts.map((data) => data.buffer))
    } catch (error) {
      fail(error.message)
    }
  }
}
