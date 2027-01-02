// Tests for web/note-input.js using a fake navigator.requestMIDIAccess, fake AudioContext and real Event dispatch.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { controlRole, forKeys, keyText, panelTitle, readShortcuts, shortcutCode, worksWhileTyping } from './blood-ui/host.js'
import { A11Y_FLAG, ROLE } from './blood-ui/abi.js'
import {
  createNoteInput,
  explainMidiError,
  KEYBOARD_CONTROLS,
  KEYBOARD_KEYS,
  parseMidiMessage,
  toAudioTime,
} from './note-input.js'

const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const origDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
const origSecure = Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext')

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor)
  else delete globalThis[name]
}

/** Makes a fake MIDIInput port whose messages can be sent with `.send(bytes, timeMs)`. */
function makeMidiInput(id, name = `Device ${id}`, manufacturer = 'TestCo', state = 'connected') {
  const port = {
    id,
    name,
    manufacturer,
    state,
    type: 'input',
    onmidimessage: null,
    send(bytes, timeMs, { useTimeStamp = false } = {}) {
      if (!port.onmidimessage) return
      const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)
      const event = useTimeStamp ? { data, timeStamp: timeMs } : { data, receivedTime: timeMs }
      port.onmidimessage(event)
    },
  }
  return port
}

/** Makes a fake MIDIAccess with mutable inputs and hotplug helpers. */
function makeMidiAccess(initialPorts = []) {
  const inputs = new Map(initialPorts.map((port) => [port.id, port]))
  const access = {
    inputs,
    onstatechange: null,
    plug(port, timeStamp = 1000) {
      port.state = 'connected'
      inputs.set(port.id, port)
      access.onstatechange?.({ port, timeStamp })
    },
    unplug(id, { removeFromMap = false, timeStamp = 1000 } = {}) {
      const port = inputs.get(id)
      if (!port) return
      port.state = 'disconnected'
      if (removeFromMap) inputs.delete(id)
      access.onstatechange?.({ port, timeStamp })
    },
  }
  return access
}

/** Creates a real cancellable Event shaped like a browser KeyboardEvent. */
function makeKeyEvent(type, {
  code,
  key = '',
  repeat = false,
  ctrlKey = false,
  altKey = false,
  metaKey = false,
  shiftKey = false,
  isComposing = false,
  timeStamp = 1000,
  target = null,
} = {}) {
  const event = new Event(type, { cancelable: true, bubbles: true })
  Object.defineProperties(event, {
    code: { value: code },
    key: { value: key },
    repeat: { value: repeat },
    ctrlKey: { value: ctrlKey },
    altKey: { value: altKey },
    metaKey: { value: metaKey },
    shiftKey: { value: shiftKey },
    isComposing: { value: isComposing },
    timeStamp: { value: timeStamp },
  })
  if (target) Object.defineProperty(event, 'target', { value: target })
  return event
}

function makeTimedEvent(type, timeStamp = 1000) {
  const event = new Event(type)
  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  return event
}

/** Tracks every note-on/note-off and fails immediately on double-off or overlapping note-on on the same key. */
function noteTracker() {
  const active = new Map()
  const events = []
  return {
    events,
    active,
    onNote(event) {
      events.push(event)
      const id = `${event.source}:${event.deviceId ?? ''}:${event.channel}:${event.pitch}`
      if (event.type === 'on') {
        assert.equal(active.has(id), false, `overlapping note-on without prior note-off for ${id}`)
        active.set(id, event)
      } else if (event.type === 'off') {
        assert.equal(active.has(id), true, `unexpected or duplicate note-off for ${id}`)
        active.delete(id)
      } else {
        assert.fail(`unknown note event type: ${event.type}`)
      }
    },
  }
}

let win
let doc
let context
let midiAccess
let midiError
let midiRequests
let openInputs

beforeEach(() => {
  win = new EventTarget()
  doc = Object.assign(new EventTarget(), { hidden: false, activeElement: null })
  globalThis.window = win
  globalThis.document = doc
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: true })

  context = {
    state: 'running',
    currentTime: 10,
    stamp: { contextTime: 10, performanceTime: 1000 },
    getOutputTimestamp() {
      return this.stamp
    },
  }

  midiAccess = makeMidiAccess()
  midiError = null
  midiRequests = 0
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      async requestMIDIAccess(options) {
        midiRequests++
        assert.deepEqual(options, { sysex: false })
        if (midiError) throw midiError
        return midiAccess
      },
    },
  })
  openInputs = []
})

afterEach(() => {
  while (openInputs.length) openInputs.pop().close()
  restoreGlobal('window', origWindow)
  restoreGlobal('document', origDocument)
  restoreGlobal('navigator', origNavigator)
  restoreGlobal('isSecureContext', origSecure)
})

function setup(overrides = {}) {
  const tracker = noteTracker()
  const controls = []
  const deviceLists = []
  const problems = []
  const keyboardStates = []
  const input = createNoteInput({
    context,
    onNote: tracker.onNote,
    onControl: (e) => controls.push(e),
    onDevices: (list) => deviceLists.push(list),
    onProblem: (text) => problems.push(text),
    onKeyboard: (state) => keyboardStates.push(state),
    ...overrides,
  })
  openInputs.push(input)
  return { input, tracker, notes: tracker.events, active: tracker.active, controls, deviceLists, problems, keyboardStates }
}

// --- MIDI message parsing

