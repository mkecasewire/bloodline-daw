// Run after `node tools/build.mjs process`: node --test web/swell-before.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { makeSwell } from './swell-before.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/process.wasm', import.meta.url))))
const rate = 48000
const word = Float32Array.from({ length: rate / 2 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 330 * (i + 0.5) / rate))
const loud = (data) => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)

test('a swell grows towards its end, as loud there as the clip, and is no longer than asked', () => {
  const given = word.slice()
  const swell = makeSwell(x, { rate, channels: [given], seconds: 2, room: 11, high: 5000 })
  assert.deepEqual(given, word)
  const n = swell[0].length
  assert.ok(n <= 2 * rate && n > 1.99 * rate)
  for (const data of swell) {
    const quarters = [0, 1, 2, 3].map((i) => loud(data.subarray(i * n / 4, (i + 1) * n / 4)))
    for (const i of [1, 2, 3]) assert.ok(quarters[i] > 1.5 * quarters[i - 1], quarters.join())
  }
  const most = Math.max(...swell.map((data) => data.reduce((high, v) => Math.max(high, Math.abs(v)), 0)))
  assert.ok(Math.abs(most - 0.5) < 0.001)
})

test('silence is refused in words', () => {
  assert.throws(() => makeSwell(x, { rate, channels: [new Float32Array(100)], seconds: 1, room: 8, high: 0 }), /is silent/)
})
