import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beatSeconds, isTempo, secondsBeat } from './tempo.js'

test('beats take the times of the table in session/tempo_tests.blood', () => {
  const bpm = [{ beat: 0, bpm: 120 }, { beat: 8, bpm: 60 }, { beat: 16, bpm: 120, ramp: true }, { beat: 24, bpm: 90 }]
  assert(isTempo(bpm))
  for (const [beat, seconds] of [[0, 0], [3, 1.5], [8, 4], [12, 7.243720864865315], [16, 9.545177444479562], [27, 15.545177444479562]]) {
    assert(Math.abs(beatSeconds(beat, bpm) - seconds) < 1e-9)
    assert(Math.abs(secondsBeat(seconds, bpm) - beat) < 1e-9)
  }
  assert.equal(beatSeconds(8, 120), 4)
  assert.equal(secondsBeat(4, 120), 8)
  for (const bad of [0, NaN, '120', null, undefined, [], [null], [{ bpm: -1 }]]) assert(!isTempo(bad))
})
