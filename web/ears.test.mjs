import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEars } from './ears.js'

const block = () => [Float32Array.of(0.5, 0.5, 0.5, 0.5), Float32Array.of(-0.25, -0.25, -0.25, -0.25)]
const heard = (way) => {
  const ears = createEars(48000)
  ears.set(way)
  const first = block()
  ears.apply(...first)
  const next = block()
  ears.apply(...next)
  return { first, next: next.map((side) => side[3]) }
}

test('each way gives both ears what it says', () => {
  assert.deepEqual(heard(0).next, [0.5, -0.25])
  assert.deepEqual(heard(1).next, [0.125, 0.125])
  assert.deepEqual(heard(2).next, [0.5, 0.5])
  assert.deepEqual(heard(3).next, [-0.25, -0.25])
  assert.deepEqual(heard(4).next, [0.375, 0.375])
  assert.deepEqual(heard(99).next, [0.5, -0.25])
})

test('a new way fades in, and stereo is the mix bit for bit', () => {
  const { first } = heard(1)
  assert.ok(first[0][0] < 0.5 && first[0][0] > first[0][1] && first[0][3] === 0.125)
  assert.deepEqual(heard(0).first, block())
})