test('parseMidiMessage parses note-on, note-off, vel-0 note-off, sustain, bend, mod and pressure', () => {
  assert.deepEqual(parseMidiMessage([0x90, 60, 127]), { kind: 'noteOn', channel: 0, pitch: 60, velocity: 1 })
  assert.deepEqual(parseMidiMessage([0x95, 64, 64]), { kind: 'noteOn', channel: 5, pitch: 64, velocity: 64 / 127 })
  assert.deepEqual(parseMidiMessage([0x90, 60, 0]), { kind: 'noteOff', channel: 0, pitch: 60, velocity: 0 })
  assert.deepEqual(parseMidiMessage([0x8f, 72, 32]), { kind: 'noteOff', channel: 15, pitch: 72, velocity: 32 / 127 })

  assert.deepEqual(parseMidiMessage([0xb2, 64, 0]), { kind: 'sustain', channel: 2, value: 0, down: false })
  assert.deepEqual(parseMidiMessage([0xb2, 64, 63]), { kind: 'sustain', channel: 2, value: 63 / 127, down: false })
  assert.deepEqual(parseMidiMessage([0xb2, 64, 64]), { kind: 'sustain', channel: 2, value: 64 / 127, down: true })
  assert.deepEqual(parseMidiMessage([0xb2, 64, 127]), { kind: 'sustain', channel: 2, value: 1, down: true })

  assert.deepEqual(parseMidiMessage([0xb1, 1, 0]), { kind: 'modulation', channel: 1, value: 0 })
  assert.deepEqual(parseMidiMessage([0xb1, 1, 127]), { kind: 'modulation', channel: 1, value: 1 })

  // A breath controller.
  assert.deepEqual(parseMidiMessage([0xb1, 2, 127]), { kind: 'pressure', channel: 1, value: 1 })

  assert.deepEqual(parseMidiMessage([0xa3, 60, 127]), { kind: 'keyPressure', channel: 3, pitch: 60, value: 1 })
  assert.deepEqual(parseMidiMessage([0xd3, 0]), { kind: 'pressure', channel: 3, value: 0 })
  assert.deepEqual(parseMidiMessage([0xd3, 127]), { kind: 'pressure', channel: 3, value: 1 })

  assert.deepEqual(parseMidiMessage([0xe0, 0x00, 0x40]), { kind: 'pitchBend', channel: 0, value: 0 })
  assert.deepEqual(parseMidiMessage([0xe0, 0x00, 0x00]), { kind: 'pitchBend', channel: 0, value: -1 })
  assert.deepEqual(parseMidiMessage([0xe0, 0x7f, 0x7f]), { kind: 'pitchBend', channel: 0, value: 1 })

  assert.deepEqual(parseMidiMessage([0xb0, 120, 0]), { kind: 'allSoundOff', channel: 0 })
  assert.deepEqual(parseMidiMessage([0xb0, 123, 0]), { kind: 'allNotesOff', channel: 0 })
})

test('parseMidiMessage safely ignores truncated, system, unsupported and out-of-range bytes', () => {
  for (const bad of [
    null,
    undefined,
    [],
    [0x90],
    [0x90, 60],
    [0x80, 60],
    [0xb0, 64],
    [0xd0],
    [0xe0, 0],
    [0x3c, 0x64], // missing status byte
    [0x90, 128, 64], // data byte with high bit set
    [0x90, 60, 200],
    [0xd0, 128],
    [0xf0, 0x7e, 0x7f, 0xf7], // SysEx
    [0xf8], // timing clock
    [0xfe], // active sensing
    [0xff], // system reset
    [0xc0, 5], // program change
    [0xb0, 7, 100], // unrelated CC
  ]) {
    assert.equal(parseMidiMessage(bad), null, `expected null for ${JSON.stringify(bad)}`)
  }
})

// --- Audio clock timestamps

test('toAudioTime maps performance.now milliseconds to AudioContext seconds via getOutputTimestamp', () => {
  const ctx = {
    state: 'running',
    currentTime: 5.5,
    getOutputTimestamp: () => ({ contextTime: 5.2, performanceTime: 2000 }),
  }
  assert.ok(Math.abs(toAudioTime(ctx, 2050) - 5.25) < 1e-9)
  assert.ok(Math.abs(toAudioTime(ctx, 1980) - 5.18) < 1e-9)
  assert.equal(toAudioTime(() => ctx, 2100), 5.3)
  // Clamps at 0 when event happened before audio time 0.
  assert.equal(toAudioTime({ state: 'running', currentTime: 0.01, getOutputTimestamp: () => ({ contextTime: 0.01, performanceTime: 1000 }) }, 900), 0)
  // Uses nowMs when eventMs is omitted.
  assert.ok(Math.abs(toAudioTime(ctx, undefined, 2025) - 5.225) < 1e-9)
})

test('toAudioTime falls back to currentTime before audio starts, while suspended, or without getOutputTimestamp', () => {
  assert.equal(toAudioTime({ state: 'running', currentTime: 3.25 }, 5000), 3.25)
  assert.equal(
    toAudioTime({ state: 'running', currentTime: 0.4, getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }) }, 5000),
    0.4,
  )
  // Suspended context must not extrapolate a stale timestamp forward with wall-clock time.
  assert.equal(
    toAudioTime({ state: 'suspended', currentTime: 4.2, getOutputTimestamp: () => ({ contextTime: 4.2, performanceTime: 1000 }) }, 50000),
    4.2,
  )
  assert.equal(
    toAudioTime({ state: 'running', currentTime: 1.5, getOutputTimestamp: () => { throw Error('closed') } }, 2000),
    1.5,
  )
  assert.equal(toAudioTime(null, 2000), 0)
})

// --- Web MIDI devices, selection, hotplug and problems

