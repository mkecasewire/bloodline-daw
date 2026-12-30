import test from 'node:test'
import assert from 'node:assert/strict'
import { createControls } from './controls.js'
import { openSettings } from './settings.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, v),
  }
}

function fakeClock() {
  let time = 0
  let nextId = 1
  const timers = new Map()
  return {
    now: () => time,
    setTimeout(fn, ms) {
      const id = nextId++
      timers.set(id, { fn, at: time + ms })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    advance(ms) {
      const end = time + ms
      while (true) {
        let earliest = null
        for (const [id, entry] of timers) {
          if (entry.at <= end && (!earliest || entry.at < earliest.at)) earliest = { id, ...entry }
        }
        if (!earliest) break
        timers.delete(earliest.id)
        time = earliest.at
        earliest.fn()
      }
      time = end
    },
  }
}

function fakeMidi() {
  const inputs = new Map()
  const outputs = new Map()
  let calls = 0
  const access = {
    inputs,
    outputs,
    sysexEnabled: true,
    onstatechange: null,
  }
  const navigator = {
    async requestMIDIAccess() {
      calls += 1
      return access
    },
  }
  function addInput(id, name = id) {
    const port = {
      id,
      name,
      state: 'connected',
      connection: 'closed',
      onmidimessage: null,
      close: async () => { port.connection = 'closed' },
      send(bytes) { port.onmidimessage?.({ data: new Uint8Array(bytes) }) },
    }
    inputs.set(id, port)
    access.onstatechange?.({ port })
    return port
  }
  function addOutput(id, name = id) {
    const sent = []
    const port = {
      id,
      name,
      state: 'connected',
      connection: 'closed',
      sent,
      close: async () => { port.connection = 'closed' },
      send(bytes) { sent.push(Array.from(bytes)) },
    }
    outputs.set(id, port)
    access.onstatechange?.({ port })
    return port
  }
  function disconnect(port) {
    port.state = 'disconnected'
    access.onstatechange?.({ port })
  }
  function reconnect(port) {
    port.state = 'connected'
    access.onstatechange?.({ port })
  }
  return { navigator, addInput, addOutput, disconnect, reconnect, calls: () => calls }
}

function fakeApp() {
  const state = {
    masterGain: 0.75,
    masterMeter: 0,
    playing: false,
    loop: false,
    record: false,
    marker: 0,
    bpm: 120,
    tracks: [
      { id: 1, name: 'Drums', gain: 0.5, pan: 0.5, mute: false, solo: false, arm: false, select: true, meter: 0 },
      { id: 2, name: 'Bass', gain: 0.75, pan: 0.25, mute: false, solo: false, arm: false, select: false, meter: 0 },
    ],
  }
  const undoStack = []
  let open = null
  const ops = []
  const snapshot = () => {
    const lines = [
      `M\t${state.masterGain}\t${state.playing ? 1 : 0}\t${state.loop ? 1 : 0}\t${state.record ? 1 : 0}\t${state.marker}\t${state.bpm}\t${state.masterMeter}`,
    ]
    for (const t of state.tracks) {
      lines.push(`T\t${t.id}\t${t.gain}\t${t.pan}\t${t.mute ? 1 : 0}\t${t.solo ? 1 : 0}\t${t.arm ? 1 : 0}\t${t.select ? 1 : 0}\t${t.meter}\t${t.name}`)
    }
    return lines.join('\n')
  }
  const clone = () => JSON.parse(JSON.stringify(state))
  const gesture = (op, kind, trackId, value) => {
    ops.push({ op, kind, trackId, value })
    if (op === 0) {
      open = clone()
      return true
    }
    if (op === 1) {
      if (kind === 0) { state.masterGain = value; return true }
      const t = state.tracks.find((x) => x.id === trackId)
      if (!t) return false
      if (kind === 1) t.gain = value
      if (kind === 2) t.pan = value
      return true
    }
    if (op === 2) {
      if (open && JSON.stringify(open) !== JSON.stringify(state)) undoStack.push(open)
      open = null
      return true
    }
    if (op === 3) {
      if (kind === 4) { state.playing = !state.playing; return true }
      if (kind === 6) { state.loop = !state.loop; return true }
      const t = state.tracks.find((x) => x.id === trackId)
      if (!t) return false
      if (kind === 0) t.mute = !t.mute
      if (kind === 1) t.solo = !t.solo
      if (kind === 2) t.arm = !t.arm
      if (kind === 3) { for (const x of state.tracks) x.select = x.id === trackId }
      return true
    }
    return false
  }
  return { state, ops, undoStack, snapshot, gesture }
}

test('MIDI is requested only when connecting', async () => {
  const midi = fakeMidi()
  const app = fakeApp()
  const settings = openSettings(() => memoryStorage())
  const controls = createControls({ settings, readSnapshot: app.snapshot, gesture: app.gesture, navigator: midi.navigator, clock: fakeClock() })
  assert.equal(midi.calls(), 0)
  controls.refresh()
  assert.equal(midi.calls(), 0)
  await controls.connect()
  assert.equal(midi.calls(), 1)
  controls.close()
})

test('learn binds on first move without changing value, and sweep is one undo step', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const app = fakeApp()
  const clock = fakeClock()
  const store = memoryStorage()
  const settings = openSettings(() => store)
  const reports = []
  const controls = createControls({
    settings,
    readSnapshot: app.snapshot,
    gesture: app.gesture,
    report: (s, t) => reports.push({ s, t }),
    navigator: midi.navigator,
    clock,
  })

  await controls.learn('track.id.1.gain')
  assert.equal(reports.at(-1).s, 3)

  // First move binds CC 7 and leaves gain untouched.
  knob.send([0xb0, 7, 10])
  assert.equal(app.state.tracks[0].gain, 0.5)
  assert.equal(app.ops.length, 0)
  assert.equal(controls.assignments().length, 1)
  assert.equal(reports.at(-1).s, 1)
  assert.ok(store.getItem('bloodline-settings').includes('track.id.1.gain'))

  // Sweep crosses the current value (0.5 ~= 64) and moves up to 100 in one undo step.
  knob.send([0xb0, 7, 64])
  clock.advance(20)
  knob.send([0xb0, 7, 80])
  clock.advance(20)
  knob.send([0xb0, 7, 100])
  clock.advance(500)
  assert.ok(Math.abs(app.state.tracks[0].gain - 100 / 127) < 0.001)
  assert.equal(app.undoStack.length, 1)
  assert.equal(app.undoStack[0].tracks[0].gain, 0.5)

  // Removing assignment clears it from settings.
  await controls.remove(0)
  assert.equal(controls.assignments().length, 0)
  controls.close()
})

