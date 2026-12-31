// Run with: node --test web/warm.test.mjs. It needs dist/engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { warmCalls, warmUp } from './warm.js'

test('the engine takes the first plan and really plays its notes', async () => {
  const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
  for (const rate of [44100, 48000, 96000]) assert.ok(warmUp(module, rate) > 0.05)
})

test('an engine has had its calls before it plays, and still does the same', async () => {
  const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
  const [warmed, plain] = [0, 1].map(() => new Engine(module, 48000))
  const calls = {}
  const x = new Proxy({}, { get: (_, name) => (...values) => {
    calls[name] = (calls[name] ?? 0) + 1
    return warmed.x[name](...values)
  } })
  warmCalls({ x, handle: warmed.handle, leftPtr: warmed.leftPtr, rightPtr: warmed.rightPtr })
  // Chrome prepares each of these when it is called for the thousandth time.
  for (const name of ['bl_render', 'bl_room_step', 'bl_position', 'bl_playing', 'bl_meters']) assert.ok(calls[name] >= 1000, name)
  const [a, b] = [warmed, plain].map((engine) => {
    engine.begin(1, 1, 4800)
    engine.write(1, 0, [Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 9))])
    engine.plan(Float64Array.from([2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0.1, 1, 0, 0, 1, 0]))
    engine.x.bl_play(engine.handle, 0)
    engine.render(1024)
    return [engine.x.bl_position(engine.handle), ...engine.left]
  })
  assert.ok(Math.max(...a) > 0.9)
  assert.deepEqual(a, b)
})
