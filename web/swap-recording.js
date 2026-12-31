// "Replace a recording everywhere…" on the page: reads the file that somebody chooses, and hears where the new recording begins in
// the old one. app/swap_recording.blood has the panel.
import { resampleChannels } from './wav.js'
import { lend } from './wasm.js'

/**
 * Answers request 979 of the app. `pick()` gives a file or null, `decode(file)` its sound and `tempo(file, sample)` its tempo or 0.
 * What was read from files are `strays`, so that no saved song has them unless it uses them when the panel closes.
 */
export function createSwapRecording({ ui, store, strays, pick, decode, tempo, report, work = () => new Worker(new URL('./align-worker.js', import.meta.url), { type: 'module' }) }) {
  // Everything that was read since the panel opened. Going back from one file to another needs both.
  let samples = new Map()
  // A new file, a comparison with a song recording or closing the panel supersedes the previous choice.
  let turn = 0
  let worker

  function hush() {
    turn++
    worker?.terminate()
    worker = undefined
  }

  function end() {
    hush()
    const read = samples
    samples = new Map()
    strays.drop(read)
  }

  function tell(id) {
    const { exports: x, handle, wake } = ui()
    x.app_swap_file(handle, id)
    wake()
  }

  async function choose() {
    hush()
    const mine = turn
    const own = samples
    try {
      const file = await pick()
      if (mine !== turn) return
      if (!file) return tell(0)
      const sample = await decode(file)
      const bpm = await tempo(file, sample)
      if (mine !== turn) return
      const id = await strays.add(own, file.name.replace(/\.[^.]+$/, '') || file.name, sample)
      // What came in after the end was not there to be dropped.
      if (own !== samples) return strays.drop(own)
      if (mine !== turn) return
      const { exports: x, handle } = ui()
      if (bpm) x.app_import_tempo(handle, id, bpm)
      tell(id)
    } catch (error) {
      if (mine !== turn) return
      tell(0)
      report(`The file was not read: ${error.message}.`)
    }
  }

  async function compare() {
    hush()
    const mine = turn
    const { exports: x, handle } = ui()
    const pair = lend(x, [new Uint32Array(2)], (ptr, n) => x.app_swap_pair(handle, ptr, n) && [...new Uint32Array(x.memory.buffer, ptr, n)])
    if (!pair) return
    function found({ ok = false, offsetS = NaN, flipped = false } = {}) {
      if (mine !== turn) return
      hush()
      const { exports: x, handle, wake } = ui()
      x.app_swap_shift(handle, ...pair, ok ? offsetS : NaN, flipped)
      wake()
    }
    try {
      const [old, next] = await Promise.all(pair.map((id) => store.sample(id)))
      if (mine !== turn) return
      if (!old || !next) return found()
      const channels = next.rate === old.rate ? next.channels.map((data) => data.slice()) : resampleChannels(next.channels, next.rate, old.rate)
      const ref = { rate: old.rate, channels: old.channels.map((data) => data.slice()) }
      worker = work()
      worker.onerror = () => found()
      worker.onmessage = ({ data }) => { if (data.error) found(); else if (data.done) found(data.results[0]) }
      worker.postMessage({ ref, targets: [{ id: 0, rate: old.rate, channels }] }, [...ref.channels, ...channels].map((data) => data.buffer))
    } catch {
      // The two can still take each other's place without being lined up.
      found()
    }
  }

  /** What the app asks for: 0 stops, 1 chooses a file, 2 compares the two recordings. */
  return async (what) => (what === 0 ? end() : what === 1 ? choose() : compare())
}
