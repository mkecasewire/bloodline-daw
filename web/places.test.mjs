// Run after `node tools/build.mjs engine`: node --test web/places.test.mjs
// The built-in places (sounds/places.blood), as the app has them made.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderBuiltin } from './builtin.js'
import { instantiate } from './wasm.js'

const engine = await instantiate(new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url))))
const catalogue = await readFile(new URL('../sounds/catalogue.blood', import.meta.url), 'utf8')
const places = [...catalogue.matchAll(/id: "(place-[a-z-]+)".* seconds: ([\d.]+)/g)]

// How long the same sums take here, against 106 ms on the computer where two seconds were chosen. GitHub's are slower on some days.
let sum = 0
function slowness() {
  const kept = new Float64Array(4096)
  const start = performance.now()
  for (let i = 0; i < 40e6; i++) {
    sum = sum * 0.9 + kept[i & 4095] * 0.1 + 1e-9
    kept[(i * 7) & 4095] = sum + Math.abs(sum - 0.5)
  }
  return Math.max(1, (performance.now() - start) / 106)
}

test('each place is made in under two seconds, also at a rate that has to be converted', () => {
  assert.equal(places.length, 40)
  const slow = []
  for (const [, id, seconds] of places) {
    const time = () => {
      const start = performance.now()
      const { channels } = renderBuiltin(engine, { id, bpm: 120, semitones: 0, stereo: true }, 44100)
      assert.deepEqual(channels.map((c) => c.length), [seconds * 44100, seconds * 44100], id)
      return performance.now() - start
    }
    if (time() < 2000) continue
    // Other work on the computer can only make it slower, so it may try again.
    const limit = 2000 * slowness(), again = time()
    if (again >= limit) slow.push(`${id}: ${Math.round(again)} ms, ${Math.round(limit)} allowed`)
  }
  assert.deepEqual(slow, [])
})