test('Web MIDI lists connected inputs, allows choosing one or all, and notices hotplug', async () => {
  const dev1 = makeMidiInput('1', 'Keystation', 'M-Audio')
  const dev2 = makeMidiInput('2', 'Launchkey', 'Novation')
  const outputPort = { id: 'out', name: 'Synth Out', type: 'output', state: 'connected' }
  midiAccess = makeMidiAccess([dev1, outputPort])

  const { input, notes, active, deviceLists } = setup()
  assert.equal(await input.connectMidi(), true)
  assert.equal(midiRequests, 1)
  assert.deepEqual(input.devices(), [{ id: '1', name: 'Keystation', manufacturer: 'M-Audio', state: 'connected' }])
  assert.equal(deviceLists.length, 1)

  // Hotplug a second keyboard: automatically listened to in "all" mode.
  midiAccess.plug(dev2, 1050)
  assert.equal(deviceLists.length, 2)
  assert.deepEqual(input.devices().map((d) => d.id), ['1', '2'])

  // Non-changing statechange (e.g. port opening or output port change) does not spam onDevices.
  midiAccess.onstatechange?.({ port: dev1, timeStamp: 1060 })
  assert.equal(deviceLists.length, 2)

  dev1.send([0x90, 60, 100], 1100)
  dev2.send([0x91, 64, 80], 1120, { useTimeStamp: true })
  assert.equal(notes.length, 2)
  assert.deepEqual(notes[0], { type: 'on', pitch: 60, velocity: 100 / 127, time: 10.1, channel: 0, source: 'midi', deviceId: '1' })
  assert.deepEqual(notes[1], { type: 'on', pitch: 64, velocity: 80 / 127, time: 10.12, channel: 1, source: 'midi', deviceId: '2' })

  // Switching to a single input releases held notes and ignores other inputs.
  input.selectInput('2')
  assert.equal(input.selectedInput(), '2')
  assert.equal(active.size, 0)
  assert.equal(dev1.onmidimessage, null)

  dev1.send([0x90, 62, 100], 1200)
  dev2.send([0x90, 67, 90], 1210)
  assert.equal(notes.at(-1).pitch, 67)
  assert.equal(notes.at(-1).deviceId, '2')

  // Switching back to all inputs releases held note and listens to both again.
  input.selectInput('all')
  assert.equal(input.selectedInput(), null)
  assert.equal(active.size, 0)
  dev1.send([0x90, 62, 100], 1250)
  dev1.send([0x80, 62, 40], 1300)
  assert.equal(active.size, 0)
  assert.equal(notes.at(-1).velocity, 40 / 127)
})

test('Web MIDI explains permission refusal, missing browser support and insecure addresses in plain words', async () => {
  // Permission refused (SecurityError and NotAllowedError).
  midiError = Object.assign(new Error('denied'), { name: 'SecurityError' })
  const first = setup()
  assert.equal(await first.input.connectMidi(), false)
  assert.equal(first.problems.length, 1)
  assert.match(first.problems[0], /not allowed.*MIDI/i)
  assert.match(explainMidiError({ name: 'NotAllowedError' }), /not allowed.*MIDI/i)

  // Retrying after permission is granted succeeds.
  midiError = null
  assert.equal(await first.input.connectMidi(), true)

  // Missing Web MIDI (e.g. Safari).
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
  const second = setup()
  assert.equal(await second.input.connectMidi(), false)
  assert.match(second.problems[0], /MIDI devices are unavailable here.*draw notes.*computer keyboard/i)
  assert.equal(explainMidiError({ name: 'NotSupportedError' }), second.problems[0])

  // Insecure context (HTTP).
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: false })
  const third = setup()
  assert.equal(await third.input.connectMidi(), false)
  assert.match(third.problems[0], /https or localhost/i)
})

test('closing while requestMIDIAccess is pending ignores the late result', async () => {
  let resolveAccess
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      requestMIDIAccess: () => new Promise((resolve) => { resolveAccess = resolve }),
    },
  })
  const dev = makeMidiInput('1')
  const { input, deviceLists, problems } = setup()
  const pending = input.connectMidi()
  input.close()
  resolveAccess(makeMidiAccess([dev]))
  assert.equal(await pending, false)
  assert.equal(dev.onmidimessage, null)
  assert.deepEqual(deviceLists, [])
  assert.deepEqual(problems, [])
})

// --- MIDI velocity, controls and sustain pedal

test('the pressure of single keys is that of the hardest pressed one', async () => {
  const dev = makeMidiInput('1')
  midiAccess = makeMidiAccess([dev])
  const { input, controls } = setup()
  await input.connectMidi()
  dev.send([0xa0, 60, 90], 1000) // not down
  dev.send([0x90, 60, 100], 1010)
  dev.send([0x90, 64, 100], 1010)
  dev.send([0xa0, 60, 40], 1020)
  dev.send([0xa0, 64, 100], 1030)
  dev.send([0xa0, 60, 50], 1040) // still softer
  dev.send([0x80, 64, 0], 1050)
  dev.send([0x80, 60, 0], 1060)
  assert.deepEqual(controls.map(({ type, value }) => [type, value]), [40, 100, 50, 0].map((x) => ['pressure', x / 127]))
})

test('MIDI note-on velocity 0, pitch bend, modulation and channel pressure convert accurately', async () => {
  const dev = makeMidiInput('1')
  midiAccess = makeMidiAccess([dev])
  const { input, notes, active, controls } = setup()
  await input.connectMidi()

  dev.send([0x92, 60, 127], 1100)
  dev.send([0x92, 60, 0], 1250) // note-on velocity 0 -> note-off
  assert.equal(active.size, 0)
  assert.deepEqual(notes.map((n) => [n.type, n.pitch, n.velocity, n.channel, n.time]), [
    ['on', 60, 1, 2, 10.1],
    ['off', 60, 0, 2, 10.25],
  ])

  dev.send([0xe2, 0x00, 0x00], 1300) // min bend
  dev.send([0xe2, 0x00, 0x40], 1310) // center bend
  dev.send([0xe2, 0x7f, 0x7f], 1320) // max bend
  dev.send([0xb2, 1, 64], 1330) // modulation
  dev.send([0xd2, 100], 1340) // channel pressure
  assert.deepEqual(controls, [
    { type: 'pitchBend', value: -1, time: 10.3, channel: 2, source: 'midi', deviceId: '1' },
    { type: 'pitchBend', value: 0, time: 10.31, channel: 2, source: 'midi', deviceId: '1' },
    { type: 'pitchBend', value: 1, time: 10.32, channel: 2, source: 'midi', deviceId: '1' },
    { type: 'modulation', value: 64 / 127, time: 10.33, channel: 2, source: 'midi', deviceId: '1' },
    { type: 'pressure', value: 100 / 127, time: 10.34, channel: 2, source: 'midi', deviceId: '1' },
  ])
})

