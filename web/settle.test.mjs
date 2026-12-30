import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settling } from './blood-ui/settle.js'

const button = { id: 1n, flags: 0, name: 'Play', value: '', rect: [0, 0, 9, 9] }
const end = { ...button, id: 9n, name: 'Save' }
const clip = (id, x) => ({ id: BigInt(id), flags: 0, name: `Clip ${id}`, value: '\u0001clip', rect: [x, 0, 50, 20] })

test('clips that go on moving stay on the page, and follow when they stop', () => {
  let time = 0, asked = 0
  const settled = settling(() => asked++, () => time)
  const at = (x, focus = 0n, more = []) => settled([button, clip(2, x), clip(3, x + 60), ...more, end], focus)
  const places = (controls) => controls.map((c) => c.rect[0])
  const first = at(0)
  assert.deepEqual(places(first), [0, 0, 60, 0])
  time = 1000
  assert.deepEqual(places(at(5)), [0, 5, 65, 0], 'one change is shown at once')
  time += 16
  const held = at(10, 0n, [clip(4, 200)])
  assert.deepEqual(places(held), [0, 5, 65, 0])
  assert.equal(asked, 1)
  time += 16
  assert.equal(at(15)[1], held[1], 'the same object, so the page has nothing to do')
  time += 200
  const last = at(15)
  assert.deepEqual(places(last), [0, 15, 75, 0])
  assert.equal(asked, 2)
  assert.equal(at(15)[1], last[1])
})

test('moving clips follow at once when the focus moves, and go when none is in view', () => {
  let time = 1000
  const settled = settling(() => {}, () => time)
  settled([clip(2, 0)], 0n)
  settled([clip(2, 5)], 0n)
  time += 16
  assert.equal(settled([clip(2, 10)], 2n)[0].rect[0], 10)
  time += 16
  assert.deepEqual(settled([button], 2n), [button])
})
