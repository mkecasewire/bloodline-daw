// What the page hears of held notes, with the real engine and worklet code. Needs dist/engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { createHeldNotes } from './held-notes.js'

const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
// Hold until the next chord, for every key, without lanes.
const HOLD = Float64Array.from([215, 3, 0, 127, 36, 0])

test('the page hears once of each change, and letting go ends one key or all', () => {
  const engine = new Engine(new WebAssembly.Module(wasm), 48000)
  const { x, handle } = engine
  const heard = []
  const held = createHeldNotes({ rate: 48000, read: (place) => engine.held(place), tell: (message) => heard.push(message) })
  const state = (key) => heard.at(-1).values[key]
  const run = (blocks) => {
    const out = []
    for (let i = 0; i < blocks; i++) {
      out.push(...engine.keys(128))
      held.look(128)
    }
    return out
  }
  engine.noteEffects(HOLD)
  held.watch(0)
  run(20)
  assert.deepEqual([heard.length, state(60), state(128)], [1, 0, -1])
  for (const key of [60, 64]) x.bl_note_key(handle, key, 0.8, true)
  run(20)
  assert.deepEqual([heard.length, state(60), state(64)], [2, 1, 1])
  for (const key of [60, 64]) x.bl_note_key(handle, key, 0, false)
  assert.deepEqual(run(20), [])
  assert.deepEqual([heard.length, state(60), state(64)], [3, 2, 2])
  assert.ok(x.bl_let_held_go(handle, 0, 60))
  assert.deepEqual(run(1), [[60, 0]])
  run(20)
  assert.deepEqual([heard.length, state(60), state(64)], [4, 0, 2])
  assert.ok(x.bl_let_held_go(handle, 0, 129))
  assert.deepEqual(run(1), [[64, 0]])
  run(20)
  assert.deepEqual([heard.length, state(64)], [5, 0])
  // No Hold stands there.
  assert.ok(!x.bl_let_held_go(handle, 1, 129) && engine.held(1) === null)
  held.watch(-1)
  x.bl_note_key(handle, 70, 0.8, true)
  run(20)
  assert.equal(heard.length, 5)
})
