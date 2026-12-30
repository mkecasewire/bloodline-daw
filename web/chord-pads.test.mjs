// The chord pads with made-up keys and MIDI, through `createLivePlay` as the page uses them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TAP_MS } from './chord-pads.js'
import { createLivePlay } from './live-play.js'

const pack = (way, keys) => keys.reduceRight((sum, key) => sum * 128 + key, 0) * 128 + way

function rig(t, { way = 1 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const names = ['window', 'document', 'navigator']
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { hidden: false, activeElement: null })
  const port = { id: 'p', name: 'Keys', type: 'input', state: 'connected' }
  const access = { inputs: new Map([['p', port]]) }
  const globals = [window, document, { requestMIDIAccess: async () => access }]
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { configurable: true, value: globals[i] }))
  const sounding = new Set()
  const played = []
  const notes = []
  const app = { way, keys: [60, 64, 67], held: new Set(), song: { playing: false, beat: 0, bpm: 120 } }
  const live = createLivePlay({
    context: { state: 'suspended', get currentTime() { return Date.now() / 1000 } },
    play(track, pitch, velocity, on) {
      played.push(`${on ? '+' : '-'}${pitch}`)
      if (on) sounding.add(pitch)
      else sounding.delete(pitch)
    },
    wheels() {},
    onNote: (note) => notes.push(note),
    onWheels() {},
    onKeys() {},
    onDevices() {},
    report: assert.fail,
    chord(pad, on) {
      if (on) app.held.add(pad)
      else app.held.delete(pad)
      return on ? pack(app.way, app.keys) : 0
    },
    song: () => app.song,
  })
  t.after(() => {
    live.close()
    names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name]))
  })
  function key(type, code, more = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, ...more })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  live.setTrack(3)
  live.usePads(true)
  return { live, app, window, document, port, access, key, sounding, notes, take: () => played.splice(0), wait: (ms) => { while (ms-- > 0) t.mock.timers.tick(1) } }
}

test('the number keys play the pads only while the panel is open', (t) => {
  const { live, app, key, take, sounding, document } = rig(t)
  assert.equal(key('keydown', 'Digit1'), true)
  assert.equal(key('keydown', 'Digit1', { repeat: true }), true)
  assert.deepEqual(take(), ['+60', '+64', '+67'])
  assert.deepEqual([...app.held], [0])
  key('keyup', 'Digit1')
  assert.deepEqual(take(), ['-60', '-64', '-67'])
  assert.equal(app.held.size, 0)
  for (const [i, code] of ['Digit9', 'Digit0', 'Minus', 'Equal'].entries()) {
    key('keydown', code)
    assert.deepEqual([...app.held], [8 + i])
    key('keyup', code)
  }
  // Shortcuts and typed text are left alone.
  assert.equal(key('keydown', 'Digit2', { ctrlKey: true }), false)
  document.activeElement = { tagName: 'TEXTAREA' }
  assert.equal(key('keydown', 'Digit2'), false)
  document.activeElement = null
  key('keydown', 'Digit2')
  assert.equal(sounding.size, 3)
  live.usePads(false)
  assert.equal(sounding.size + app.held.size, 0)
  assert.equal(key('keydown', 'Digit2'), false)
})

test('a chord ends with the notes it began with, whatever changes meanwhile', (t) => {
  const { live, app, window, document, key, sounding, notes } = rig(t)
  key('keydown', 'Digit1')
  // Another key of the song, then another chord that shares a note.
  app.keys = [62, 64, 69]
  key('keydown', 'Digit2')
  key('keyup', 'Digit1')
  assert.deepEqual([...sounding].sort(), [62, 64, 69])
  key('keyup', 'Digit2')
  assert.equal(sounding.size, 0)
  for (const stop of [
    () => window.dispatchEvent(new Event('blur')),
    () => { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); document.hidden = false },
    () => live.setTrack(4),
    () => live.releaseAll(),
  ]) {
    key('keydown', 'Digit1')
    live.playPad(3)
    assert.equal(sounding.size, 3)
    stop()
    assert.equal(sounding.size, 0)
    assert.equal(app.held.size, 0)
  }
  // The recorder and "Keep what I just played" hear every start and end.
  const open = new Map()
  for (const { type, pitch } of notes) open.set(pitch, type === 'on')
  assert.ok(notes.length && [...open.values()].every((on) => !on))
})

