// Renders the song and finishes it away from the page. The page stops it by ending the worker.
import { Engine } from './engine.js'
import { alloc, CHUNK, instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'
import { fetchPart } from './late.js'

// Part of the second step that goes into handing the mix over. The rest is one long call.
const HANDING_OVER = 0.1

async function load(name) {
  const response = await fetchPart(new URL(`./${name}.wasm`, import.meta.url))
  if (!response.ok) throw Error(`${name}.wasm could not be loaded (${response.status})`)
  return WebAssembly.compile(await response.arrayBuffer())
}

let engine
let rate

/** Renders the plan as an export does, and says how far it is. */
async function mix(plan, seconds, span) {
  const render = engine.render.bind(engine)
  let done = 0
  let shown = 0
  engine.render = (frames) => {
    render(frames)
    done += frames
    const percent = Math.min(100, Math.floor((100 * done) / rate / seconds))
    if (percent > shown) postMessage({ step: 1, progress: (shown = percent) / 100 })
  }
  const result = await renderMix(engine, plan, rate, span)
  engine = null
  return result
}

async function finish({ plan, seconds, span, target, amount }) {
  const { blocks, frames, peak } = await mix(plan, seconds, span)
  const x = instantiate(await load('master'))
  const handle = x.master_open(rate, frames)
  if (!handle) throw Error('The song is too long to finish.')
  const before = [new Float32Array(frames), new Float32Array(frames)]
  let at = 0
  for (const [i, block] of blocks.entries()) {
    if (!lend(x, block, (...slices) => x.master_feed(handle, ...slices))) throw Error('The mix has numbers in it that are not sound.')
    block.forEach((data, side) => before[side].set(data, at))
    at += block[0].length
    blocks[i] = null
    if (i % 256 === 0) postMessage({ step: 2, progress: (HANDING_OVER * at) / frames })
  }
  if (!x.master_run(handle, target, amount)) throw Error('The mix could not be finished.')
  const report = pull(x, Float64Array, (ptr, length) => x.master_report(handle, ptr, length))
  const after = [new Float32Array(frames), new Float32Array(frames)]
  const ptrs = [alloc(x, CHUNK * 4), alloc(x, CHUNK * 4)]
  for (let from = 0, count; from < frames; from += count) {
    count = x.master_read(handle, from, ptrs[0], CHUNK, ptrs[1], CHUNK)
    if (!count) throw Error('The finished mix could not be read.')
    ptrs.forEach((ptr, side) => after[side].set(new Float32Array(x.memory.buffer, ptr, count), from))
  }
  return { before, after, report, peak }
}

const steps = {
  async open(data) {
    rate = data.rate
    engine = new Engine(await load('engine'), rate)
  },
  begin({ id, channels, frames }) {
    if (!engine.begin(id, channels, frames)) throw Error('The project holds too much audio to finish.')
  },
  write: ({ id, at, parts }) => void engine.write(id, at, parts),
  finish,
}

globalThis.onmessage = async ({ data }) => {
  try {
    const result = await steps[data.type](data)
    postMessage({ done: true, result }, result ? [...result.before, ...result.after].map((side) => side.buffer) : [])
  } catch (error) {
    // Blood stops with a trap when it gets no more memory, and arrays that do not fit are a RangeError.
    const memory = error instanceof WebAssembly.RuntimeError || error instanceof RangeError || error.message === 'Out of memory'
    postMessage({ error: memory ? 'Bloodline stopped the work, most likely for lack of memory.\nYour song is safe. Close other programs and try again.' : error.message })
  }
}
