// Lets the app hear each drum of an instrument, or the kicks of a loop, for "Tune to the song…". See "Tuning drums" in
// docs/architecture.md. The app measures the pitch.
import { workerPlayer } from './capture-instrument.js'
import { drums } from './listen.js'
import { lend, planSamples, pull } from './wasm.js'

// What `drums` calls a kick, and the hats, which leave the lows alone.
const KICK = 0
const HATS = [2, 3]
// How many kicks of a loop are measured, the strongest first, and how long each may ring, in seconds.
const KICKS = 8
const LEAST = 0.1
const MOST = 0.7

/** The parts of a loop in which a kick rings alone but for hats, as `[from, to]` in seconds. `rows` is what `drums` gives. */
export function kickParts(rows, length) {
  const parts = []
  for (const [i, [from, kind, strength]] of rows.entries()) {
    if (kind !== KICK) continue
    const next = rows.slice(i + 1).find(([, other]) => !HATS.includes(other))?.[0] ?? length
    const to = Math.min(next, length, from + MOST)
    if (to - from >= LEAST) parts.push({ from, to, strength })
  }
  return parts.sort((a, b) => b.strength - a.strength).slice(0, KICKS).map(({ from, to }) => [from, to])
}

/** `audio` and `store` give samples, `wasm()` resolves to the bytes of the engine, and `player` and `hits` stand in for the workers in tests. */
export function createDrumRing({ ui, audio, store, wasm, player = workerPlayer, hits = drums }) {
  let job = null

  function stop() {
    job?.abort()
    job = null
  }

  async function start() {
    stop()
    const mine = (job = new AbortController())
    const { exports: x, handle, wake } = ui()
    const active = () => job === mine && ui().handle === handle
    const heard = (place, rate, [left, right = new Float32Array(0)]) => {
      const taken = lend(x, [left, right], (l, n, r, m) => x.app_drum_ring_heard(handle, place, rate, l, n, r, m))
      wake()
      return taken
    }
    const done = (problem = '') => {
      lend(x, [new TextEncoder().encode(problem.slice(0, 256))], (ptr, n) => x.app_drum_ring_done(handle, ptr, n))
      wake()
    }

    async function loop(clip) {
      const [sample, offset, length] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
      const source = sample && (await store.sample(sample))
      if (!active()) return
      if (!source) throw Error('the recording of this clip is missing')
      const { rate, channels } = source
      const cut = (from, to) => channels.map((data) => data.slice(Math.round((offset + from) * rate), Math.round((offset + to) * rate)))
      const rows = await hits({ rate, channels: cut(0, length) }, () => {}, mine.signal)
      for (const [i, part] of kickParts(rows, length).entries()) if (!active() || !heard(i, rate, cut(...part))) return
    }

    let play = null
    async function pads(keys, seconds) {
      const rate = audio.sampleRate()
      play = await player({ wasm: await wasm(), rate })
      const loaded = new Set()
      for (const [place, key] of keys.entries()) {
        if (!active()) return
        const plan = pull(x, Float64Array, (ptr, n) => x.app_drum_ring_input(handle, key, ptr, n))
        if (!plan.length) throw Error('the instrument could not be played')
        for (const id of planSamples(plan)) {
          if (loaded.has(id)) continue
          const sample = await audio.load(id)
          if (!sample) throw Error('some of its audio is missing from storage')
          await play.load(id, sample.channels)
          loaded.add(id)
        }
        const sound = await play.play(plan, Math.round(seconds * rate))
        if (!active() || !heard(place, rate, sound)) return
      }
    }

    try {
      const text = new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_drum_ring_request(handle, ptr, n)))
      if (!text) return
      const { clip, keys, seconds } = JSON.parse(text)
      await (clip ? loop(clip) : pads(keys, seconds))
      if (active()) done()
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
