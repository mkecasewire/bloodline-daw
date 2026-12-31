import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGuard } from './guard.js'

const RATE = 48000
const BLOCK = 128
const MS = RATE / 1000

/** Plays `seconds` of a sound, a function of the frame, and gives what comes out and in which block it was too loud. */
function play(guard, seconds, sound) {
  const out = []
  let tripped = -1
  for (let at = 0; at < seconds * RATE; at += BLOCK) {
    const left = Float32Array.from({ length: BLOCK }, (_, i) => sound(at + i))
    const right = left.slice()
    if (guard.apply(left, right)) tripped = at / BLOCK
    assert.deepEqual(right, left)
    out.push(...left)
  }
  return { out, tripped }
}
const tone = (hz, level) => (i) => level * Math.sin((2 * Math.PI * hz * i) / RATE + 1)

test('a sound of +40 dB is silent after 15 ms, wherever in a block it starts, and stays so until it may go on', () => {
  for (const start of [0, 1, 100, 127]) for (const hz of [50, 440, 8000]) {
    const guard = createGuard(RATE)
    const { out, tripped } = play(guard, 0.5, (i) => (i < start ? 0 : tone(hz, 100)(i - start)))
    assert.ok(tripped >= 0)
    assert.ok(out.slice(start + 15 * MS).every((x) => x === 0), `${hz} Hz from ${start}`)
    assert.ok(play(guard, 0.1, tone(440, 0.5)).out.every((x) => x === 0))
    guard.release()
    const back = play(guard, 0.1, tone(440, 0.5))
    assert.equal(back.tripped, -1)
    assert.ok(Math.abs(back.out[0]) < 0.01)
    assert.equal(back.out[1000], Math.fround(tone(440, 0.5)(1000)))
    // Still too loud: it goes again.
    guard.release()
    assert.ok(play(guard, 0.1, tone(440, 100)).tripped >= 0)
  }
})

test('a loud song at +6 dBFS and a hit of 5 ms at +20 dB pass bit by bit', () => {
  const hits = (i) => (i % 24000 < 5 * MS ? 10 : 2) * Math.sin(i / 20)
  for (const sound of [tone(60, 2), hits]) {
    const { out, tripped } = play(createGuard(RATE), 2, sound)
    assert.equal(tripped, -1)
    assert.ok(out.every((x, i) => x === Math.fround(sound(i))))
  }
})

test('values that are not finite never come out', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const { out, tripped } = play(createGuard(RATE), 0.05, (i) => (i === 700 ? bad : 0.5))
    assert.equal(tripped, 5)
    assert.ok(out.every(Number.isFinite))
    assert.ok(out[699] === 0.5 && out.slice(700 + 5 * MS).every((x) => x === 0))
  }
})

test('switched off, it lets everything through and brings back what it held', () => {
  const guard = createGuard(RATE)
  play(guard, 0.05, tone(440, 100))
  guard.set(false)
  const { out, tripped } = play(guard, 0.1, tone(440, 100))
  assert.equal(tripped, -1)
  assert.equal(out[1000], Math.fround(tone(440, 100)(1000)))
})

test('a second trip during release ramps the prefix before fading out again', () => {
  const guard = createGuard(RATE)
  play(guard, 0.03, () => 100)
  guard.release()
  const left = new Float32Array(BLOCK).fill(10)
  const right = left.slice()
  right[40] = NaN
  assert.ok(guard.apply(left, right))
  assert.equal(left[0], Math.fround(10 / (5 * MS)))
  assert.ok(left[39] > left[0] && left[40] < left[39])
  assert.equal(right[40], 0)
  assert.equal(left[100], 0)
})
