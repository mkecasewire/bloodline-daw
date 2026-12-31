import assert from 'node:assert/strict'
import test from 'node:test'
import { createLastPlayed, createPlayedTrack } from './last-played.js'

// A song at 120 beats a minute; `loop` in seconds.
function memory(loop = null) {
  const x = { time: 0, heard: [], loop }
  x.last = createLastPlayed({
    now: () => x.time,
    place: (second) => ({ beat: second * 2, bpm: 120, loop: x.loop && { from: x.loop[0] * 2, to: x.loop[1] * 2, start: x.loop[0], end: x.loop[1] } }),
    changed: (some) => x.heard.push(some),
  })
  x.on = (time, pitch = 60, track = 1, recorded) => x.last.note({ type: 'on', pitch, velocity: 0.8, time, track }, recorded)
  x.off = (time, pitch = 60, track = 1) => x.last.note({ type: 'off', pitch, velocity: 0, time, track })
  x.key = (time, ...rest) => (x.on(time, ...rest), x.off(time + 0.1, ...rest))
  x.song = (time, position, playing = true) => x.last.song({ time, position, playing })
  x.keys = () => x.last.offer()?.events.filter(([what]) => what === 1).map(([, at]) => +at.toFixed(3))
  return x
}

test('with the song stopped, notes count from the first key, and a long pause starts afresh', () => {
  const x = memory()
  assert.equal(x.last.offer(), null)
  x.key(100)
  x.key(109)
  assert.deepEqual(x.heard, [true])
  const { track, run, events } = x.last.offer()
  assert.deepEqual([track, run, events.map(([what]) => what)], [1, null, [1, 0, 1, 0]])
  assert.deepEqual(x.keys(), [0, 9])
  x.key(120)
  x.key(121)
  assert.deepEqual(x.keys(), [0, 1])
  // Kept once, the part before it is next, and then there is nothing.
  x.last.forget()
  assert.deepEqual(x.keys(), [0, 9])
  x.last.forget()
  assert.equal(x.last.offer(), null)
  assert.deepEqual(x.heard, [true, false])
})

test('while the song runs, notes count from where it was, until it jumps', () => {
  const x = memory()
  x.song(10, 3)
  x.key(10.5)
  x.song(12, 5.01)
  x.key(12.5)
  assert.deepEqual(x.last.offer().run, { beat: 6, bpm: 120, end: 0 })
  assert.deepEqual(x.keys(), [0.5, 2.5])
  x.last.forget()
  x.key(13)
  x.song(14, 40)
  x.key(14.25)
  assert.deepEqual([x.last.offer().run.beat, x.keys()], [80, [0.25]])
  x.last.forget()
  assert.deepEqual(x.keys(), [3])
})

test('rounds of a loop stay together, and what comes before the loop is a part of its own', () => {
  const x = memory([2, 4])
  x.song(10, 1)
  x.key(10.5)
  // Early for the loop, which begins at 11.
  x.key(10.97)
  for (const [time, position] of [[12, 3], [13.5, 2.5], [15.02, 4], [17, 2]]) {
    x.song(time, position)
    x.key(time + 0.1)
  }
  assert.deepEqual(x.last.offer().run, { beat: 4, bpm: 120, end: 8 })
  assert.deepEqual(x.keys(), [-0.03, 1.1, 2.6, 4.12, 6.1])
  x.last.forget()
  assert.deepEqual([x.last.offer().run, x.keys()], [{ beat: 2, bpm: 120, end: 0 }, [0.5]])
  // Another loop is another part.
  x.loop = [2, 6]
  x.song(17.5, 2.5)
  x.key(17.6)
  assert.deepEqual([x.last.offer().run.end, x.keys()], [12, [0.6]])
})

test('each track has its own notes, and only of the last five minutes', () => {
  const x = memory()
  x.song(0, 0)
  x.key(1, 60, 1)
  x.key(2, 62, 2)
  x.last.wheels({ bend: 0.5, modulation: 0, time: 3 })
  x.key(4, 62, 2)
  x.key(303, 62, 2)
  const { track, events } = x.last.offer()
  assert.equal(track, 2)
  // Where the wheel was still counts.
  assert.deepEqual(events.map(([what, time]) => [what, +time.toFixed(1)]), [[2, 3], [1, 4], [0, 4.1], [1, 303], [0, 303.1]])
  x.last.forget()
  assert.equal(x.last.offer().track, 1)
})

test('a player can rejoin after five minutes on a shared track without stopping the song', () => {
  const x = memory()
  x.song(0, 0)
  x.key(0)
  x.song(301, 301)
  x.last.note({ type: 'on', pitch: 65, velocity: 0.8, time: 301, track: 1, by: 1 })
  x.off(301.5, 65)
  x.key(302)
  assert.deepEqual(x.keys(), [301, 302])
  x.last.forget()
  assert.equal(x.last.offer(), null)
})

test('how hard the keys were pressed is kept, also from before the first note', () => {
  const x = memory()
  x.last.wheels({ bend: 0, modulation: 0, pressure: 0.4, time: 1 })
  x.on(2)
  x.last.wheels({ bend: 0, modulation: 0, pressure: 0, time: 3 })
  x.time = 4
  assert.deepEqual(x.last.offer().events, [[3, -1, 0.4, 0], [1, 0, 60, 0.8], [3, 1, 0, 0], [0, 2, 60, 0]])
})

test('keys that are down end when the notes are kept, and are not kept twice', () => {
  const x = memory()
  x.on(5)
  x.time = 7
  assert.deepEqual(x.last.offer().events, [[1, 0, 60, 0.8], [0, 2, 60, 0]])
  // Not wanted now, so it stays as it was.
  x.off(8)
  x.key(9)
  assert.deepEqual(x.keys(), [0])
  x.last.forget()
  assert.equal(x.last.offer().events.length, 2)
  x.last.forget()
  assert.equal(x.last.offer(), null)
})

test('recorded notes are not remembered, nor those of another song', () => {
  const x = memory()
  x.on(1)
  x.on(2, 64, 1, true)
  x.off(3, 64)
  x.off(4)
  assert.deepEqual(x.last.offer().events.map(([, , pitch]) => pitch), [60, 60])
  x.last.clear()
  assert.equal(x.last.offer(), null)
  x.key(5, 65, 1, true)
  assert.deepEqual(x.heard, [true, false])
})

test('hits of a held key that repeats are marked and end as they began', () => {
  const x = memory()
  for (const [type, time] of [['on', 1], ['off', 2]]) x.last.note({ type, pitch: 42, velocity: 0.5, time, track: 1, repeats: true })
  assert.deepEqual(x.last.offer().events, [[1, 0, 170, 0.5], [0, 1, 170, 0]])
})

test('the track that was played last is found again for its own song', () => {
  const kept = new Map()
  const settings = { get: (key) => kept.get(key), set: (key, value) => kept.set(key, value) }
  const played = createPlayedTrack(settings)
  played.note(7, { type: 'on', track: 3 })
  played.note(7, { type: 'on', track: 5 })
  played.note(7, { type: 'off', track: 3 })
  played.note(undefined, { type: 'on', track: 9 })
  const reloaded = createPlayedTrack(settings)
  assert.deepEqual([reloaded.of(7), reloaded.of(8), reloaded.of(undefined)], [5, 0, 0])
})