test('sustain pedal holds note-offs until pedal comes up and handles re-triggers cleanly', async () => {
  const dev = makeMidiInput('1')
  midiAccess = makeMidiAccess([dev])
  const { input, notes, active, controls } = setup()
  await input.connectMidi()

  // Press C4 and E4, press sustain pedal, release C4 (held back), keep E4 held down.
  dev.send([0x90, 60, 100], 1000)
  dev.send([0x90, 64, 90], 1010)
  dev.send([0xb0, 64, 127], 1020) // sustain down
  dev.send([0x90, 60, 0], 1050) // vel-0 note-off on C4: held back by pedal
  assert.equal(notes.length, 2)
  assert.equal(active.size, 2)

  // Re-trigger C4 while sustained: cleanly ends old note, starts new one.
  dev.send([0x90, 60, 110], 1100)
  assert.deepEqual(
    notes.slice(2).map((n) => [n.type, n.pitch, n.velocity, n.time]),
    [
      ['off', 60, 0, 10.1],
      ['on', 60, 110 / 127, 10.1],
    ],
  )
  // Release C4 again while pedal is still down: held back again.
  dev.send([0x80, 60, 50], 1150)
  assert.equal(notes.length, 4)

  // Lift sustain pedal: releases C4 (sustained) but NOT E4 (still physically held!).
  dev.send([0xb0, 64, 63], 1200)
  assert.equal(notes.length, 5)
  assert.deepEqual(notes[4], { type: 'off', pitch: 60, velocity: 0, time: 10.2, channel: 0, source: 'midi', deviceId: '1' })
  assert.equal(active.size, 1)

  // Release E4 now that pedal is up.
  dev.send([0x80, 64, 0], 1250)
  assert.equal(active.size, 0)
  assert.deepEqual(
    controls.map((c) => [c.type, c.down]),
    [
      ['sustain', true],
      ['sustain', false],
    ],
  )

  // Re-triggering while sustained and lifting pedal while key is still down keeps the note sounding.
  dev.send([0xb0, 64, 64], 1300) // sustain down
  dev.send([0x90, 67, 80], 1310)
  dev.send([0x80, 67, 0], 1320) // sustained
  dev.send([0x90, 67, 90], 1330) // re-triggered and still held
  dev.send([0xb0, 64, 0], 1340) // pedal up while key 67 is held -> must NOT cut off
  assert.equal(active.size, 1)
  dev.send([0x80, 67, 0], 1350) // key up -> now ends
  assert.equal(active.size, 0)
})

test('sustain pedal is tracked per channel and per device independently', async () => {
  const dev1 = makeMidiInput('1')
  const dev2 = makeMidiInput('2')
  midiAccess = makeMidiAccess([dev1, dev2])
  const { input, active } = setup()
  await input.connectMidi()

  dev1.send([0xb0, 64, 127], 1000) // sustain on dev1 ch0 only
  dev1.send([0x90, 60, 100], 1010)
  dev1.send([0x91, 60, 100], 1010) // ch1 has no sustain
  dev2.send([0x90, 60, 100], 1010) // dev2 has no sustain

  dev1.send([0x80, 60, 0], 1050) // held by sustain
  dev1.send([0x81, 60, 0], 1050) // released at once
  dev2.send([0x80, 60, 0], 1050) // released at once
  assert.equal(active.size, 1)

  dev1.send([0xb0, 64, 0], 1100)
  assert.equal(active.size, 0)
})

test('unplugging a MIDI device releases held and sustained notes without disturbing other devices', async () => {
  const dev1 = makeMidiInput('1')
  const dev2 = makeMidiInput('2')
  midiAccess = makeMidiAccess([dev1, dev2])
  const { input, notes, active, controls } = setup()
  await input.connectMidi()

  dev1.send([0xb0, 64, 127], 1000) // sustain down on dev1
  dev1.send([0x90, 60, 100], 1010) // held on dev1
  dev1.send([0x90, 64, 100], 1015)
  dev1.send([0x80, 64, 0], 1020) // sustained on dev1
  dev2.send([0x90, 67, 100], 1025) // held on dev2
  assert.equal(active.size, 3)

  // Unplug dev1: releases both pitch 60 (held) and pitch 64 (sustained), resets sustain, leaves dev2 pitch 67 alone.
  midiAccess.unplug('1', { removeFromMap: true, timeStamp: 1200 })
  assert.equal(active.size, 1)
  assert.deepEqual(
    notes.filter((n) => n.type === 'off').map((n) => [n.deviceId, n.pitch, n.time]),
    [
      ['1', 60, 10.2],
      ['1', 64, 10.2],
    ],
  )
  assert.equal(controls.at(-1).type, 'sustain')
  assert.equal(controls.at(-1).down, false)

  // Reconnecting dev1 starts with sustain up (not stuck down).
  midiAccess.plug(dev1, 1300)
  dev1.send([0x90, 60, 100], 1310)
  dev1.send([0x80, 60, 0], 1320)
  dev2.send([0x80, 67, 0], 1330)
  assert.equal(active.size, 0)
})

// --- Computer keyboard

