import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutTakes } from './takes-worker.js'

test('the takes that stay follow each other, and a short last one ends in silence', () => {
  const left = Float32Array.from({ length: 11 }, (_, i) => i + 1)
  const right = left.map((x) => -x)
  // Takes of 4 frames at a rate of 8: the second and the third, which has only 3.
  const { channels, offset, dur } = cutTakes({ settings: { starts: [0.5, 1], long: 0.5 }, rate: 8, channels: [left, right] })
  assert.deepEqual([...channels[0]], [5, 6, 7, 8, 9, 10, 11, 0])
  assert.deepEqual([...channels[1]], [-5, -6, -7, -8, -9, -10, -11, 0])
  assert.deepEqual([offset, dur], [0, 0.5])
  assert.equal(left.length, 11)
})
