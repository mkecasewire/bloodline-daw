// Recording notes with made-up events and a made-up start of the song.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLiveTake } from './live-take.js'

const RATE = 48000

function rig() {
  const sent = []
  const take = createLiveTake({ rate: () => RATE, send: (at, ...rest) => sent.push([Math.round(at * 1000), ...rest].join(' ')),
    turn: (at, ...rest) => sent.push(['wheels', Math.round(at * 1000), ...rest].join(' ')) })
  const note = (type, pitch, time) => take.note({ type, pitch, velocity: 0.5, time, track: 1, source: 'midi' })
  return { take, note, sent }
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
  take.wheels({ bend: 1, modulation: 0, time: 1 })
  take.wheels({ bend: 0.5, modulation: 0, time: 2 })
  await take.begin(Promise.resolve({ frame: 10 * RATE, latency: 0 }))
  note('on', 60, 11)
  take.wheels({ bend: 0, modulation: 0.25, time: 12 })
  take.end()
  take.wheels({ bend: -1, modulation: 0, time: 13 })
  assert.deepEqual(sent, ['wheels -8000 0.5 0', '1000 60 0.5 true', 'wheels 2000 0 0.25'])
})
