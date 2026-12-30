// Plays a plan as fast as it can, away from the page, and returns its sound.
import { Engine } from './engine.js'
import { chunks } from './wasm.js'
import { renderMix } from './wav.js'

/**
 * Renders a plan through the export path, from frame `first` to the end of what rings on. `samples` are `[id, channels]`.
 * Resolves to two channels.
 */
export async function renderPart({ wasm, rate, plan, samples, first }) {
  const engine = new Engine(await WebAssembly.compile(wasm), rate)
  for (const [id, channels] of samples) {
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('there is not enough memory')
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  const { blocks, frames } = await renderMix(engine, plan, rate)
  const result = [0, 1].map(() => new Float32Array(Math.max(0, frames - first)))
  let at = -first
  for (const block of blocks) {
    const skip = Math.min(block[0].length, Math.max(0, -at))
    if (skip < block[0].length) block.forEach((data, side) => result[side].set(data.subarray(skip), at + skip))
    at += block[0].length
  }
  return result
}

if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = async ({ data }) => {
    try {
      const channels = await renderPart(data)
      postMessage({ channels }, channels.map((side) => side.buffer))
    } catch (error) {
      postMessage({ error: error instanceof WebAssembly.RuntimeError || error instanceof RangeError ? 'there is not enough memory' : error.message })
    }
  }
}
