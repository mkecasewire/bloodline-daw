// Drive the complete offline path, including both wasm bridges, with deterministic test signals.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkMix } from '../web/advice-worker.js'

const rate = 16000
const analyser = new WebAssembly.Module(readFileSync(new URL('../dist/advice.wasm', import.meta.url)))
const wasm = readFileSync(new URL('../dist/engine.wasm', import.meta.url))

async function report(sources) {
  const n = sources.length
  const tracks = sources.flatMap(({ mute }, i) => [i + 1, 1, 0, mute ? 0 : 1, 0, n])
  const clips = sources.flatMap(({ start = 0, channels }, i) => [i, i + 1, start, 0, channels[0].length / rate, 1, 0, 0, 1])
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 0.01, n, 0, 0, 0, 0, 1, 1, n, 0, 0, 0, 0,
    ...tracks, ...clips, ...Array(n).fill(0),
  ])
  const result = await checkMix({
    plan, rate, wasm, analyser,
    sample(id) {
      assert.ok(!sources[id - 1].mute)
      return sources[id - 1]
    },
    progress(fraction) { assert.ok(fraction >= 0 && fraction < 1) },
  })
  return JSON.parse(new TextDecoder().decode(result))
}

test('an empty song has no mix findings', async () => {
  assert.deepEqual(await report([]), [])
})

test('a song with every mix fault reports where, how much and what to try', async () => {
  const tone = (hz, gain) => Float32Array.from({ length: rate * 2 }, (_, i) => gain * Math.sin(2 * Math.PI * hz * i / rate))
  const clipped = tone(440, 0.1)
  clipped[1234] = -1.25
  const noisy = tone(440, 0.25)
  let seed = 232
  for (let i = rate / 2; i < noisy.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    noisy[i] = (seed / 2 ** 31 - 1) * 0.004
  }
  const rows = await report([
    { channels: [clipped] },
    { channels: [tone(1000, 0.2)] },
    { channels: [tone(1030, 0.17)] },
    { channels: [tone(90, 0.3), tone(90, -0.27)] },
    { channels: [tone(220, 0.25).map((x) => x - 0.02)] },
    { channels: [tone(50, 0.01)] },
    { channels: [noisy] },
    { channels: [new Float32Array(rate * 2)] },
    { channels: [tone(100, 0.25).subarray(8064)], start: 8064 / rate },
    { channels: [clipped], mute: true },
  ])
  const expected = [
    [0, 'Loudness outside the target'],
    [1, 'Clipping'],
    [1, 'High true peak'],
    [2, 'Tracks share a frequency range'],
    [4, 'Bass lost in mono'],
    [5, 'DC offset'],
    [6, 'Mains hum'],
    [7, 'Noise in a gap'],
    [8, 'Silent track'],
    [9, 'Click at a clip edge'],
  ]
  for (const [id, title] of expected) {
    const row = rows.find((r) => r.id === id && r.title === title)
    assert.ok(row, title)
    assert.ok(row.at >= 0 && row.at <= 2 && row.detail && row.action)
  }
  assert.equal(rows.find((r) => r.title === 'Clipping').at, 1234 / rate)
  assert.equal(rows.find((r) => r.title === 'Tracks share a frequency range').other, 3)
  assert.ok(rows.every((r) => r.id !== 10))
})
