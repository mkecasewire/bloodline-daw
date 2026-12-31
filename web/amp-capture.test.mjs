// Run after `node tools/build.mjs`: node --test web/amp-capture.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createAmpCaptures } from './amp-capture.js'
import { instantiate } from './wasm.js'

test('a capture is taken only by its effect, and a file that is too large is not even read', async () => {
  const x = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const handle = x.open_surface(1440, 900, 0)
  const kept = []
  const said = []
  let calls = 0
  const captures = createAmpCaptures({
    ui: () => ({ exports: { ...x, app_capture_open: (...args) => { calls++; return x.app_capture_open(...args) } }, handle, wake() {} }),
    pick: async () => null, keep: async (id, sample) => kept.push(id, sample), report: (text) => said.push(text),
  })
  const file = new File(['{"architecture":"LSTM"}'], 'Amp.nam')
  // No such effect is open.
  assert.equal(captures.takes([file], [700, 800]), false)
  await captures.open(file)
  await captures.perform(0)
  await captures.perform(999)
  assert.equal(calls, 1)
  assert.deepEqual(kept, [])
  await captures.open({ name: 'Huge.nam', size: 2 ** 40, arrayBuffer: assert.fail })
  assert.match(said.join(), /Huge\.nam is too large/)
})
