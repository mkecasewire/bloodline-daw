// Plays a plan as fast as it can, away from the page, and returns its sound.
import { Engine } from './engine.js'
import { chunks } from './wasm.js'
import { SILENCE, convertChannels, renderMix } from './wav.js'

/**
 * Renders a plan through the export path, from frame `first` to the end of what rings on, but at least to second `end`, where
 * its last clip ends. What rings on ends at -100 dB, or lower by as much as the song turns it up by `gain` afterwards. Tracks
 * that it only follows can go on for longer in the plan. `samples` are `[id, channels, sourceRate?]`.
 * Resolves to two channels.
 */
export async function renderPart({ wasm, rate, plan, samples, first, end, gain = 1, maxFrames }) {
  const silence = SILENCE / Math.max(1, gain)
  const engine = new Engine(await WebAssembly.compile(wasm), rate)
  for (const [id, raw, sourceRate = rate] of samples) {
    const channels = sourceRate === rate ? raw : await convertChannels(engine.x, raw, sourceRate, rate)
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('there is not enough memory')
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  const { blocks } = await renderMix(engine, plan, rate, { maxFrames, silence })
  let frames = Math.round(end * rate)
  let from = 0
  for (const block of blocks) {
    for (const data of block) {
      let last = data.length
      while (last && from + last > frames && Math.abs(data[last - 1]) <= silence) last--
      if (last) frames = Math.max(frames, from + last)
    }
    from += block[0].length
  }
  frames = Math.min(frames, from)
  const result = [0, 1].map(() => new Float32Array(Math.max(0, frames - first)))
  let at = -first
  for (const block of blocks) {
    const skip = Math.min(block[0].length, Math.max(0, -at))
    // The blocks go on where a track that is only followed is longer.
    const till = Math.min(block[0].length, result[0].length - at)
    if (skip < till) block.forEach((data, side) => result[side].set(data.subarray(skip, till), at + skip))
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
