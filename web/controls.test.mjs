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

test('a sweep is one undo step although time goes on while the app takes each turn', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const app = fakeApp()
  const clock = fakeClock()
  const gesture = (...args) => {
    clock.advance(0.3)
    return app.gesture(...args)
  }
  const controls = createControls({ settings: openSettings(memoryStorage), readSnapshot: app.snapshot, gesture, navigator: midi.navigator, clock })
  await controls.learn('track.id.1.gain')
  for (let value = 60; value < 100; value++) knob.send([0xb0, 7, value])
  clock.advance(500)
  assert.equal(app.undoStack.length, 1)
  assert.equal(app.undoStack[0].tracks[0].gain, 0.5)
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

test('a pad goes to a position of macros, which has its own name, until it is deleted', async () => {
  const midi = fakeMidi()
  const box = midi.addInput('p1', 'Pads')
  const pressed = []
  const reports = []
  let names = '\nP\t2\t3\tDark\nP\t0\t1\tWide'
  const app = fakeApp()
  const controls = createControls({
    settings: openSettings(() => memoryStorage()), readSnapshot: () => app.snapshot() + names,
    gesture: (...args) => { pressed.push(args); return true }, navigator: midi.navigator, clock: fakeClock(),
    report: (state, text) => reports.push(text),
  })
  await controls.learn('pad.position.2.3')
  box.send([0x90, 36, 100])
  box.send([0x80, 36, 0])
  pressed.length = 0
  box.send([0x90, 36, 100])
  box.send([0x80, 36, 0])
  assert.deepEqual(pressed, [[4, 18, 2, 3]])
  assert.match(reports.at(-1), /Bass Dark/)
  names = ''
  controls.sync()
  controls.refresh()
  assert.match(reports.at(-1), /Bass deleted position/)
  controls.close()
})

test('a knob moves the crossfader in one step, only while a track is on a side', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const turned = []
  const reports = []
  let side = '\nX\t0.5'
  const app = fakeApp()
  const clock = fakeClock()
  const controls = createControls({
    settings: openSettings(() => memoryStorage()), readSnapshot: () => app.snapshot() + side,
    gesture: (...args) => {
      turned.push(args)
      if (args[0] === 1) side = `\nX\t${args[3]}`
      return true
    }, navigator: midi.navigator, clock,
    report: (state, text) => reports.push(text),
  })
  await controls.learn('crossfader')
  knob.send([0xb0, 8, 64])
  knob.send([0xb0, 8, 100])
  knob.send([0xb0, 8, 127])
  clock.advance(500)
  assert.ok(turned.every(([, kind]) => kind === 32))
  assert.equal(turned.map(([op]) => op).join(''), '0112')
  assert.equal(turned[2][3], 1)
  assert.match(reports.join(), /ACrossfader \(CC 8, ch 1\)/)
  side = ''
  controls.sync()
  turned.length = 0
  knob.send([0xb0, 8, 10])
  assert.deepEqual(turned, [])
  controls.close()
})

