import assert from 'node:assert/strict'
import test from 'node:test'
import { createAtRest } from './at-rest.js'

const report = (peak, more) => ({ position: 4, playing: false, peaks: Float32Array.of(peak, 0), ...more })

test('a tail that rings out is drawn when it gets low and once more when it is silent', () => {
  const news = createAtRest()
  const drawn = [0.1, 0.01, 9e-4, 5e-4, 1e-5, 0, 0, 0].map((peak) => news(report(peak)))
  assert.deepEqual(drawn, [true, true, true, false, false, true, false, false])
})

test('at rest only a report with something new is drawn', () => {
  const news = createAtRest()
  const drawn = (more) => news(report(0, more))
  drawn()
  assert.equal(drawn({ cuts: Float64Array.of(7, 0, 8, 0) }), false)
  assert.equal(drawn({ cuts: Float64Array.of(7, 0, 8, -2) }), true)
  assert.equal(drawn(), true)
  assert.equal(drawn(), false)
  assert.equal(drawn({ position: 5 }), true)
  assert.equal(drawn({ position: 5, playing: true }), true)
  assert.equal(drawn({ position: 5, views: [Float32Array.of(1)] }), true)
})