test('computer keyboard is off by default and maps two physical rows across keyboard layouts', () => {
  const { input, notes, active } = setup()
  assert.equal(input.keyboardEnabled(), false)

  // Off by default: does not play or prevent default.
  const offEvent = makeKeyEvent('keydown', { code: 'KeyW', key: 'w', timeStamp: 1000 })
  win.dispatchEvent(offEvent)
  assert.equal(offEvent.defaultPrevented, false)
  assert.equal(notes.length, 0)

  input.setKeyboardEnabled(true)
  assert.equal(input.keyboardEnabled(), true)

  // Every key in KEYBOARD_KEYS plays its chromatic semitone from C4 (MIDI 60) and prevents default.
  for (const { code, semitone } of KEYBOARD_KEYS) {
    const down = makeKeyEvent('keydown', { code, key: 'x', timeStamp: 1000 + semitone * 10 })
    win.dispatchEvent(down)
    assert.equal(down.defaultPrevented, true, `${code} must call preventDefault()`)
    assert.equal(notes.at(-1).pitch, 60 + semitone)
    assert.equal(notes.at(-1).source, 'keyboard')
    assert.equal(notes.at(-1).velocity, 0.8)
    win.dispatchEvent(makeKeyEvent('keyup', { code, key: 'x', timeStamp: 1005 + semitone * 10 }))
  }
  assert.equal(active.size, 0)

  // AZERTY, QWERTZ and Dvorak: same physical event.code gives the same piano pitch regardless of event.key.
  const layouts = [
    { code: 'KeyA', key: 'q', want: 60 }, // AZERTY A position types 'q'
    { code: 'KeyW', key: 'z', want: 61 }, // AZERTY W position types 'z'
    { code: 'KeyY', key: 'z', want: 68 }, // QWERTZ Y position types 'z'
    { code: 'KeyS', key: 'o', want: 62 }, // Dvorak S position types 'o'
    { code: 'KeyW', key: ',', want: 61 }, // Dvorak W position types ','
  ]
  for (const { code, key, want } of layouts) {
    const down = makeKeyEvent('keydown', { code, key, timeStamp: 1500 })
    win.dispatchEvent(down)
    assert.equal(down.defaultPrevented, true)
    assert.equal(notes.at(-1).pitch, want)
    win.dispatchEvent(makeKeyEvent('keyup', { code, key, timeStamp: 1550 }))
  }
  assert.equal(active.size, 0)
})

test('the keys go on playing in the window of an instrument, in time, until it closes', () => {
  const { input, notes, active } = setup()
  const page = Object.assign(new EventTarget(), { performance: { timeOrigin: performance.timeOrigin + 400 } })
  const stop = input.listen(page)
  const press = (type, code, timeStamp) => {
    const event = makeKeyEvent(type, { code, timeStamp })
    page.dispatchEvent(event)
    return event.defaultPrevented
  }
  assert.equal(press('keydown', 'KeyA', 600), false)
  input.setKeyboardEnabled(true)
  // That page began 400 ms later, so its 600 ms are the 1000 ms of the song's page.
  assert.equal(press('keydown', 'KeyA', 600), true)
  press('keyup', 'KeyA', 700)
  assert.deepEqual(notes.map((n) => [n.type, n.pitch, n.time]), [['on', 60, 10], ['off', 60, 10.1]])

  press('keydown', 'KeyS', 800)
  page.dispatchEvent(makeTimedEvent('blur', 900))
  assert.equal(active.size, 0)
  press('keydown', 'KeyD', 1000)
  assert.equal(active.size, 1)
  stop()
  assert.equal(active.size, 0)
  press('keydown', 'KeyA', 1100)
  assert.equal(active.size, 0)
  // The song's own page plays as before.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1600 }))
  assert.equal(active.size, 1)
})

test('R and Shift+R reach the app, but not the browser shortcuts with Ctrl', () => {
  const code = (more) => shortcutCode({ code: 'KeyR', key: 'r', ...more }, readShortcuts('0 114 0\n2 114 0'))
  assert.deepEqual([code(), code({ key: 'R', shiftKey: true }), code({ ctrlKey: true }), code({ key: 'R', ctrlKey: true, shiftKey: true })], [114, 114, 0, 0])
})

test('computer keyboard prevents real host.js shortcuts like W (even on repeat) without blocking Space', () => {
  const { input, notes, active } = setup()
  const hostSeen = []
  // Mirrors web/blood-ui/host.js, which attaches on `window` in capture phase and checks `e.defaultPrevented`.
  win.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented) return
      const code = shortcutCode(e, readShortcuts('0 119 0'))
      if (code) hostSeen.push(code)
    },
    { capture: true },
  )

  // While keyboard piano is off, W reaches host.js as shortcut 119 ('w').
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyW', key: 'w', timeStamp: 950 }))
  assert.deepEqual(hostSeen, [119])
  hostSeen.length = 0

  input.setKeyboardEnabled(true)

  // Initial W and repeated W are prevented so host.js never triggers "show whole song".
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyW', key: 'w', repeat: false, timeStamp: 1000 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyW', key: 'w', repeat: true, timeStamp: 1030 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyW', key: 'w', repeat: true, timeStamp: 1060 }))
  // AZERTY Z position produces 'w' and shifts octave down, also prevented from reaching host.js.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyZ', key: 'w', repeat: false, timeStamp: 1090 }))

  // Unmapped keys like Space (32) still reach host.js untouched.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'Space', key: ' ', timeStamp: 1100 }))

  assert.deepEqual(hostSeen, [32])
  // Only ONE note-on for W (repeats ignored), followed by ONE note-off when octave shifted via Z.
  assert.deepEqual(
    notes.map((n) => [n.type, n.pitch, n.time]),
    [
      ['on', 61, 10],
      ['off', 61, 10.09],
    ],
  )
  assert.equal(active.size, 0)
})

