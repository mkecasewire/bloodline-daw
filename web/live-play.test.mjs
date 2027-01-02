// Playing by hand with made-up MIDI and key events.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLivePlay } from './live-play.js'

function rig(t) {
  const names = ['window', 'document', 'navigator']
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  const window = new EventTarget()
  const port = { id: 'p', name: 'Keys', type: 'input', state: 'connected' }
  const access = { inputs: new Map([['p', port]]) }
  const globals = [window, Object.assign(new EventTarget(), { hidden: false }), { requestMIDIAccess: async () => access }]
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { configurable: true, value: globals[i] }))
  const played = []
  const notes = []
  const seen = { pedals: [], keys: [], devices: [], problems: [], wheels: [], pedal: [], moves: [], gone: [], heard: [], lifts: [] }
  // The context's clock is a second behind that of the page.
  const context = { state: 'running', currentTime: 0, getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 2000 }) }
  const live = createLivePlay({
    context,
    play: (...note) => played.push(note.join(' ')),
    repeat: {
      step: (beats) => played.push(`step ${beats}`),
      key: (...note) => played.push(`repeat ${note.join(' ')}`),
      press: (...press) => played.push(`press ${press.join(' ')}`),
    },
    onHeard: ({ type, pitch, velocity }) => seen.heard.push(`${type} ${pitch} ${velocity}`),
    pedal: (...values) => seen.pedal.push(values),
    wheels: (...values) => seen.wheels.push(values),
    hardwarePedal: (...values) => seen.pedals.push(values),
    onNote: (note) => notes.push(note),
    onWheels: (move) => seen.moves.push(move),
    onLift: ({ pitch, up }) => seen.lifts.push(`${pitch} ${up ? 'up' : 'down'}`),
    onKeys: (keys) => seen.keys.push(keys),
    onDevices: (devices) => seen.devices.push(devices),
    onGone: (names) => seen.gone.push(names),
    report: (text) => seen.problems.push(text),
  })
  t.after(() => {
    live.close()
    names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name]))
  })
  function key(type, code) {
    const event = Object.assign(new Event(type, { cancelable: true }), { code })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  const midi = (data, receivedTime = 2500) => port.onmidimessage({ data, receivedTime })
  const take = () => played.splice(0)
  return { live, window, port, access, key, midi, take, notes, seen }
}

test('computer keys play the chosen track only while they are switched on', (t) => {
  const { live, window, key, take, seen } = rig(t)
  live.setTrack(3)
  assert.equal(key('keydown', 'KeyA'), false)
  live.useKeys(true)
  assert.equal(key('keydown', 'KeyA'), true)
  key('keydown', 'KeyD')
  assert.deepEqual(take(), ['3 60 0.8 true', '3 64 0.8 true'])
  // The window loses the focus with keys held.
  window.dispatchEvent(new Event('blur'))
  assert.deepEqual(take(), ['3 60 0 false', '3 64 0 false'])
  key('keyup', 'KeyA')
  key('keydown', 'KeyX')
  key('keydown', 'KeyA')
  assert.equal(seen.keys.at(-1).octave, 5)
  // Another track, and then none.
  live.setTrack(4)
  key('keydown', 'KeyS')
  live.setTrack(0)
  key('keydown', 'KeyF')
  assert.deepEqual(take(), ['3 72 0.8 true', '3 72 0 false', '4 74 0.8 true', '4 74 0 false'])
  live.setTrack(4)
  key('keydown', 'KeyG')
  live.useKeys(false)
  assert.deepEqual(take(), ['4 79 0.8 true', '4 79 0 false'])
})

