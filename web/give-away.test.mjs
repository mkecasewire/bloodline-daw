import assert from 'node:assert/strict'
import test from 'node:test'
import { copySize, onlyParts, whatGoes } from './give-away.js'

test('a recording keeps the parts that are heard where they were, and nothing else', () => {
  const left = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8]), right = left.map((x) => -x)
  const { rate, channels } = onlyParts({ rate: 8000, channels: [left, right] }, [1, 3, 5, 6])
  assert.equal(rate, 8000)
  assert.deepEqual(channels.map((x) => [...x]), [[0, 2, 3, 0, 0, 6], [0, -2, -3, 0, 0, -6]])
  assert.equal(left[7], 8)
})

test('the list names only what there is, and the size counts the audio', () => {
  assert.deepEqual(whatGoes([0, 0, 0, 0, 0, 0]).length, 1)
  const lines = whatGoes([1, 3, 130, 1, 2, 0])
  assert.equal(lines.length, 6)
  assert.match(lines[0], /^1 original recording of/)
  assert.match(lines[2], /^2 min of sound/)
  const json = new TextEncoder().encode(JSON.stringify({ samples: [{ channels: 2, frames: 1000 }] }))
  assert.equal(copySize(json), json.length + 8000)
})