test('a knob moves a linked fader in one step, until that is deleted', async () => {
  const midi = fakeMidi()
  const knob = midi.addInput('k1', 'Knobs')
  const turned = []
  const reports = []
  let line = '\nL\t7\t0.5\tVoices'
  const app = fakeApp()
  const clock = fakeClock()
  const controls = createControls({
    settings: openSettings(() => memoryStorage()), readSnapshot: () => app.snapshot() + line,
    gesture: (...args) => {
      turned.push(args)
      if (args[0] === 1) line = `\nL\t7\t${args[3]}\tVoices`
      return true
    }, navigator: midi.navigator, clock,
    report: (state, text) => reports.push(text),
  })
  await controls.learn('link.id.7')
  for (const value of [64, 127]) knob.send([0xb0, 8, value])
  clock.advance(500)
  assert.ok(turned.every(([, kind, id]) => kind === 33 && id === 7))
  assert.deepEqual([turned.map(([op]) => op).join(''), turned[1][3]], ['012', 1])
  assert.match(reports.join(), /AVoices \(CC 8, ch 1\)/)
  line = ''
  controls.sync()
  turned.length = 0
  knob.send([0xb0, 8, 10])
  assert.deepEqual(turned, [])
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

/** A launcher of three rows and four tracks, and what is asked of it. */
function launcher(saved) {
  const midi = fakeMidi()
  const storage = memoryStorage()
  const settings = openSettings(() => storage)
  if (saved) settings.set('controllers', saved)
  const asked = []
  const reports = []
  const clock = fakeClock()
  const grid = ['1310', '0000', '2001']
  const controls = createControls({
    settings, clock, navigator: midi.navigator,
    readSnapshot: () => `M\t0.5\t0\t0\t0\t0\t120\t0\nG\t0\t${grid.join(',')}`,
    gesture: (...args) => asked.push(args),
    report: (state, text) => reports.push([state, text]),
  })
  return { midi, settings, asked, reports, clock, grid, controls }
}

test('a box is filled from its two corners, launches on the press alone, and shows its lamps', async () => {
  const { midi, settings, asked, reports, clock, grid, controls } = launcher()
  const pads = midi.addInput('lp', 'Launchpad X LPX MIDI In')
  const lights = midi.addOutput('lpo', 'Launchpad X LPX MIDI Out')
  await controls.learn('pad.fill')
  assert.match(reports.at(-1)[1], /Lthe lowest pad on the left/)
  assert.ok(controls.takes('lp', [0x90, 5, 1]))
  pads.send([0x90, 11, 100])
  pads.send([0x90, 11, 0])
  assert.match(reports.at(-1)[1], /Lthe highest pad on the right/)
  pads.send([0x90, 88, 100])
  assert.equal(reports.at(-1)[0], 1)
  assert.match(reports.at(-1)[1], /A64 pads of Launchpad X LPX MIDI In for cells/)
  assert.deepEqual(asked, [])
  pads.send([0x90, 88, 0])
  // The third row from the top, the fourth pad. It is asked for within the message itself, before anything else.
  pads.send([0x90, 64, 90])
  assert.deepEqual(asked, [[4, 0, 2, 3]])
  // Letting go is told too, for cells that play only while held.
  pads.send([0x80, 64, 0])
  assert.deepEqual(asked.slice(1), [[4, 10, 2, 3]])
  // Notes of other keys still play.
  assert.ok(controls.takes('lp', [0x90, 64, 90]))
  assert.ok(!controls.takes('lp', [0x90, 19, 90]))
  assert.ok(!controls.takes('keys', [0x90, 64, 90]))
  clock.advance(1000)
  const lamp = (number) => lights.sent.filter(([status, n]) => status === 0x90 && n === number).at(-1)[2]
  assert.deepEqual([81, 82, 84, 61, 71].map(lamp), [45, 21, 0, 13, 0])
  grid[0] = '3100'
  controls.sync()
  clock.advance(1000)
  assert.deepEqual([81, 82, 83].map(lamp), [21, 45, 0])
  // Nothing but the settings of the browser changed, and one entry removes them all.
  assert.equal(settings.get('controllers').assignments.length, 64)
  await controls.remove(0)
  assert.equal(settings.get('controllers').assignments.length, 0)
})

test('pads switch the repeating of held keys on and off and change its rate', async () => {
  const { midi, asked, controls } = launcher()
  const pads = midi.addInput('p', 'Pads')
  for (const [name, number] of [['repeat', 20], ['slower', 21], ['faster', 22]]) {
    await controls.learn(`pad.${name}`)
    pads.send([0x90, number, 100])
    pads.send([0x90, number, 0])
  }
  asked.length = 0
  for (const number of [20, 21, 22]) pads.send([0x90, number, 100])
  assert.deepEqual(asked, [[4, 11, 0, 0], [4, 12, 0, 0], [4, 13, 0, 0]])
})

test('a pad throws for as long as it is held', async () => {
  const { midi, asked, controls } = launcher()
  const pads = midi.addInput('p', 'Pads')
  await controls.learn('pad.throw')
  pads.send([0x90, 20, 100])
  pads.send([0x90, 20, 0])
  asked.length = 0
  pads.send([0x90, 20, 100])
  assert.deepEqual(asked, [[4, 15, 0, 0]])
  pads.send([0x90, 20, 0])
  assert.deepEqual(asked.slice(1), [[4, 16, 0, 0]])
})

test('what was kept for a box is used once it is connected, but not over what was assigned to it since', async () => {
  const { midi, settings, asked, reports, controls } = launcher()
  const kept = (number, parameter) => ({ input: 'Pads', channel: 0, type: 'note', number, parameter, mode: 'button' })
  const knobs = { list: [], here: false, macros: false }
  controls.bring({ assignments: [kept(36, 'pad.halt'), kept(37, 'pad.play'), { ...kept(3, 'pad.loop'), input: 'Game controller' }], surfaces: [], knobs })
  assert.match(reports.at(-1)[1], /AStop \(Note 36, ch 1 of Pads, once it is connected\)/)
  // A game controller needs no port to be found.
  assert.equal(settings.get('controllers').assignments[2].input, 'gamepad')
  await controls.connect()
  await controls.learn('pad.record')
  const pads = midi.addInput('p', 'Pads')
  pads.send([0x90, 36, 100])
  await new Promise((resolve) => setTimeout(resolve))
  assert.deepEqual(settings.get('controllers').assignments.filter(({ input }) => input === 'p').map(({ number, parameter }) => [number, parameter]), [[37, 'pad.play'], [36, 'pad.record']])
  asked.length = 0
  for (const number of [36, 37]) pads.send([0x90, number, 100])
  assert.deepEqual(asked, [[3, 7, 0, 0], [3, 4, 0, 0]])
  controls.close()
})

test('two boxes keep their own pads, also after one was unplugged', async () => {
  const pad = (input, number, parameter) => ({ input, channel: 0, type: 'note', number, parameter, mode: 'button' })
  const { midi, asked, clock, controls } = launcher({ assignments: [pad('a', 36, 'pad.cell.0.0'), pad('b', 36, 'pad.row.1'), pad('b', 37, 'pad.halt')], surfaces: [] })
  const a = midi.addInput('a', 'Pads')
  const b = midi.addInput('b', 'Pads')
  const first = midi.addOutput('ao', 'Pads')
  const second = midi.addOutput('bo', 'Pads')
  await controls.connect()
  clock.advance(100)
  assert.deepEqual(first.sent, [[0x90, 36, 1]])
  assert.deepEqual(second.sent, [[0x90, 36, 0], [0x90, 37, 1]])
  a.send([0x90, 36, 1])
  b.send([0x90, 36, 1])
  b.send([0x90, 37, 1])
  assert.deepEqual(asked, [[4, 0, 0, 0], [4, 1, 1, 0], [3, 5, 0, 0]])
  midi.disconnect(b)
  midi.reconnect(b)
  b.send([0x90, 36, 1])
  assert.deepEqual(asked.at(-1), [4, 1, 1, 0])
  clock.advance(100)
  assert.ok(second.sent.length > 2)
})

test('two pads of no known box ask again and assign nothing', async () => {
  const { midi, reports, controls } = launcher()
  const box = midi.addInput('x', 'Box')
  await controls.learn('pad.fill')
  box.send([0x90, 40, 100])
  box.send([0x90, 43, 100])
  assert.match(reports.at(-1)[1], /EThese two pads/)
  assert.deepEqual(controls.assignments(), [])
  // The other corner first is fine.
  box.send([0x90, 51, 100])
  box.send([0x90, 36, 100])
  assert.equal(controls.assignments().length, 16)
  assert.equal(controls.assignments().find((a) => a.number === 48).parameter, 'pad.cell.0.0')
})

test('teach an unfamiliar eight by eight box from the corners, including reversed columns', async () => {
  const { midi, settings, asked, reports, controls } = launcher()
  const box = midi.addInput('box')
  await controls.learn('pad.teach')
  for (const [n, place] of [[15, 'bottom left'], [8, 'bottom right'], [92, 'top right'], [99, 'top left']]) {
    assert.ok(reports.at(-1)[1].includes(place))
    box.send([0x90, n, 100])
    box.send([0x80, n, 0])
  }
  assert.equal(controls.assignments().length, 64)
  assert.equal(settings.get('controllers').assignments.length, 64)
  assert.match(reports.at(-1)[1], /^D$/m)
  box.send([0x90, 73, 100])
  assert.deepEqual(asked, [[4, 0, 2, 2]])
})

test('saved pads wait for permission and hot-plug, restore playing and recording lamps and go dark immediately', async () => {
  const binding = input => ({ input, channel: 0, type: 'note', number: 11, parameter: 'pad.cell.0.0', mode: 'button' })
  const { midi, clock, controls, grid } = launcher({ assignments: [binding('a'), binding('b')] })
  midi.navigator.permissions = { query: async () => ({ state: 'denied' }) }
  assert.equal(await controls.resume(), false)
  assert.equal(midi.calls(), 0)
  midi.navigator.permissions.query = async () => ({ state: 'granted' })
  assert.equal(await controls.resume(), true)
  grid[0] = '3'
  const a = midi.addInput('a', 'Launchpad X')
  const first = midi.addOutput('1', 'Launchpad X')
  midi.addInput('b', 'Launchpad X')
  const second = midi.addOutput('2', 'Launchpad X')
  clock.advance(20)
  assert.deepEqual(first.sent, [[0x90, 11, 21]])
  midi.disconnect(a)
  midi.disconnect(first)
  midi.reconnect(first)
  midi.reconnect(a)
  clock.advance(20)
  assert.deepEqual(first.sent.at(-1), [0x90, 11, 21])
  assert.deepEqual(second.sent, [[0x90, 11, 21]])
  grid[0] = '4'
  controls.sync()
  clock.advance(20)
  assert.deepEqual(second.sent.at(-1), [0x90, 11, 5])
  controls.dark()
  assert.equal(first.sent.at(-1)[2], 0)
  controls.sync()
  controls.close()
  clock.advance(20)
  assert.equal(second.sent.at(-1)[2], 0)
})

test('controller activity follows the latest value on the right port and undo restores the binding', async () => {
  const midi = fakeMidi()
  midi.addInput('first', 'Same name')
  const knob = midi.addInput('second', 'Same name')
  const app = fakeApp()
  const clock = fakeClock()
  const events = []
  const controls = createControls({
    navigator: midi.navigator, readSnapshot: app.snapshot, gesture: app.gesture, clock,
    activity: (row, text) => events.push([row, text]),
  })
  await controls.learn('track.id.1.gain')
  knob.send([0xb0, 3, 62])
  knob.send([0xb0, 3, 64])
  clock.advance(45)
  assert.deepEqual(events, [[1, 'Knob 3: 64']])
  clock.advance(500)
  assert.deepEqual(events.at(-1), [1, ''])
  const before = controls.assignments()
  await controls.remove(0)
  assert.equal(controls.assignments().length, 0)
  await controls.undoRemove()
  assert.deepEqual(controls.assignments(), before)
  controls.close()
})
