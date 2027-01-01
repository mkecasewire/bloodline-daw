import assert from 'node:assert/strict'
import test from 'node:test'
import { CLOCK, clockIn, clockOf, hasShortBars, signatureOf, toldBeats } from './plugin-clock.js'

const RATE = 48000

/** The end of a plan: 120 in 4, 90 from beat 2, up to 180 between beats 4 and 8, and in 3 from beat 4 on. */
const plan = () => {
  const changes = [3, 1, 2, 90, 0, 4, 90, 0, 8, 180, 1, 4, 3]
  const head = Object.assign(Array(20).fill(0), { 1: 120, 2: 4, 14: 1 + changes.length })
  return Float64Array.from([...head, ...changes])
}

/** Tempo, beat and beat of the bar on every frame, as a companion works them out. */
function follow(rows, frames) {
  const [tempo, beat, bar, beats] = [0, 1, 2, 3].map((i) => rows.filter((row) => row.setting === CLOCK + i))
  assert.equal(tempo[0].at, 0)
  let k = 0
  return Array.from({ length: frames }, (_, i) => {
    while (tempo[k + 1]?.at <= i) k++
    const now = beat[k].value + ((i - tempo[k].at) * tempo[k].value) / 60 / RATE
    return [tempo[k].value, now, (now - bar[k].value) % beats[k].value]
  })
}

test('a plugin knows the tempo, the beat and the bar at every change and within a glide', () => {
  const clock = clockOf(plan())
  const glide = 1 + (2 * 60) / 90
  const top = glide + (60 / 22.5) * Math.log(2)
  // One piece for all, and pieces that begin anywhere.
  for (const size of [5 * RATE, 7001]) {
    for (let at = 0; at < 5 * RATE; at += size) {
      for (const [i, [tempo, beat, inBar]] of follow(clockIn(clock, at, size, RATE), size).entries()) {
        const now = (at + i) / RATE
        const rise = Math.exp((22.5 * (now - glide)) / 60)
        const [right, place] = now < 1 ? [120, now * 2] : now < glide ? [90, 2 + (now - 1) * 1.5] : now < top ? [90 * rise, 4 * rise] : [180, 8 + (now - top) * 3]
        assert.ok(Math.abs(beat - place) < 1e-4, `beat ${beat}, not ${place}, at ${now} s`)
        assert.ok(Math.abs(tempo - right) < 0.8, `tempo ${tempo}, not ${right}, at ${now} s`)
        const want = place < 4 ? place : (place - 4) % 3
        assert.ok(Math.min(Math.abs(inBar - want), 3 - Math.abs(inBar - want)) < 1e-4, `${inBar}, not ${want}, at ${now} s`)
      }
    }
  }
})

test('a song in one tempo needs no clock, and a tuning behind it is no change of tempo', () => {
  const tuned = Float64Array.from([...Object.assign(Array(20).fill(0), { 0: 3, 1: 120, 2: 4, 14: 1 }), ...Array(128).fill(60)])
  assert.equal(clockOf(tuned), undefined)
  assert.equal(clockOf(Float64Array.from(Object.assign(Array(20).fill(0), { 1: 120, 2: 4, 14: 1 }))), undefined)
  assert.deepEqual(clockIn(undefined, 0, 100, RATE), [])
})

test('a plugin hears bars of 7/8 as three beats and a half', () => {
  const eighths = (count, accents = 0) => count + 256 * 8 + 8192 * accents
  assert.deepEqual(signatureOf(5), { count: 5, value: 4, beats: 5 })
  assert.deepEqual(signatureOf(eighths(7, 0b0010101)), { count: 7, value: 8, beats: 3.5 })
  // 7/8 from the start, and 6/8 from the third bar on.
  const changes = [0, 1, 7, eighths(6)]
  const head = Object.assign(Array(20).fill(0), { 1: 120, 2: eighths(7, 0b0010101), 14: 1 + changes.length })
  const rows = follow(clockIn(clockOf(Float64Array.from([...head, ...changes])), 0, 6 * RATE, RATE), 6 * RATE)
  for (const [second, place] of [[1, 2], [1.7, 3.4], [2, 0.5], [3.4, 3.3], [3.75, 0.5], [5.25, 0.5]]) {
    assert.ok(Math.abs(rows[Math.round(second * RATE)][2] - place) < 1e-3, `${rows[Math.round(second * RATE)][2]}, not ${place}, at ${second} s`)
  }
})

test('a bar shorter than a beat reaches the companion as several, because it takes none below one beat', () => {
  assert.deepEqual([3, 1].map((count) => toldBeats(count + 256 * 16)), [1.5, 1])
  assert.equal(toldBeats(7 + 256 * 8), 3.5)
  const short = 3 + 256 * 16
  const words = Object.assign(Array(20).fill(0), { 1: 120, 2: 4, 14: 5 })
  const rows = clockIn(clockOf(Float64Array.from([...words, 0, 1, 4, short])), 0, 3 * RATE, RATE)
  assert.deepEqual(rows.filter((row) => row.setting === CLOCK + 3).map((row) => row.value), [4, 1.5])
})

test('a companion that takes short bars hears 3/16 and 1/16 as they are', () => {
  const [three, one] = [3, 1].map((count) => count + 256 * 16)
  assert.deepEqual([three, one].map((word) => toldBeats(word, true)), [0.75, 0.25])
  const words = (first, ...changes) => Float64Array.from([...Object.assign(Array(20).fill(0), { 1: 120, 2: first, 14: changes.length ? 1 + changes.length : 1 }), ...changes])
  const rows = clockIn(clockOf(words(4, 0, 1, 4, three), true), 2.5 * RATE, 512, RATE)
  assert.deepEqual(rows.map((row) => row.value), [120, 5, 4.75, 0.75])
  assert.deepEqual([words(three), words(4, 0, 1, 4, one), words(4), words(4, 0, 1, 4, 3)].map(hasShortBars), [true, true, false, false])
})
