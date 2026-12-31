// Plays a note of each relative of a sound for "Between two sounds…", so that the app offers only those that can be heard and do not
// hurt. See "Between two sounds" in docs/architecture.md.
import { workerPlayer } from './capture-instrument.js'
import { lend, planSamples, pull } from './wasm.js'

/** `audio` gives samples, `wasm()` resolves to the bytes of the engine, and `player` stands in for the worker in tests. */
export function createBlendRelatives({ ui, audio, wasm, player = workerPlayer }) {
  let job = null

  function stop() {
    job?.abort()
    job = null
  }

  /** Plays the notes of the app, each for so many seconds, until it has no more. */
  async function start(seconds) {
    stop()
    const mine = (job = new AbortController())
    const { exports: x, handle, wake } = ui()
    const active = () => job === mine && ui().handle === handle
    const done = (problem = '') => {
      lend(x, [new TextEncoder().encode(problem.slice(0, 256))], (ptr, n) => x.app_blend_done(handle, ptr, n))
      wake()
    }
    let play = null
    try {
      const rate = audio.sampleRate()
      play = await player({ wasm: await wasm(), rate })
      const loaded = new Set()
      while (active()) {
        const plan = pull(x, Float64Array, (ptr, n) => x.app_blend_input(handle, ptr, n))
        if (!plan.length) return done()
        for (const id of planSamples(plan)) {
          if (loaded.has(id)) continue
          const sample = await audio.load(id)
          if (!sample) throw Error('some of its audio is missing from storage')
          await play.load(id, sample.channels)
          loaded.add(id)
        }
        const [left, right = left] = await play.play(plan, Math.round(seconds * rate))
        if (!active() || !lend(x, [left, right], (l, n, r, m) => x.app_blend_heard(handle, rate, l, n, r, m))) return
        wake()
      }
    } catch (error) {
      // After a trap the app cannot take anything any more.
      if (error instanceof WebAssembly.RuntimeError) throw error
      if (active()) done((error.message || 'a background task failed').replace(/\.$/, ''))
    } finally {
      play?.close?.()
      if (job === mine) job = null
    }
  }

  return { start, stop }
}
