import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawSteps } from './pencil-worker.js'

test('steps change only their samples, also where they cross from one piece to the next', () => {
  const steps = [{ side: 0, first: 6, samples: [1, 2, 3, 4] }, { side: 1, first: 0, samples: [5] }, { side: 0, first: 7, samples: [9] }]
  const pieces = [0, 8].map((at) => {
    const parts = [new Float32Array(8), new Float32Array(8)]
    drawSteps(parts, at, 8, steps)
    return parts
  })
  assert.deepEqual([...pieces[0][0], ...pieces[1][0]], [0, 0, 0, 0, 0, 0, 1, 9, 3, 4, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...pieces[0][1], ...pieces[1][1]], [5, ...Array(15).fill(0)])
  // A second side that a mono recording does not have is left out.
  const mono = [new Float32Array(8)]
  drawSteps(mono, 0, 8, steps)
  assert.deepEqual([...mono[0]], [0, 0, 0, 0, 0, 0, 1, 9])
})