test('computer keyboard ignores text inputs, modifiers, composition and repeat, but works from a checkbox', () => {
  const { input, notes, active } = setup()
  input.setKeyboardEnabled(true)

  const textTargets = [
    { tagName: 'INPUT' },
    { tagName: 'INPUT', type: 'text' },
    { tagName: 'INPUT', type: 'number' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
    { tagName: 'DIV', contentEditable: 'true' },
  ]
  for (const target of textTargets) {
    const ev = makeKeyEvent('keydown', { code: 'KeyA', key: 'a', target, timeStamp: 1000 })
    win.dispatchEvent(ev)
    assert.equal(ev.defaultPrevented, false)
  }

  // Also ignored when window receives an event while document.activeElement is a text field.
  doc.activeElement = { tagName: 'INPUT', type: 'text' }
  const activeEv = makeKeyEvent('keydown', { code: 'KeyA', key: 'a', target: win, timeStamp: 1000 })
  win.dispatchEvent(activeEv)
  assert.equal(activeEv.defaultPrevented, false)
  doc.activeElement = null

  // Ignored when Ctrl, Alt, Meta or IME composition is active.
  for (const mods of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }]) {
    const ev = makeKeyEvent('keydown', { code: 'KeyA', key: 'a', ...mods, timeStamp: 1000 })
    win.dispatchEvent(ev)
    assert.equal(ev.defaultPrevented, false)
  }
  assert.equal(notes.length, 0)

  // Non-text checkbox (such as the keyboard toggle itself) still allows playing piano keys.
  const checkbox = { tagName: 'INPUT', type: 'checkbox' }
  const okEv = makeKeyEvent('keydown', { code: 'KeyA', key: 'a', target: checkbox, timeStamp: 1100 })
  win.dispatchEvent(okEv)
  assert.equal(okEv.defaultPrevented, true)
  assert.equal(notes.length, 1)

  // Releasing the key still sends note-off even if focus moved into a text field or Ctrl was pressed while holding.
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', key: 'a', ctrlKey: true, target: { tagName: 'INPUT', type: 'text' }, timeStamp: 1200 }))
  assert.equal(active.size, 0)
  assert.equal(notes.at(-1).type, 'off')
})

test('Delete erases only when it is wanted, once for each press, and ends with the key or the window', () => {
  const told = []
  let wanted = false
  const { input } = setup({ onErase: (on) => (told.push(on), wanted) })
  const press = (type, code, more) => {
    const event = makeKeyEvent(type, { code, key: code, timeStamp: 1000, ...more })
    win.dispatchEvent(event)
    return event.defaultPrevented
  }
  // Nothing is being added: the key stays a shortcut.
  assert.equal(press('keydown', 'Delete'), false)
  press('keyup', 'Delete')
  assert.deepEqual(told, [true])
  wanted = true
  assert.equal(press('keydown', 'Delete', { ctrlKey: true }), false)
  assert.equal(press('keydown', 'Backspace'), true)
  assert.equal(press('keydown', 'Backspace', { repeat: true }), true)
  press('keyup', 'Backspace')
  assert.deepEqual(told, [true, true, false])
  press('keydown', 'Delete')
  win.dispatchEvent(new Event('blur'))
  press('keyup', 'Delete')
  assert.deepEqual(told, [true, true, false, true, false])
  input.close()
})

test('octave and velocity keys shift cleanly, clamp to valid MIDI ranges, and never stick notes', () => {
  const { input, notes, active, keyboardStates } = setup()
  input.setKeyboardEnabled(true)

  // Hold A (C4 = 60) and D (E4 = 64), then shift octave up via X: both held notes release first.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1000 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyD', timeStamp: 1010 }))
  assert.equal(active.size, 2)

  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.octaveUp, timeStamp: 1050 }))
  assert.equal(input.octave(), 5)
  assert.equal(active.size, 0)
  assert.deepEqual(
    notes.slice(2).map((n) => [n.type, n.pitch, n.time]),
    [
      ['off', 60, 10.05],
      ['off', 64, 10.05],
    ],
  )
  // Releasing the old physical keys later must not double-release.
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', timeStamp: 1080 }))
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyD', timeStamp: 1085 }))
  assert.equal(notes.length, 4)

  // New press plays C5 (72).
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1100 }))
  assert.equal(notes.at(-1).pitch, 72)
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', timeStamp: 1120 }))

  // Velocity down (C) and up (V), clamping cleanly at 0.1 and 1.0, ignoring repeat.
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityDown, timeStamp: 1150 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityDown, repeat: true, timeStamp: 1160 }))
  assert.equal(input.velocity(), 0.7)
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityUp, timeStamp: 1170 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityUp, timeStamp: 1180 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityUp, timeStamp: 1190 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: KEYBOARD_CONTROLS.velocityUp, timeStamp: 1200 }))
  assert.equal(input.velocity(), 1)
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1210 }))
  assert.equal(notes.at(-1).velocity, 1)
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', timeStamp: 1220 }))

  // Octave clamping: at octave 9, G9 (127) plays, but keys above 127 (KeyY = 128) are safely ignored.
  input.setOctave(99)
  assert.equal(input.octave(), 9)
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyG', timeStamp: 1250 }))
  assert.equal(notes.at(-1).pitch, 127)
  const countBefore = notes.length
  const overEv = makeKeyEvent('keydown', { code: 'KeyY', timeStamp: 1260 })
  win.dispatchEvent(overEv)
  assert.equal(overEv.defaultPrevented, true)
  assert.equal(notes.length, countBefore)
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyG', timeStamp: 1270 }))

  input.setOctave(-5)
  assert.equal(input.octave(), -1)
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1280 }))
  assert.equal(notes.at(-1).pitch, 0)
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', timeStamp: 1290 }))
  assert.equal(active.size, 0)
  assert.ok(keyboardStates.length > 0)
})

// --- No stuck notes across blur, hidden tab, pagehide, input switch, MIDI edge cases, releaseAll and close

