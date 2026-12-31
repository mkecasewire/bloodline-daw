// The worker's comparison with the built module: the part that a clip plays, with its gain and level line.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compareVoices } from './alike-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(readFileSync(new URL('../dist/reference.wasm', import.meta.url))))
const rate = 16000

// Words of half a second with pauses. The first second is only a loud hum, which no clip plays.
const voice = Float32Array.from({ length: 6 * rate }, (_, i) => {
  const t = i / rate
  if (t < 1) return Math.sin(2 * Math.PI * 50 * t)
  if (t % 0.8 > 0.5) return 0
  let v = 0
  for (let k = 1; k < 50; k++) v += Math.sin(2 * Math.PI * 150 * k * t + k * k) / k
  return 0.05 * v
})
const clip = (more) => ({ rate, channels: [voice], offset: 1, dur: 5, gain: 1, line: [], ...more })

test('the gain and the level line of a clip count, and equal tone needs no equaliser', () => {
  const report = compareVoices(x, [clip({ channels: [voice, voice] }), clip({ gain: 0.5, line: [0, 1.5] })])
  assert.equal(report.length, 28)
  assert.equal(report[0], 0)
  for (let b = 0; b < 6; b++) assert.ok(Math.abs(report[4 + 4 * b]) < 0.1, `${report[4 + 4 * b]}`)
  assert.ok(Math.abs(report[25] + 20 * Math.log10(0.75)) < 0.1, `${report[25]}`)
})

test('a clip without a voice says which side it was, and a bad rate is refused', () => {
  const silent = clip({ channels: [new Float32Array(6 * rate)] })
  assert.equal(compareVoices(x, [silent, clip()])[0], 1)
  assert.equal(compareVoices(x, [clip(), silent])[0], 2)
  assert.throws(() => compareVoices(x, [clip({ rate: 100 }), clip()]))
})
