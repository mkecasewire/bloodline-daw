import assert from 'node:assert/strict'
import test from 'node:test'
import { renderer } from './blood-ui/render.js'

/** Replaces a global for one test. Node 20 has no `navigator`, and no Node has a `location`. */
function set(t, name, value) {
  const own = Object.getOwnPropertyDescriptor(globalThis, name)
  t.after(() => own ? Object.defineProperty(globalThis, name, own) : delete globalThis[name])
  Object.defineProperty(globalThis, name, { configurable: true, value })
}

/** What the renderer asks the browser for at an address. There is no adapter, so it always ends with Canvas 2D. */
async function asksFor(t, search) {
  const asked = []
  set(t, 'navigator', { gpu: { requestAdapter: async () => void asked.push('adapter') } })
  set(t, 'location', { search })
  t.mock.method(console, 'warn', () => {})
  const canvas = { getContext: (kind) => asked.push(kind) }
  const [kind] = await renderer({ cloneNode: () => canvas, replaceWith() {} }, () => {})
  assert.equal(kind, 'Canvas 2D')
  return asked
}

test('the page is drawn with Canvas 2D where the browser has WebGPU too', async (t) => {
  assert.deepEqual(await asksFor(t, ''), ['2d'])
})

test('the address can ask for WebGPU', async (t) => {
  assert.deepEqual(await asksFor(t, '?gpu=1'), ['adapter', '2d'])
})