test('a MIDI keyboard plays without the switch, with its pedal, and ends when it is unplugged', async (t) => {
  const { live, port, access, midi, key, take, notes, seen } = rig(t)
  live.setTrack(3)
  assert.equal(await live.useMidi(), true)
  assert.deepEqual(seen.devices, [['Keys']])
  midi([0x90, 60, 127])
  midi([0xb0, 64, 127])
  midi([0x80, 60, 0])
  assert.deepEqual(take(), ['3 60 1 true'])
  assert.deepEqual(notes[0], { type: 'on', pitch: 60, velocity: 1, time: 1.5, track: 3, source: 'midi' })
  midi([0xb0, 64, 0])
  assert.deepEqual(take(), ['3 60 0 false'])
  // The instrument hears of the pedal itself, for sounds that it plays with it.
  assert.deepEqual(seen.pedal, [[3, 1], [3, 0]])
  // Two keyboards on one pitch: the last to let go ends the note.
  live.useKeys(true)
  midi([0x90, 60, 127])
  key('keydown', 'KeyA')
  midi([0x80, 60, 0])
  assert.deepEqual(take(), ['3 60 1 true', '3 60 0.8 true'])
  key('keyup', 'KeyA')
  assert.deepEqual(take(), ['3 60 0 false'])
  midi([0x90, 62, 127])
  port.state = 'disconnected'
  access.onstatechange({ timeStamp: 3000 })
  assert.deepEqual(take(), ['3 62 1 true', '3 62 0 false'])
  assert.deepEqual(seen.devices.at(-1), [])
})

test('a key that goes up under the pedal is told at once, when no other keyboard holds it', async (t) => {
  const { live, midi, key, seen } = rig(t)
  live.setTrack(3)
  await live.useMidi()
  live.useKeys(true)
  midi([0xb0, 64, 127])
  midi([0x90, 60, 127])
  key('keydown', 'KeyA')
  midi([0x80, 60, 0])
  assert.deepEqual(seen.lifts, [])
  key('keyup', 'KeyA')
  assert.deepEqual(seen.lifts, ['60 up'])
  midi([0x90, 60, 127])
  midi([0xb0, 123, 0])
  assert.deepEqual(seen.lifts, ['60 up', '60 down', '60 up'])
  midi([0xb0, 64, 0])
  // Without the pedal the end of the note says it.
  midi([0x90, 62, 127])
  midi([0x80, 62, 0])
  assert.equal(seen.lifts.length, 3)
})

test('the plugin gets pedal depth before the first key, and a release on blur or a change of track', async (t) => {
  const { live, midi, seen, window } = rig(t)
  live.setTrack(3)
  await live.useMidi()
  midi([0xb0, 64, 99])
  midi([0xb1, 64, 127])
  midi([0xb1, 64, 0])
  window.dispatchEvent(new Event('blur'))
  midi([0xb0, 64, 32])
  live.setTrack(4)
  assert.deepEqual(seen.pedal, [[3, 99 / 127], [3, 1], [3, 99 / 127], [3, 0], [3, 32 / 127], [3, 0]])
  assert.deepEqual(seen.moves, [])
})

test('the wheels work before the first note, stay independent and reset on blur or a new track', async (t) => {
  const { live, window, midi, seen, notes } = rig(t)
  await live.useMidi()
  midi([0xe0, 127, 127]) // No track yet.
  live.setTrack(3)
  midi([0xe9, 0, 0])
  midi([0xb9, 1, 64])
  midi([0xe9, 0, 64])
  midi([0xe9, 127, 127])
  midi([0xe9, -1, 1])
  midi([0xb9, 1, 128])
  midi([0xb9, 64, 127])
  midi([0xd9, 100])
  live.setTrack(3)
  assert.deepEqual(seen.wheels, [[3, -1, 0, 0], [3, -1, 64 / 127, 0], [3, 0, 64 / 127, 0], [3, 1, 64 / 127, 0], [3, 1, 64 / 127, 100 / 127]])
  assert.deepEqual(seen.moves[1], { bend: -1, modulation: 64 / 127, pressure: 0, time: 1.5 })
  window.dispatchEvent(new Event('blur'))
  assert.deepEqual(seen.wheels.at(-1), [3, 0, 0, 0])
  midi([0xb0, 1, 127])
  live.setTrack(5)
  midi([0xe0, 0, 32])
  live.close()
  assert.deepEqual(seen.wheels.slice(-4), [[3, 0, 1, 0], [3, 0, 0, 0], [5, -0.5, 0, 0], [5, 0, 0, 0]])
  assert.deepEqual(notes, [])
})

