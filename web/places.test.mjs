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

test('each place is made in under two seconds, also at a rate that has to be converted', () => {
  assert.equal(places.length, 40)
  const slow = []
  for (const [, id, seconds] of places) {
    // The better of two, because other work on the computer can only make it slower.
    const times = [0, 1].map(() => {
      const start = performance.now()
      const { channels } = renderBuiltin(engine, { id, bpm: 120, semitones: 0, stereo: true }, 44100)
      assert.deepEqual(channels.map((c) => c.length), [seconds * 44100, seconds * 44100], id)
      return performance.now() - start
    })
    if (Math.min(...times) >= 2000) slow.push(`${id}: ${Math.round(Math.min(...times))} ms`)
  }
  assert.deepEqual(slow, [])
})
