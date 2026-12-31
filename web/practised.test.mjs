import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPractised } from './practised.js'

test('a key has its place in the running song, just after it stops, and in a count-in', () => {
  const p = createPractised()
  assert.equal(p.place(1), null)
  p.song({ time: 10, position: 3.9, playing: true })
  assert.deepEqual(p.place(10.25), { at: 3.9, ahead: 0.25 })
  p.song({ time: 10.1, position: 3.99, playing: false })
  assert.deepEqual(p.place(10.25), { at: 3.9, ahead: 0.25 })
  // Two seconds are counted, up to second 2 of the song.
  p.song({ time: 10.2, position: 2, playing: true, wait: 2 })
  assert.deepEqual(p.place(10.25), { at: 3.9, ahead: 0.25 })
  const early = p.place(12)
  assert.ok(early.at === 2 && Math.abs(early.ahead + 0.2) < 1e-9)
  p.song({ time: 12.3, position: 2.1, playing: true })
  assert.equal(p.place(12.3).at, 2.1)
  p.song({ time: 13, position: 0, playing: false })
  assert.equal(p.place(14), null)
})
