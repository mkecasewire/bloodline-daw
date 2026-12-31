// Recording notes with made-up events and a made-up start of the song.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLiveTake } from './live-take.js'

const RATE = 48000

function rig() {
  const sent = []
  const kept = []
  const take = createLiveTake({ rate: () => RATE, now: () => 12, keep: (events, seconds) => kept.push([events, seconds]), send: (at, ...rest) => sent.push([Math.round(at * 1000), ...rest].join(' ')),
    turn: (at, ...rest) => sent.push(['wheels', Math.round(at * 1000), ...rest].join(' ')),
    lift: (at, ...rest) => sent.push(['lift', Math.round(at * 1000), ...rest].join(' ')) })
  const note = (type, pitch, time) => take.note({ type, pitch, velocity: 0.5, time, track: 1, source: 'midi' })
  return { take, note, sent, kept }
}

test('notes are timed from when the first beat was heard, also those before the song answered', async () => {
  const { take, note, sent } = rig()
  note('on', 1, 1)
  let answer
  const begun = take.begin(new Promise((resolve) => (answer = resolve)))
  note('on', 60, 9.9)
  assert.deepEqual(sent, [])
  // The song starts at 10 s and is heard 0.1 s later.
  answer({ frame: 10 * RATE, latency: 0.1 * RATE })
  await begun
  note('off', 60, 10.6)
  take.end()
  note('on', 62, 11)
  assert.deepEqual(sent, ['-200 60 0.5 true', '500 60 0.5 false'])
})

test('a key that goes up under the pedal is timed like the notes, and a take that is over stores nothing more', async () => {
  const { take, note, sent, kept } = rig()
  take.lift({ pitch: 60, up: true, time: 9 })
  await take.begin(Promise.resolve({ frame: 10 * RATE, latency: 0 }))
  take.lift({ pitch: 60, up: true, time: 11 })
  take.end()
  assert.deepEqual(sent, ['lift 1000 60 true'])
  assert.deepEqual(kept, [])
})

test('a song that cannot start is reported, and an older take sends nothing into the next', async () => {
  const { take, note, sent } = rig()
  await assert.rejects(take.begin(Promise.resolve({ frame: -1, latency: 0 })), /could not start/)
  let late
  const old = take.begin(new Promise((resolve) => (late = resolve)))
  note('on', 60, 1)
  await take.begin(Promise.resolve({ frame: 2 * RATE, latency: 0 }))
  late({ frame: 0, latency: 0 })
  await old
  note('on', 64, 3)
  assert.deepEqual(sent, ['1000 64 0.5 true'])
})

test('a take knows where the wheels stood when it began, and hears their moves in order with the notes', async () => {
  const { take, note, sent } = rig()
  take.wheels({ bend: 1, modulation: 0, pressure: 0, time: 1 })
  take.wheels({ bend: 0.5, modulation: 0, pressure: 0, time: 2 })
  await take.begin(Promise.resolve({ frame: 10 * RATE, latency: 0 }))
  note('on', 60, 11)
  take.wheels({ bend: 0, modulation: 0.25, pressure: 0, time: 12 })
  take.wheels({ bend: 0, modulation: 0.25, pressure: 0.75, time: 13 })
  take.end()
  take.wheels({ bend: -1, modulation: 0, pressure: 0, time: 13 })
  assert.deepEqual(sent, ['wheels -8000 0.5 0 0', '1000 60 0.5 true', 'wheels 2000 0 0.25 0', 'wheels 3000 0 0.25 0.75'])
})

test('what was played is handed over to store within a third of a second, with how far the take was', async () => {
  const { take, note, kept } = rig()
  take.wheels({ bend: 0, modulation: 0.5, pressure: 0, time: 8 })
  await take.begin(Promise.resolve({ frame: 10 * RATE, latency: 0 }))
  note('on', 60, 11)
  note('off', 60, 11.5)
  assert.deepEqual(kept, [])
  await new Promise((resolve) => setTimeout(resolve, 330))
  assert.deepEqual(kept.splice(0), [[[[2, -2, 0, 0.5], [1, 1, 60, 0.5], [0, 1.5, 60, 0.5]], 2]])
  note('on', 62, 12.5)
  await new Promise((resolve) => setTimeout(resolve, 330))
  // The note came after the clock was read.
  assert.deepEqual(kept.splice(0), [[[[1, 2.5, 62, 0.5]], 2.5]])
  // Letting go of everything at once keeps both.
  take.wheels({ bend: 0, modulation: 0.5, pressure: 1, time: 13 })
  take.wheels({ bend: 0, modulation: 0, pressure: 0, time: 14 })
  await new Promise((resolve) => setTimeout(resolve, 330))
  assert.deepEqual(kept.splice(0), [[[[3, 3, 1, 0], [2, 4, 0, 0], [3, 4, 0, 0]], 4]])
  note('off', 62, 14)
  take.end()
  await new Promise((resolve) => setTimeout(resolve, 330))
  assert.deepEqual(kept, [])
})

test('hits of a held key that repeats are marked, also in what is stored', async () => {
  const { take, sent, kept } = rig()
  await take.begin(Promise.resolve({ frame: 0, latency: 0 }))
  for (const [type, time] of [['on', 1], ['off', 1.5]]) take.note({ type, pitch: 42, velocity: 0.5, time, track: 1, repeats: true })
  assert.deepEqual(sent, ['1000 42 0.5 true true', '1500 42 0.5 false true'])
  await new Promise((done) => setTimeout(done, 300))
  assert.deepEqual(kept[0][0], [[1, 1, 170, 0.5], [0, 1.5, 170, 0.5]])
  take.end()
})

test('what is erased, taken back or held by the pedal is stored with the notes', async () => {
  const { take, sent, kept } = rig()
  await take.begin(Promise.resolve({ frame: 10 * RATE, latency: 0 }))
  take.note({ type: 'on', pitch: 60, velocity: 0.5, time: 11, track: 1 })
  take.lift({ pitch: 60, up: true, time: 11.5 })
  // At once, with all before it.
  take.back(1)
  assert.deepEqual(kept.splice(0), [[[[1, 1, 60, 0.5], [7, 1.5, 60, 1], [8, 2, 1, 0]], 2]])
  take.back(0)
  take.back(-1)
  assert.deepEqual(kept.map(([events]) => events), [[[8, 2, 0, 0]], [[9, 2, 0, 0]]])
  assert.deepEqual(sent, ['1000 60 0.5 true', 'lift 1500 60 true'])
  take.end()
})