test('deleted track is handled safely without throwing or changing other tracks', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const app = fakeApp()
  const settings = openSettings(() => memoryStorage())
  const controls = createControls({ settings, readSnapshot: app.snapshot, gesture: app.gesture, navigator: midi.navigator, clock: fakeClock() })

  await controls.learn('track.id.2.gain')
  knob.send([0xb0, 8, 64])
  assert.equal(controls.assignments().length, 1)

  app.state.tracks = app.state.tracks.filter((t) => t.id !== 2)
  controls.sync()
  knob.send([0xb0, 8, 127])
  assert.equal(app.state.tracks.length, 1)
  assert.equal(app.state.tracks[0].gain, 0.5)
  controls.close()
})

test('a knob turns a macro, which has its own name, until it is deleted', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const turned = []
  const reports = []
  let macros = '\nK\t2\t3\t0.5\tFilter sweep'
  const app = fakeApp()
  const controls = createControls({
    settings: openSettings(() => memoryStorage()), readSnapshot: () => app.snapshot() + macros,
    gesture: (...args) => { turned.push(args); return true }, navigator: midi.navigator, clock: fakeClock(),
    report: (state, text) => reports.push(text),
  })
  await controls.learn('track.id.2.macro.3')
  knob.send([0xb0, 8, 64])
  knob.send([0xb0, 8, 127])
  assert.deepEqual(turned.filter(([op]) => op === 1).at(-1), [1, 6, 2, 1])
  assert.match(reports.join(), /Bass Filter sweep/)
  macros = ''
  controls.sync()
  turned.length = 0
  knob.send([0xb0, 8, 10])
  assert.equal(turned.filter(([op]) => op === 1).length, 0)
  controls.close()
})

test('Mackie desk pairing sends feedback on app changes and survives unplug/replug', async () => {
  const midi = fakeMidi()
  const inPort = midi.addInput('m-in', 'Desk In')
  const outPort = midi.addOutput('m-out', 'Desk Out')
  const app = fakeApp()
  const clock = fakeClock()
  const reports = []
  const settings = openSettings(() => memoryStorage())
  const controls = createControls({
    settings,
    readSnapshot: app.snapshot,
    gesture: app.gesture,
    report: (s, t) => reports.push({ s, t }),
    navigator: midi.navigator,
    clock,
  })

  await controls.connect()
  await controls.pair(1, 1)
  clock.advance(500)
  assert.ok(outPort.sent.length > 0)
  outPort.sent.length = 0

  // Moving mute in the app lights the Mackie mute lamp for strip 1 (note 0x10).
  app.state.tracks[0].mute = true
  controls.sync()
  clock.advance(500)
  assert.ok(outPort.sent.some((msg) => msg[0] === 0x90 && msg[1] === 0x10 && msg[2] === 127))

  // Unplug and plug back in; feedback resumes cleanly.
  midi.disconnect(inPort)
  midi.disconnect(outPort)
  assert.ok(reports.at(-1).t.includes('P0 0'))

  outPort.sent.length = 0
  midi.reconnect(inPort)
  midi.reconnect(outPort)
  clock.advance(500)
  assert.ok(reports.at(-1).t.includes('P1 1'))
  assert.ok(outPort.sent.some((msg) => msg[0] === 0x90 && msg[1] === 0x10 && msg[2] === 127))
  controls.close()
})