test('MIDI keys play the pads while the panel is open, and go back to notes', async (t) => {
  const { live, app, port, access, take, sounding, notes } = rig(t)
  await live.useMidi()
  const midi = (...data) => port.onmidimessage({ data, receivedTime: 0 })
  for (const [pitch, pad] of [[48, 0], [62, 1], [83, 6], [49, 7], [70, 11]]) {
    midi(0x90, pitch, 127)
    assert.deepEqual([...app.held], [pad])
    midi(0x80, pitch, 0)
  }
  assert.equal(notes[0].velocity, 1)
  take()
  // The pedal holds the chord.
  midi(0xb0, 64, 127)
  midi(0x90, 48, 127)
  midi(0x80, 48, 0)
  assert.equal(sounding.size, 3)
  midi(0xb0, 64, 0)
  assert.equal(sounding.size, 0)
  // A key that is down as the panel closes, and one that is down as it opens.
  midi(0x90, 48, 127)
  live.usePads(false)
  assert.equal(sounding.size, 0)
  midi(0x80, 48, 0)
  midi(0x90, 50, 127)
  live.usePads(true)
  assert.deepEqual([...sounding], [50])
  midi(0x80, 50, 0)
  assert.equal(sounding.size, 0)
  midi(0x90, 48, 127)
  port.state = 'disconnected'
  access.onstatechange({ timeStamp: 1 })
  assert.equal(sounding.size + app.held.size, 0)
})

test('the pointer holds a pad, and a screen reader plays it for a moment', (t) => {
  const { live, sounding, wait } = rig(t)
  live.playPad(2)
  wait(5000)
  assert.equal(sounding.size, 3)
  live.playPad(0)
  assert.equal(sounding.size, 0)
  live.playPad(102)
  wait(TAP_MS - 1)
  assert.equal(sounding.size, 3)
  wait(1)
  assert.equal(sounding.size, 0)
})

test('a strummed chord starts note by note and ends whole', (t) => {
  const { key, sounding, take, wait } = rig(t, { way: 2 })
  key('keydown', 'Digit1')
  assert.deepEqual(take(), ['+60'])
  wait(30)
  assert.deepEqual(take(), ['+64'])
  key('keyup', 'Digit1')
  wait(1000)
  assert.deepEqual(take(), ['-60', '-64'])
  assert.equal(sounding.size, 0)
})

test('a rhythm follows the song, also after a jump, and leaves nothing behind', (t) => {
  const { app, key, sounding, notes, wait } = rig(t, { way: 3 })
  const from = { ms: Date.now(), beat: 2.5 }
  Object.defineProperty(app, 'song', { get: () => ({ playing: true, bpm: 120, beat: from.beat + (Date.now() - from.ms) / 500 }) })
  const strikes = () => notes.splice(0).filter(({ type, pitch }) => type === 'on' && pitch === 60).map(({ time }) => Math.round((from.beat + (time * 1000 - from.ms) / 500) * 20) / 20)
  key('keydown', 'Digit1')
  wait(1600)
  assert.deepEqual(strikes(), [3, 4, 5])
  Object.assign(from, { ms: Date.now(), beat: 0.5 })
  wait(1000)
  assert.deepEqual(strikes(), [1, 2])
  key('keyup', 'Digit1')
  assert.equal(sounding.size, 0)
  wait(2000)
  assert.deepEqual(strikes(), [])
})

test('with the song stopped, a rhythm begins with the pad', (t) => {
  const { app, key, notes, wait } = rig(t, { way: 4 })
  app.song = { playing: false, beat: 7.3, bpm: 60 }
  key('keydown', 'Digit1')
  wait(1700)
  const times = notes.filter(({ type, pitch }) => type === 'on' && pitch === 60).map(({ time }) => Math.round(time * 10) / 10)
  assert.deepEqual(times, [0, 0.5, 1, 1.5])
})
