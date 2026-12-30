// Plays short plans one after another with one engine, away from the page, for sampled copies of instruments.
import { Engine } from './engine.js'
import { chunks } from './wasm.js'

const BLOCK = 4096

/** An engine at `rate` that keeps its samples between plans. */
export async function createPlayer({ wasm, rate }) {
  const engine = new Engine(await WebAssembly.compile(wasm), rate)
  return {
    /** Adds a sample or replaces it. */
    load(id, channels) {
      if (!engine.begin(id, channels.length, channels[0].length)) throw Error('there is not enough memory')
      for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
    },

    /** The first `frames` of a plan as two channels, without the delay of its effects. */
    play(plan, frames) {
      // The second stop also forgets what still rings. Each needs a moment, in which the sound fades out.
      for (let stop = 0; stop < 2; stop++) {
        engine.x.bl_stop(engine.handle)
        engine.render(BLOCK)
      }
      const code = engine.plan(plan)
      if (code) throw Error(`the engine refused the notes (code ${code})`)
      if (!engine.x.bl_play(engine.handle, 0)) throw Error('the engine could not play the notes')
      const sides = [new Float32Array(frames), new Float32Array(frames)]
      let at = -engine.x.bl_latency(engine.handle)
      while (at < frames) {
        const size = Math.min(BLOCK, frames - at)
        engine.render(size)
        const skip = Math.min(size, Math.max(0, -at))
        if (skip < size) [engine.left, engine.right].forEach((data, side) => sides[side].set(data.subarray(skip, size), at + skip))
        at += size
      }
      return sides
    },
  }
}

if (typeof WorkerGlobalScope !== 'undefined') {
  let player = null
  onmessage = async ({ data }) => {
    try {
      player ??= await createPlayer(data)
      for (const [id, channels] of data.samples ?? []) player.load(id, channels)
      const channels = data.plan ? player.play(data.plan, data.frames) : []
      postMessage({ channels }, channels.map((side) => side.buffer))
    } catch (error) {
      postMessage({ error: error instanceof WebAssembly.RuntimeError || error instanceof RangeError ? 'there is not enough memory' : error.message })
    }
  }
}