test('window blur, hidden tab, pagehide, switching keyboard off and close release every held and sustained note once', async () => {
  const dev = makeMidiInput('1')
  midiAccess = makeMidiAccess([dev])
  const { input, notes, active } = setup()
  await input.connectMidi()
  input.setKeyboardEnabled(true)

  // 1. Window blur releases held keyboard keys, held MIDI notes and sustained MIDI notes.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1000 }))
  dev.send([0xb0, 64, 127], 1010)
  dev.send([0x90, 64, 100], 1020)
  dev.send([0x80, 64, 0], 1030) // sustained
  dev.send([0x90, 67, 100], 1040) // held
  assert.equal(active.size, 3)

  win.dispatchEvent(makeTimedEvent('blur', 1100))
  assert.equal(active.size, 0)
  // Late keyup / note-off and duplicate blur must not double-release.
  win.dispatchEvent(makeKeyEvent('keyup', { code: 'KeyA', timeStamp: 1120 }))
  dev.send([0x80, 67, 0], 1130)
  win.dispatchEvent(makeTimedEvent('blur', 1140))
  assert.equal(active.size, 0)

  // 2. Hidden tab releases everything held.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyS', timeStamp: 1200 }))
  dev.send([0x90, 72, 100], 1210)
  assert.equal(active.size, 2)
  doc.hidden = true
  doc.dispatchEvent(makeTimedEvent('visibilitychange', 1250))
  assert.equal(active.size, 0)
  doc.hidden = false

  // 3. pagehide releases everything held.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyS', timeStamp: 1260 }))
  assert.equal(active.size, 1)
  win.dispatchEvent(makeTimedEvent('pagehide', 1270))
  assert.equal(active.size, 0)

  // 4. Switching keyboard off releases held keyboard notes while leaving MIDI notes sounding.
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyD', timeStamp: 1300 }))
  dev.send([0x90, 76, 100], 1310)
  assert.equal(active.size, 2)
  input.setKeyboardEnabled(false)
  assert.equal(active.size, 1)
  assert.equal(notes.at(-1).source, 'keyboard')
  assert.equal(notes.at(-1).pitch, 64)

  // 5. close() releases remaining held MIDI notes, detaches listeners, and is idempotent.
  input.setKeyboardEnabled(true)
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyF', timeStamp: 1400 }))
  assert.equal(active.size, 2)
  input.close()
  assert.equal(active.size, 0)
  assert.equal(dev.onmidimessage, null)
  assert.equal(midiAccess.onstatechange, null)

  // Calling close() again and firing events after close() does nothing.
  const finalCount = notes.length
  input.close()
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1500 }))
  dev.send([0x90, 60, 100], 1510)
  assert.equal(notes.length, finalCount)
})

test('MIDI edge cases: input switch while sustained, reconnect with new port, duplicate note-on, orphan note-off, CC 120/123 and malformed bytes', async () => {
  const dev1 = makeMidiInput('1', '  ', 'Acme')
  const dev2 = makeMidiInput('2', 'Board B', '')
  midiAccess = makeMidiAccess([dev1, dev2])
  const { input, notes, active, controls } = setup()

  // Concurrent connectMidi() calls only invoke requestMIDIAccess once.
  const [a, b] = await Promise.all([input.connectMidi(), input.connectMidi()])
  assert.deepEqual([a, b, midiRequests], [true, true, 1])
  assert.equal(input.devices()[0].name, 'Acme') // falls back to trimmed manufacturer when name is blank

  // Malformed and system messages arriving on a live port are ignored safely.
  dev1.send([0xf8], 1000)
  dev1.send([0x90, 60], 1005)
  dev1.send([0x80, 60, 0], 1010) // orphaned note-off: ignored
  assert.equal(notes.length, 0)

  // Duplicate note-on without intervening note-off closes the prior note cleanly.
  dev1.send([0x90, 60, 80], 1020)
  dev1.send([0x90, 60, 120], 1030)
  dev1.send([0x80, 60, 0], 1040)
  assert.deepEqual(
    notes.map((n) => [n.type, n.pitch, n.velocity]),
    [
      ['on', 60, 80 / 127],
      ['off', 60, 0],
      ['on', 60, 120 / 127],
      ['off', 60, 0],
    ],
  )
  assert.equal(active.size, 0)

  // CC 123 (All Notes Off) respects sustain; CC 120 (All Sound Off) cuts even sustained notes.
  dev1.send([0xb0, 64, 127], 1050)
  dev1.send([0x90, 62, 100], 1060)
  dev1.send([0xb0, 123, 0], 1070) // held by sustain
  assert.equal(active.size, 1)
  dev1.send([0xb0, 120, 0], 1080) // all sound off: released immediately
  assert.equal(active.size, 0)

  // Switching input while notes are sustained releases them and resets sustain state.
  dev1.send([0x90, 64, 100], 1090)
  dev1.send([0x80, 64, 0], 1100) // sustained because sustain pedal is still down
  assert.equal(active.size, 1)
  input.selectInput('2')
  assert.equal(active.size, 0)
  assert.equal(controls.at(-1).type, 'sustain')
  assert.equal(controls.at(-1).down, false)

  // Selected device unplugs (stays in map as disconnected) and reconnects as a fresh port object with the same id.
  dev2.send([0x90, 67, 100], 1120)
  assert.equal(active.size, 1)
  midiAccess.unplug('2', { removeFromMap: false, timeStamp: 1150 })
  assert.equal(active.size, 0)
  const dev2Reconnected = makeMidiInput('2', 'Board B', '')
  midiAccess.plug(dev2Reconnected, 1200)
  dev2Reconnected.send([0x90, 69, 90], 1210)
  assert.equal(active.size, 1)

  // releaseAll() releases everything once and is safe to repeat or call re-entrantly.
  input.releaseAll()
  input.releaseAll()
  assert.equal(active.size, 0)
})

test('re-entrant releaseAll inside onNote does not double-release', () => {
  const tracker = noteTracker()
  let input
  input = createNoteInput({
    context,
    onNote(event) {
      tracker.onNote(event)
      if (event.type === 'off') input.releaseAll()
    },
  })
  openInputs.push(input)
  input.setKeyboardEnabled(true)
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyA', timeStamp: 1000 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyS', timeStamp: 1010 }))
  win.dispatchEvent(makeKeyEvent('keydown', { code: 'KeyD', timeStamp: 1020 }))
  input.releaseAll()
  assert.equal(tracker.active.size, 0)
  assert.equal(tracker.events.filter((e) => e.type === 'off').length, 3)
})