test('unplugging a keyboard releases its keys and only the wheels it still controls', async (t) => {
  const { live, midi, port, access, seen, take } = rig(t)
  const second = { ...port, id: 'second' }
  access.inputs.set(second.id, second)
  await live.useMidi()
  live.setTrack(8)
  midi([0x90, 60, 127])
  midi([0xe0, 127, 127])
  midi([0xb0, 1, 64])
  second.onmidimessage({ data: [0xb0, 1, 127] })
  port.state = 'disconnected'
  access.onstatechange()
  assert.deepEqual(take(), ['8 60 1 true', '8 60 0 false'])
  assert.deepEqual(seen.wheels.at(-1), [8, 0, 1, 0])
  // A replacement may reuse the same port ID. The old controller never sent a note.
  access.inputs.set(second.id, { ...second })
  access.onstatechange()
  assert.deepEqual(seen.wheels.at(-1), [8, 0, 0, 0])
})

test('a note written in the editor sounds for a moment, is not recorded, and gives way to the next', async (t) => {
  const { live, take, notes } = rig(t)
  live.sound(60, 0.5)
  assert.deepEqual(take(), [], 'no track')
  live.setTrack(3)
  live.sound(60, 0.5)
  live.sound(62, 0.5)
  live.sound(null)
  assert.deepEqual(take(), ['3 60 0.5 true', '3 60 0 false', '3 62 0.5 true'])
  await new Promise((done) => setTimeout(done, 200))
  assert.deepEqual(take(), ['3 62 0 false'])
  // It ends with its track.
  live.sound(64, 1)
  live.setTrack(4)
  assert.deepEqual(take(), ['3 64 1 true', '3 64 0 false'])
  assert.deepEqual(notes, [])
})

test('a keyboard that goes with keys down leaves none sounding, is named once and plays again when it returns', async (t) => {
  const { live, access, port, midi, take, seen } = rig(t)
  live.setTrack(7)
  await live.useMidi()
  midi([0xb0, 64, 127])
  midi([0x90, 60, 100])
  midi([0x90, 64, 100])
  midi([0x80, 60, 0])
  take()
  port.state = 'disconnected'
  access.onstatechange({})
  access.onstatechange({})
  assert.deepEqual(take().sort(), ['7 60 0 false', '7 64 0 false'])
  assert.deepEqual(seen.gone, [['Keys']])
  // It may come back as a new object.
  const again = { ...port, state: 'connected', onmidimessage: null }
  access.inputs.set('p', again)
  access.onstatechange({})
  assert.deepEqual(seen.gone, [['Keys'], []])
  again.onmidimessage({ data: [0x90, 60, 127], receivedTime: 2500 })
  assert.deepEqual(take(), ['7 60 1 true'])
})

test('the tuning panel plays one key and two together, and ends them when asked', (t) => {
  const { live, take } = rig(t)
  live.setTrack(3)
  live.hearTuning([60])
  live.hearTuning([60, 67])
  live.hearTuning([])
  assert.deepEqual(take(), ['3 60 0.8 true', '3 60 0 false', '3 60 0.8 true', '3 67 0.8 true', '3 60 0 false', '3 67 0 false'])
})

test('a key below an instrument is a played note, and ends when the window or the track is left', (t) => {
  const { live, window, notes, take } = rig(t)
  live.press(60, 0.8)
  assert.deepEqual(take(), [])
  live.press(null)
  live.setTrack(3)
  live.press(60, 0.8)
  live.press(62, 0.8)
  assert.deepEqual(take(), ['3 60 0.8 true', '3 60 0 false', '3 62 0.8 true'])
  assert.deepEqual({ ...notes[0], time: 0 }, { type: 'on', pitch: 60, velocity: 0.8, time: 0, track: 3, source: 'panel' })
  live.press(null)
  assert.deepEqual(take(), ['3 62 0 false'])
  // After the window was left, the hand that is still down plays nothing until it presses again.
  live.press(60, 0.8)
  window.dispatchEvent(new Event('blur'))
  live.press(64, 0.8)
  assert.deepEqual(take(), ['3 60 0.8 true', '3 60 0 false'])
  live.press(null)
  live.press(64, 0.8)
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(take(), ['3 64 0.8 true'])
  globalThis.document.hidden = true
  globalThis.document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(take(), ['3 64 0 false'])
  for (const end of [() => live.setTrack(4), () => live.releaseAll(), () => live.close()]) {
    live.press(null)
    live.press(65, 0.8)
    assert.equal(take().length, 1)
    end()
    assert.equal(take().length, 1)
  }
})

