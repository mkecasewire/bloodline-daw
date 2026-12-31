import assert from 'node:assert/strict'
import test from 'node:test'
import { repairGaps } from './gap-repair.js'
import { movedGaps } from './clip-job.js'

test('a held tone has no abrupt step across a 10 ms gap and a long loss only fades', () => {
  const rate = 48000
  const tone = Float32Array.from({ length: rate }, (_, i) => Math.cos(2 * Math.PI * 440 * i / rate))
  tone.fill(0, 4800, 5280)
  tone.fill(0, 9600, 14400)
  const { channels: [out] } = repairGaps({ channels: [tone], rate, offset: 0, dur: 1, settings: { gaps: [0.1, 0.01, 0.2, 0.1] } })
  assert.ok(out.slice(4800, 5280).some(v => Math.abs(v) > 0.5))
  assert.ok(out.every((v, i) => !i || Math.abs(v - out[i - 1]) < 0.07))
  assert.ok(out.slice(9599, 14401).every(v => !v))
  assert.equal(tone[4800], 0)
})

test('clip tools crop and reverse the marks with the sound', () => {
  const clip = { offset: 2, dur: 4, gaps: [1, 1.5, 4, 1, 7, 1], settings: { edit: 'Reverse' } }
  assert.deepEqual(movedGaps(clip, { offset: 0, dur: 4 }, 8), [8, 3.5, 0.5, 8, 1, 1])
})
