// Run with: node --test web/warm.test.mjs. It needs dist/engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { warmUp } from './warm.js'

test('the engine takes the first plan and really plays its notes', async () => {
  const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
  for (const rate of [44100, 48000, 96000]) assert.ok(warmUp(module, rate) > 0.05)
})
