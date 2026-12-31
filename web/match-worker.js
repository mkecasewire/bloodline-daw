// Renders the song and matches it to a goal or measured reference away from the page.
// The page stops it by ending the worker.
import { Engine } from './engine.js'
import { alloc, CHUNK, instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'
import { fetchPart } from './late.js'

const HANDING_OVER = 0.1

const PRESET_GOALS = [
  [0, 0, 0, 0, -14, -1, 12, 0, 1],       // Streaming (tone left alone)
  [0, 0, 0, 0, -14, -1, 12, 0, 1],       // Balanced
  [2, 1, -1, -2, -14, -1, 12, 0, 1],     // Warm
  [-2, -1, 1, 2, -14, -1, 12, 0, 1],     // Bright
]

async function load(name) {
  const response = await fetchPart(new URL(`./${name}.wasm`, import.meta.url))
  if (!response.ok) throw Error(`${name}.wasm could not be loaded (${response.status})`)
  return WebAssembly.compile(await response.arrayBuffer())
}

let engine
let rate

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

async function runMatch({ plan, seconds, span, goal, reference, amount }) {
  const { blocks, frames } = await mix(plan, seconds, span)
  const x = instantiate(await load('reference'))
  const handle = x.reference_suggest_open(rate, frames)
  if (!handle) throw Error('The song is too long to match.')
  const before = [new Float32Array(frames), new Float32Array(frames)]
  let at = 0
  for (const [i, block] of blocks.entries()) {
    if (!lend(x, block, (...slices) => x.reference_suggest_feed(handle, ...slices))) {
      throw Error('The mix has numbers in it that are not sound.')
    }
    block.forEach((data, side) => before[side].set(data, at))
    at += block[0].length
    blocks[i] = null
    if (i % 256 === 0) postMessage({ step: 2, progress: (HANDING_OVER * at) / frames })
  }
  const goalValues = goal === 4 ? Float64Array.from(reference) : new Float64Array(0)
  const ok = lend(x, [goalValues], (ptr, len) => x.reference_suggest_run(handle, goal, ptr, len, amount))
  if (!ok) {
    x.reference_suggest_close(handle)
    throw Error('The mix could not be matched.')
  }
  const base = pull(x, Float64Array, (ptr, length) => x.reference_suggest_report(handle, ptr, length))
  const goalProfile = goal === 4 ? reference : PRESET_GOALS[goal] ?? PRESET_GOALS[0]
  const report = new Float64Array(30)
  report.set(base, 0)
  report.set(goalProfile, 21)
  const after = [new Float32Array(frames), new Float32Array(frames)]
  const ptrs = [alloc(x, CHUNK * 4), alloc(x, CHUNK * 4)]
  for (let from = 0, count; from < frames; from += count) {
    count = x.reference_suggest_read(handle, from, ptrs[0], CHUNK, ptrs[1], CHUNK)
    if (!count) {
      x.reference_suggest_close(handle)
      throw Error('The matched preview could not be read.')
    }
    ptrs.forEach((ptr, side) => after[side].set(new Float32Array(x.memory.buffer, ptr, count), from))
  }
  x.reference_suggest_close(handle)
  return { before, after, report }
}

const steps = {
  async open(data) {
    rate = data.rate
    engine = new Engine(await load('engine'), rate)
  },
  begin({ id, channels, frames }) {
    if (!engine.begin(id, channels, frames)) throw Error('The project holds too much audio to match.')
  },
  write: ({ id, at, parts }) => void engine.write(id, at, parts),
  match: runMatch,
}

globalThis.onmessage = async ({ data }) => {
  try {
    const result = await steps[data.type](data)
    postMessage({ done: true, result }, result ? [...result.before, ...result.after].map((side) => side.buffer) : [])
  } catch (error) {
    const memory = error instanceof WebAssembly.RuntimeError || error instanceof RangeError || error.message === 'Out of memory'
    postMessage({ error: memory ? 'Bloodline stopped the work, most likely for lack of memory.\nYour song is safe. Close other programs and try again.' : error.message })
  }
}
