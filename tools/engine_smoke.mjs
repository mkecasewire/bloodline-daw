// Drives dist/engine.wasm the way the worklet does. Exits non-zero when an assertion fails.
// Usage: node tools/engine_smoke.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const RATE = 48000
const BLOCK = 128
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const { instance } = await WebAssembly.instantiate(wasm, {})
const x = instance.exports
x.__wasm_call_ctors?.()

/** Allocates in wasm memory; the second argument of `blood_alloc` is the alignment. */
function alloc(bytes) {
  const ptr = x.blood_alloc(bytes, 16) >>> 0
  assert.notEqual(ptr, 0)
  return ptr
}

/** Copies `data` into wasm memory, calls `use(pointer, length)` and frees it. */
function lend(data, use) {
  const ptr = alloc(data.byteLength)
  new data.constructor(x.memory.buffer, ptr, data.length).set(data)
  try {
    return use(ptr, data.length)
  } finally {
    x.blood_free(ptr, data.byteLength)
  }
}

function plan(trackCount, clips) {
  const words = [2, 120, 4, 0, 0, 0, 0, 1, trackCount, 0, 0, 0, 0, 1, 1, clips.length, 0, 0, 0, 0]
  for (let i = 0; i < trackCount; i++) words.push(i + 1, 1 / trackCount, 0, 1, 0, trackCount)
  return Float64Array.from([...words, ...clips.flat(), ...Array(trackCount).fill(0)])
}

const h = x.bl_open(RATE)
assert.notEqual(h, 0n)
assert.equal(x.bl_open(1), 0n)
// Every open page holds an engine. What only some songs need is made when a plan asks for it.
const idle = x.memory.buffer.byteLength / 1048576
console.log(`memory at rest: ${idle.toFixed(1)} MB`)
assert.ok(idle < 4, `an engine without a song takes ${idle.toFixed(1)} MB`)
assert.equal(x.bl_sample_begin(h, 1, 1, 536870911), 0)

const sine = Float32Array.from({ length: RATE * 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE))
assert.equal(x.bl_sample_begin(h, 1, 1, sine.length), 1)
for (let at = 0; at < sine.length; at += 4096) {
  assert.equal(lend(sine.subarray(at, at + 4096), (p, n) => x.bl_sample_write(h, 1, 0, at, p, n)), 1)
}
assert.equal(lend(plan(1, [[0, 1, 0, 0, 2, 1, 0, 0, 1]]), (p, n) => x.bl_plan(h, p, n)), 0)
assert.equal(lend(Float64Array.of(2), (p, n) => x.bl_plan(h, p, n)), 2)
assert.equal(x.bl_play(h, 0), 1)

const left = alloc(BLOCK * 4)
const right = alloc(BLOCK * 4)
const heard = new Float32Array(BLOCK * 375)
for (let at = 0; at < heard.length; at += BLOCK) {
  assert.equal(x.bl_render(h, left, BLOCK, right, BLOCK), BLOCK)
  heard.set(new Float32Array(x.memory.buffer, left, BLOCK), at)
}
let crossings = 0
let peak = 0
for (let i = 1; i < heard.length; i++) {
  if (heard[i - 1] < 0 && heard[i] >= 0) crossings++
  peak = Math.max(peak, Math.abs(heard[i]))
}
assert.ok(Math.abs(crossings - 440) <= 1, `440 Hz came out as ${crossings} Hz`)
assert.ok(Math.abs(peak - 0.5) < 1e-3, `a peak of 0.5 came out as ${peak}`)
assert.equal(x.bl_position(h), 1)
const peaks = lend(new Float32Array(4), (p, n) => {
  assert.equal(x.bl_meters(h, p, n), 4)
  return new Float32Array(x.memory.buffer, p, n).slice()
})
for (const p of peaks) assert.ok(Math.abs(p - 0.5) < 1e-3)

for (const [index, bars] of [2, 4, 4, 4].entries()) {
  const frames = x.bl_demo_sample(index, 120, RATE, 0, 0, 0, 0)
  assert.equal(frames, bars * 2 * RATE)
  const l = alloc(frames * 4)
  const r = alloc(frames * 4)
  const start = performance.now()
  assert.equal(x.bl_demo_sample(index, 120, RATE, l, frames, r, frames), frames)
  const ms = performance.now() - start
  const loudest = new Float32Array(x.memory.buffer, l, frames).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
  assert.ok(loudest > 0.05 && loudest < 0.36)
  console.log(`demo ${index}: ${frames} frames in ${ms.toFixed(0)} ms`)
  // The drums must be recognised; the rest may be unclear, or half or double.
  const found = x.bl_tempo(l, frames, r, frames, RATE)
  assert.ok(index === 0 ? found === 120 : [0, 60, 120, 240].includes(found), `demo ${index}: ${found} bpm`)
  x.blood_free(l, frames * 4)
  x.blood_free(r, frames * 4)
}

/** Median and 99th percentile, in microseconds, of one 128-frame render of 16 tracks with 8 clips each. */
function time(label, clipAt) {
  const clips = Array.from({ length: 128 }, (_, i) => [i >> 3, 1, clipAt(i & 7), 0, 2, 0.1, 0.01, 0.01, 1])
  assert.equal(lend(plan(16, clips), (p, n) => x.bl_plan(h, p, n)), 0)
  assert.equal(x.bl_play(h, 0), 1)
  const times = []
  for (let i = 0; i < 700; i++) {
    const start = performance.now()
    x.bl_render(h, left, BLOCK, right, BLOCK)
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  const us = (q) => (times[Math.floor(times.length * q)] * 1000).toFixed(1)
  console.log(`${label}: median ${us(0.5)} us, 99% ${us(0.99)} us of the ${((BLOCK / RATE) * 1e6).toFixed(0)} us in a block`)
}
time('16 tracks, 8 clips one after another', (i) => i * 2)
time('16 tracks, 8 clips all at once', () => 0)

// Compare the first block of an edit with a settled block at the same track density.
// Only time rendering. Alternate the last clip's gain to force a fresh crossfade.
function editCost(tracks, count) {
  const clips = Array.from({ length: count }, (_, i) => [i % tracks, 1, 2 * Math.floor(i / tracks), 0, 2, 1, 0, 0, 1])
  const words = plan(tracks, clips)
  const render = () => {
    const start = performance.now()
    const frames = x.bl_render(h, left, BLOCK, right, BLOCK)
    const elapsed = performance.now() - start
    assert.equal(frames, BLOCK)
    return elapsed * 1000
  }
  const edits = []
  const settled = []
  for (let i = 0; i < 41; i++) {
    words[words.length - tracks - 4] = i % 2
    assert.equal(lend(words, (p, n) => x.bl_plan(h, p, n)), 0)
    edits.push(render())
    render() // Finish the 144-frame crossfade.
    settled.push(render())
  }
  const median = (xs) => xs.sort((a, b) => a - b)[20]
  const edit = median(edits)
  const steady = median(settled)
  console.log(`${tracks} tracks / ${count} clips: edit ${edit.toFixed(1)} us, settled ${steady.toFixed(1)} us`)
  return edit / steady
}
editCost(32, 2000)
editCost(128, 5000)
const ratio = editCost(256, 10000)
// Allow headroom for timing noise but catch a full scan of every clip per track.
assert.ok(ratio < 6, `editing took ${ratio.toFixed(1)} times the settled render cost`)

assert.equal(x.bl_stop(h), 1)
assert.equal(x.bl_playing(h), 0)
assert.equal(x.bl_close(h), 1)
assert.equal(x.bl_render(h, left, BLOCK, right, BLOCK), 0)
console.log('engine smoke test passed')