test('in text fields only Ctrl+K reaches the app, and the list keys in a menu', () => {
  const works = (event, inMenu) => {
    const e = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...event }
    const mods = e.ctrlKey ? 1 : 0
    const shortcuts = readShortcuts('1 107 1\n1 115 2\n0 109 0\n1 97 0\n0 63276 0\n0 63277 0')
    return worksWhileTyping(shortcutCode(e, shortcuts), mods, inMenu, shortcuts)
  }
  assert.equal(works({ key: 'k', ctrlKey: true }, false), true)
  assert.equal(works({ key: 'k' }, true), false)
  for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown']) {
    assert.equal(works({ key }, true), true)
    assert.equal(works({ key }, false), false)
  }
  for (const key of [' ', 'm', 'Delete', 'Home', 'ArrowLeft']) assert.equal(works({ key }, true), false)
  assert.equal(works({ key: 'a', ctrlKey: true }, true), false)
})

test('the value of a control can say that it is a slider, a clip or a picture to draw on', () => {
  assert.deepEqual(controlRole('\u0001slider\u000150\u0001C'), { kind: 'slider', now: '50', value: 'C' })
  assert.deepEqual(controlRole('\u0001slider\u000150\u0001C\u0001Moves it.'), { kind: 'slider', now: '50', value: 'C', about: 'Moves it.' })
  assert.equal(controlRole('\u0001clip').kind, 'clip')
  assert.equal(controlRole('\u0001drawn\u0001\u0001\u0001Found by itself').about, 'Found by itself')
  assert.deepEqual(controlRole('Mute Bass'), { value: 'Mute Bass' })
  assert.deepEqual(controlRole(undefined), { value: undefined })
})

test('Tab does not stop at an area that only takes the pointer', () => {
  const controls = [{ role: ROLE.button, name: 'Mode' }, { role: ROLE.button, name: '' }, { role: ROLE.textField, name: '' }, { role: ROLE.switch, name: 'Loop' }]
  assert.deepEqual(forKeys(controls), [controls[0], controls[2], controls[3]])
  // A tab of PoraUI has its text only as a value.
  assert.deepEqual(forKeys([{ name: '', role: 7, flags: 16, value: 'Band 3\u00a0' }]), [{ name: 'Band 3', role: 7, flags: 16, value: '' }])
})

test('Tab stops at a list row whose words are in its value', () => {
  const row = { role: ROLE.listItem, name: '', value: 'Bass and Kick, 50 to 90 Hz, at 0:09' }
  assert.deepEqual(forKeys([row, { role: ROLE.button, name: '' }]).map((c) => c.name), [row.value])
})

test('a list row without a name is named by its value', () => {
  const [row] = forKeys([{ role: ROLE.button, name: '', value: 'Voice', flags: 16 }, { role: ROLE.button, name: '', value: 'Edge', flags: 0 }])
  assert.equal(row.name, 'Voice')
  assert.equal(forKeys([{ role: ROLE.button, name: '', value: 'Edge', flags: 0 }]).length, 0)
})

test('a line of a list that has only a text is reached by the keyboard under that text', () => {
  const line = { id: 1n, role: ROLE.listItem, name: '', value: '“Chords” at 1.1.1 · fits', flags: A11Y_FLAG.selectable }
  const [heard, ...rest] = forKeys([line, { ...line, id: 2n, role: ROLE.button, flags: 0 }, { ...line, id: 3n, value: '' }])
  assert.deepEqual(rest, [])
  assert.deepEqual([heard.id, heard.name, heard.value], [1n, '“Chords” at 1.1.1 · fits', ''])
})

test('a panel over the page is named after its title, and a menu has none', () => {
  const run = (text, size, overlay = true) => ({ text, size, overlay })
  assert.equal(panelTitle([run('My song', 14, false), run('Undo', 11), run('Change the key', 14), run('−1 dBFS', 13)]), 'Change the key')
  assert.equal(panelTitle([run('My song', 14, false), run('Undo', 11)]), '')
})

test('the host lets the keys of the app through, whatever the layout makes of them', () => {
  const shortcuts = readShortcuts('0 109 0\n2 44 0\n2 13 0\n5 98 0\n0 63238 0')
  const press = (event) => shortcutCode({ code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...event }, shortcuts)
  assert.equal(press({ key: 'm' }), 109)
  assert.equal(press({ key: '\u044c', code: 'KeyM' }), 109)
  assert.equal(press({ key: '<', code: 'Comma', shiftKey: true }), 44)
  assert.equal(press({ key: '\u222b', code: 'KeyB', altKey: true, ctrlKey: true }), 98)
  assert.equal(press({ key: 'F3' }), 63238)
  // Not in the table: the browser's.
  for (const event of [{ key: 'p', ctrlKey: true }, { key: 'F5' }, { key: 'n' }, { key: 'Tab' }]) assert.equal(press(event), 0)
  // Sliders and lists have the arrows, and a focused button its Enter.
  assert.equal(press({ key: 'ArrowLeft' }), 63234)
  assert.equal(press({ key: 'Enter', target: { tagName: 'BUTTON' } }), 0)
  assert.equal(press({ key: 'Enter', shiftKey: true }), 13)
  assert.equal(press({ key: 'Enter', ctrlKey: true }), 0)
})

test('pressed keys are written as the app writes shortcuts', () => {
  const text = (event) => keyText({ code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...event })
  assert.equal(text({ key: 'K', shiftKey: true, ctrlKey: true }), 'Ctrl+Shift+K')
  assert.equal(text({ key: 'ArrowUp', altKey: true }), 'Alt+Up')
  assert.equal(text({ key: ' ' }), 'Space')
  assert.equal(text({ key: '!', code: 'Digit1', shiftKey: true }), 'Shift+1')
  for (const key of ['Control', 'Shift', 'Alt', 'Meta', 'Dead']) assert.equal(text({ key }), '')
})