test('held keys begin to repeat, follow the pressure of their own pad, and end with the switch', async (t) => {
  const { live, midi, take, notes, seen } = rig(t)
  await live.useMidi()
  live.setTrack(3)
  midi([0x90, 36, 127])
  midi([0xd0, 127])
  live.sound(70, 0.5)
  take()
  // The key that sounds ends, and goes on as one that repeats. The note of the editor stays.
  live.repeat(0.25)
  assert.deepEqual(take(), ['3 36 0 false', 'step 0.25', 'repeat 3 36 1 true'])
  assert.deepEqual(seen.heard, ['on 36 1', 'off 36 0'])
  // The pressure is no vibrato any more.
  assert.deepEqual(seen.wheels, [[3, 0, 0, 1], [3, 0, 0, 0]])
  midi([0x90, 42, 127])
  live.repeat(0.5)
  midi([0xa0, 42, 127])
  midi([0xa0, 40, 127])
  midi([0xd0, 0])
  midi([0x80, 36, 0])
  assert.deepEqual(take(), ['repeat 3 42 1 true', 'step 0.5', 'press 42 1', 'press 36 0', 'press 42 0', 'repeat 3 36 0 false'])
  assert.equal(seen.wheels.length, 2)
  live.repeat(0)
  assert.deepEqual(take(), ['repeat 3 42 0 false', 'step 0'])
  // Whoever plays the hits tells about them, but every key is told.
  assert.equal(seen.heard.length, 2)
  assert.deepEqual(notes.map(({ type, pitch }) => `${type} ${pitch}`), ['on 36', 'on 42', 'off 36'])
  midi([0x80, 42, 0])
  midi([0x90, 42, 127])
  assert.deepEqual(take(), ['3 42 0 false', '3 42 1 true'])
  // Another track lets go of what repeats.
  live.repeat(1)
  take()
  live.setTrack(4)
  assert.ok(take().includes('repeat 3 42 0 false'))
})

test('fingers that are told apart give only their pressure to keys that repeat', async (t) => {
  const { live, midi, take, seen } = rig(t)
  await live.useMidi()
  live.setFingers('on')
  live.setTrack(3)
  midi([0x91, 60, 127])
  midi([0xe1, 0, 96])
  midi([0xd1, 127])
  assert.ok(seen.wheels.at(-1)[1] > 0)
  assert.equal(seen.wheels.at(-1)[3], 1)
  take()
  live.repeat(0.25)
  // What the fingers did together is over.
  assert.deepEqual(seen.wheels.at(-1), [3, 0, 0, 0])
  assert.deepEqual(take(), ['3 60 0 false', 'step 0.25', 'repeat 3 60 1 true'])
  const before = seen.wheels.length
  midi([0xd1, 0])
  midi([0xe1, 0, 32])
  midi([0xd2, 127])
  midi([0x92, 62, 127])
  assert.deepEqual(take(), ['press 60 0', 'press 60 0', 'repeat 3 62 1 true', 'press 62 1'])
  assert.equal(seen.wheels.length, before)
})

test('the hardware pedal follows all channels and lifts on blur', async (t) => {
  const { live, midi, window, seen } = rig(t)
  live.setTrack(3)
  await live.useMidi()
  midi([0xb0, 64, 127])
  midi([0xb1, 64, 127])
  midi([0xb0, 64, 0])
  assert.deepEqual(seen.pedals, [[3, true]])
  window.dispatchEvent(new Event('blur'))
  assert.deepEqual(seen.pedals, [[3, true], [3, false]])
})

test('starting octave follows the instrument and preserves Z and X between changes', (t) => {
  const { live, key, take } = rig(t)
  live.setTrack(3, false, 5)
  live.useKeys(true)
  const play = pitch => {
    live.setTrack(3, false, -2)
    key('keydown', 'KeyA')
    key('keyup', 'KeyA')
    assert.equal(take()[0], `3 ${pitch} 0.8 true`)
  }
  play(72)
  key('keydown', 'KeyZ')
  key('keyup', 'KeyZ')
  play(60)
  key('keydown', 'KeyX')
  key('keyup', 'KeyX')
  play(72)
  live.setTrack(3, false, 4)
  play(60)
})
