// Plays a part of a template before it is chosen. See "Templates" in docs/architecture.md.
import { toEars } from './to-ears.js'
import { lend, mixPlan, pull } from './wasm.js'
import { workerFault } from './late.js'

// How much of a template is heard: four bars, and never more than this, with a fade at the end, in seconds.
const LENGTH = 18
const FADE = 1.5
// The first piece is short, so that it is ready at once. The others keep ahead of it.
const FIRST_PIECE = 0.2
const PIECE = 0.5
// The time between handing over the first piece and hearing it.
const AHEAD = 0.05
const STOP = 0.02

/** The plan of template `place` and the seconds at which its loop starts and how much of it to play. `app` is a fresh one. */
export function readTemplate(x, app, place) {
  if (!x.app_template(app, place)) throw Error('there is no such template')
  const { project } = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(app, ptr, n))))
  const plan = mixPlan(pull(x, Float64Array, (ptr, n) => x.app_plan(app, 0, ptr, n)))
  const bpm = Array.isArray(project.bpm) ? project.bpm[0].bpm : project.bpm
  const beat = 60 / bpm
  const meter = project.beats_per_bar
  const beats = Array.isArray(meter) ? (meter[0]?.beats ?? 4) : (typeof meter === 'number' ? meter : 4)
  const loop = beat * (project.loop_end - project.loop_start)
  return { plan, from: beat * project.loop_start, seconds: Math.min(LENGTH, beat * 4 * beats, loop) }
}

/** Renders `seconds` of a plan from `from`, piece after piece as `[left, right]`, with a fade at the end. */
export function* pieces(engine, { plan, from, seconds }, rate) {
  const code = engine.plan(plan)
  if (code) throw Error(`the engine refused it (code ${code})`)
  if (!engine.x.bl_play(engine.handle, from)) throw Error('the engine refused its start')
  for (let early = engine.x.bl_latency(engine.handle); early > 0; early -= 4096) engine.render(Math.min(4096, early))
  const frames = Math.round(seconds * rate)
  const fade = Math.round(FADE * rate)
  for (let at = 0; at < frames; ) {
    const size = Math.min(frames - at, Math.round((at ? PIECE : FIRST_PIECE) * rate))
    const piece = [new Float32Array(size), new Float32Array(size)]
    for (let i = 0; i < size; i += 4096) {
      engine.render(Math.min(4096, size - i))
      piece[0].set(engine.left, i)
      piece[1].set(engine.right, i)
    }
    for (const data of piece) for (let i = Math.max(0, frames - fade - at); i < size; i++) data[i] *= (frames - at - i) / fade
    at += size
    yield piece
  }
}

/** Puts pieces after each other into `context`. `onEnd` is called when the last one has been heard. */
function createLine(context, onEnd) {
  const gain = context.createGain()
  gain.connect(toEars(context))
  const sources = new Set()
  let next = 0
  let done = false
  return {
    add([left, right], rate) {
      const buffer = context.createBuffer(2, left.length, rate)
      buffer.copyToChannel(left, 0)
      buffer.copyToChannel(right, 1)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      // A piece that comes too late, on a computer that cannot keep up, leaves a gap.
      if (next < context.currentTime) next = Math.ceil((context.currentTime + AHEAD) * rate) / rate
      source.start(next)
      next += left.length / rate
      sources.add(source)
      source.onended = () => {
        sources.delete(source)
        if (done && !sources.size) onEnd()
      }
    },
    finish() {
      done = true
      if (!sources.size) onEnd()
    },
    stop() {
      done = false
      const now = context.currentTime
      gain.gain.setValueAtTime(1, now)
      gain.gain.linearRampToValueAtTime(0, now + STOP)
      for (const source of sources) source.stop(now + STOP)
    },
  }
}

/**
 * `hidden(use)` calls `use` with a fresh app, and `context()` gives the output. `loadEngine` resolves to the bytes of
 * engine.wasm. `ended()` tells the app that nothing plays any more.
 */
export function createTemplateSound({ ui, hidden, context, loadEngine, ended, report, start = () => new Worker(new URL('./template-worker.js', import.meta.url), { type: 'module' }) }) {
  let worker = null
  // The bytes of the engine that it has.
  let sent
  let line = null
  // Counts what was asked for, so that late pieces of an earlier template are left out.
  let turn = 0

  function stop() {
    turn++
    line?.stop()
    line = null
  }

  function fail(error) {
    stop()
    worker?.terminate()
    worker = null
    sent = null
    ended()
    report(`This template could not be played: ${error.message}.`)
  }

  return {
    /** Plays the template at `place`, counted from 1, or nothing with 0. */
    async hear(place) {
      stop()
      if (!place) return worker?.postMessage({ turn })
      const mine = turn
      try {
        const { exports } = ui()
        const song = hidden((app) => readTemplate(exports, app, place))
        const wasm = await loadEngine(song.plan)
        if (mine !== turn) return
        if (!worker) {
          worker = start()
          worker.onerror = (event) => fail(Error(workerFault(event)))
          worker.onmessage = ({ data }) => {
            if (data.turn !== turn) return
            if (data.error) return fail(Error(data.error))
            if (data.piece) line.add(data.piece, data.rate)
            else line.finish()
          }
        }
        const output = context()
        line = createLine(output, () => {
          if (mine === turn) ended()
        })
        worker.postMessage({ wasm: wasm === sent ? undefined : wasm, turn, song, rate: output.sampleRate })
        sent = wasm
      } catch (error) {
        if (error instanceof WebAssembly.RuntimeError) throw error
        if (mine === turn) fail(error)
      }
    },
  }
}
