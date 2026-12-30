import assert from 'node:assert/strict'
import test from 'node:test'
import { renderer } from './blood-ui/render.js'

test('the page is drawn with Canvas 2D where the browser has WebGPU too', async (t) => {
  const asked = []
  // Node 20 has no `navigator`.
  const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => own ? Object.defineProperty(globalThis, 'navigator', own) : delete globalThis.navigator)
  const gpu = { requestAdapter: () => void asked.push('adapter') }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { gpu } })
  const canvas = { getContext: (kind) => asked.push(kind) }
  const [kind] = await renderer({ cloneNode: () => canvas, replaceWith() {} }, () => {})
  assert.equal(kind, 'Canvas 2D')
  assert.deepEqual(asked, ['2d'])
})
