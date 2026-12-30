// Standalone experiment with the pinned Faust DSP. No vendor JavaScript runs.
import { Engine } from '../../../web/engine.js'

const rate = 48000
const frames = 128
const blocks = 256

function makeSource(module) {
  const engine = new Engine(module, rate)
  const sample = new Float32Array(4096)
  sample[512] = 0.5
  let seed = 17
  for (let i = 1024; i < sample.length; i++) {
    seed = (seed * 48271) % 2147483647
    sample[i] = seed / 2147483647 - 0.5
  }
  const end = sample.length / rate
  const plan = Float64Array.of(
    // Version 2, whole material with one track routed to Main and one clip.
    2, 120, 4, 0, 1, 0, end, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1,
    0, 1, 0, 0, end, 1, 0, 0, 1,
    0, // No notes on this track.
  )
  if (!engine.begin(1, 1, sample.length) || !engine.write(1, 0, [sample]) ||
      engine.plan(plan) || !engine.x.bl_play(engine.handle, 0)) throw Error('Engine rejected the test source')
  return engine
}

function phaser(module) {
  const env = { _sinf: Math.sin, _cosf: Math.cos, _powf: Math.pow, _expf: Math.exp }
  const x = new WebAssembly.Instance(module, { env }).exports
  if (x.getNumInputs(0) !== 2 || x.getNumOutputs(0) !== 2) throw Error('Expected stereo')
  x.init(0, rate)
  // The pinned build has 788 bytes of state at address zero. Use a separate page for planar audio.
  const offset = x.memory.grow(1) * 65536
  const pointers = new Uint32Array(x.memory.buffer, offset, 4)
  const [left, right, outL, outR] = Array.from(pointers, (_, i) => {
    pointers[i] = offset + 16 + i * frames * 4
    return new Float32Array(x.memory.buffer, pointers[i], frames)
  })
  return engine => {
    left.set(engine.left)
    right.set(engine.right)
    x.compute(0, frames, offset, offset + 8)
    engine.left.set(outL)
    engine.right.set(outR)
  }
}

function render(wasm, effect) {
  const engine = makeSource(wasm)
  const process = phaser(effect)
  let firstDry = -1, firstWet = -1, difference = 0
  const trace = new Float32Array(4096)
  for (let at = 0; at < trace.length; at += frames) {
    engine.render(frames)
    const dry = engine.left.slice()
    process(engine)
    trace.set(engine.left, at)
    for (let i = 0; i < frames; i++) {
      if (!Number.isFinite(engine.left[i] + engine.right[i])) throw Error('Non-finite audio')
      if (firstDry < 0 && Math.abs(dry[i]) > 1e-6) firstDry = at + i
      if (firstWet < 0 && Math.abs(engine.left[i]) > 1e-6) firstWet = at + i
      difference += Math.abs(dry[i] - engine.left[i])
    }
  }
  if (firstDry !== 512 || firstWet < 0 || difference < 1) throw Error('Missing or unchanged output')
  return { engine, process, trace, delay: firstWet - firstDry }
}

function time({ engine, process }, wet) {
  const start = performance.now()
  for (let i = 0; i < blocks; i++) {
    engine.render(frames)
    if (wet) process(engine)
  }
  return 1000 * (performance.now() - start) / blocks
}

self.onmessage = async ({ data }) => {
  const [engine, effect] = await Promise.all([
    WebAssembly.compileStreaming(fetch('../../../dist/engine.wasm')),
    WebAssembly.compile(data),
  ])
  const a = render(engine, effect)
  const b = render(engine, effect)
  if (!a.trace.every((v, i) => v === b.trace[i])) throw Error('Replay differed')
  time(a, false)
  time(b, true)
  const dry = [], wet = []
  for (let i = 0; i < 41; i++) {
    if (i % 2 === 0) dry.push(time(a, false))
    wet.push(time(b, true))
    if (i % 2 === 1) dry.push(time(a, false))
  }
  function stats(values) {
    values.sort((x, y) => x - y)
    return values[20].toFixed(2) + ' / ' + values[38].toFixed(2) + ' µs'
  }
  postMessage([
    '41 batches × 256 stereo blocks × 128 frames, median / p95 per block',
    'Engine alone      ' + stats(dry),
    'Engine + phaser   ' + stats(wet),
    'First wet frame minus dry frame    ' + a.delay + ' samples',
    'Two fresh renders matched across 4096 left-channel frames.',
  ].join('\n'))
}
