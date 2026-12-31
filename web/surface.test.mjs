import assert from 'node:assert/strict'
import test from 'node:test'
import { connectControllers } from './controllers.js'
import { bankStep, createStandInSurface, findSurfacePairs, nextVpotMode, visibleTracks, vpotKey } from './surface.js'

function fakeClock() {
  let now = 0
  let nextId = 1
  const timers = new Map()
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = nextId++
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    advance(ms) {
      const end = now + ms
      while (true) {
        let pick = null
        for (const [id, entry] of timers) {
          if (entry.at <= end && (!pick || entry.at < pick.entry.at)) pick = { id, entry }
        }
        if (!pick) break
        timers.delete(pick.id)
        now = pick.entry.at
        pick.entry.fn()
      }
      now = end
    },
  }
}

function makeProgram(trackCount = 20, { hidden = [], sends = 2 } = {}) {
  const hiddenSet = new Set(hidden)
  const values = new Map([['tracks', trackCount], ['sends', sends], ['master.gain', 0.5]])
  for (let i = 0; i < trackCount; i++) {
    values.set(`track.${i}.name`, `Trk ${i + 1}`)
    values.set(`track.${i}.gain`, (i + 1) / (trackCount + 1))
    values.set(`track.${i}.pan`, 0.5)
    values.set(`track.${i}.meter`, 0.25)
    values.set(`track.${i}.hidden`, hiddenSet.has(i))
    for (let s = 0; s < sends; s++) values.set(`track.${i}.send.${s}.gain`, 0.2)
  }
  const listeners = new Set()
  const calls = []
  return {
    values,
    calls,
    get: (key) => values.get(key),
    begin: (key) => calls.push(['begin', key]),
    set(key, value) {
      calls.push(['set', key, value])
      values.set(key, value)
    },
    commit: (key) => calls.push(['commit', key]),
    press: (key, delta) => calls.push(delta === undefined ? ['press', key] : ['press', key, delta]),
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    change(key, value) {
      if (key !== undefined) values.set(key, value)
      for (const fn of listeners) fn()
    },
  }
}

function fakeNavigator(desks) {
  const inputs = new Map(desks.map((d) => [d.input.id, d.input]))
  const outputs = new Map(desks.map((d) => [d.output.id, d.output]))
  return {
    requestMIDIAccess: async () => ({ inputs, outputs, sysexEnabled: true, onstatechange: null }),
  }
}

test('finds Mackie Control compatible ports by name and pairs two identical desks in order', () => {
  const inputs = [
    { id: 'i-keys', name: 'USB MIDI Keyboard', state: 'connected' },
    { id: 'i-mcu-1', name: 'X-Touch MIDI In', state: 'connected' },
    { id: 'i-mcu-2', name: 'X-Touch MIDI In', state: 'connected' },
    { id: 'i-dead', name: 'Mackie Control', state: 'disconnected' },
  ]
  const outputs = [
    { id: 'o-synth', name: 'Desktop Synth Out', state: 'connected' },
    { id: 'o-mcu-1', name: 'X-Touch MIDI Out', state: 'connected' },
    { id: 'o-mcu-2', name: 'X-Touch MIDI Out', state: 'connected' },
  ]
  assert.deepEqual(findSurfacePairs(inputs, outputs), [
    { input: 'i-mcu-1', output: 'o-mcu-1', name: 'X-Touch MIDI In' },
    { input: 'i-mcu-2', output: 'o-mcu-2', name: 'X-Touch MIDI In' },
  ])
  assert.equal(bankStep(1), 8)
  assert.equal(bankStep(2), 16)
  assert.equal(vpotKey('track.2.', 'pan'), 'track.2.pan')
  assert.equal(vpotKey('track.2.', 'send.1'), 'track.2.send.1.gain')
  assert.equal(nextVpotMode('pan', 2), 'send.0')
  assert.equal(nextVpotMode('send.0', 2), 'send.1')
  assert.equal(nextVpotMode('send.1', 2), 'pan')
})

test('a fader moves on each side while a touched fader stays untouched by song updates', async () => {
  const desk = createStandInSurface()
  const program = makeProgram(8)
  const clock = fakeClock()
  const ctrl = await connectControllers(program, {
    navigator: fakeNavigator([desk]),
    surfaces: [{ input: desk.input.id, output: desk.output.id }],
    clock,
  })
  clock.advance(200)
  // Song -> motor faders
  assert.ok(Math.abs(desk.faders[0] - program.get('track.0.gain')) < 0.001)
  assert.equal(desk.names[0].trim(), 'Trk 1')

  // Touch strip 1, move it, and push song updates to strips 0 and 1.
  desk.touch(1, true)
  desk.moveFader(1, 0.75)
  assert.ok(Math.abs(program.get('track.1.gain') - 0.75) < 0.001)
  desk.sent.length = 0
  program.change('track.0.gain', 0.9)
  program.change('track.1.gain', 0.1)
  clock.advance(200)
  assert.ok(Math.abs(desk.faders[0] - 0.9) < 0.001)
  assert.equal(desk.sent.some(([status]) => status === 0xe1), false)
  desk.touch(1, false)
  clock.advance(200)
  assert.ok(Math.abs(desk.faders[1] - 0.1) < 0.001)
  ctrl.close()
})

test('hidden tracks are skipped and V-pot switches between pan and sends', async () => {
  const desk = createStandInSurface()
  const program = makeProgram(10, { hidden: [1, 3], sends: 2 })
  const clock = fakeClock()
  const ctrl = await connectControllers(program, {
    navigator: fakeNavigator([desk]),
    surfaces: [{ input: desk.input.id, output: desk.output.id }],
    clock,
  })
  clock.advance(200)
  assert.deepEqual(visibleTracks(program), [0, 2, 4, 5, 6, 7, 8, 9])
  assert.equal(desk.names[1].trim(), 'Trk 3')
  assert.equal(desk.names[2].trim(), 'Trk 5')

  // Pan mode by default
  desk.turnVpot(0, 10)
  assert.ok(program.calls.some(([op, key]) => op === 'set' && key === 'track.0.pan'))
  // Switch to Send 1, then Send 2, then back to Pan
  desk.sendMode()
  clock.advance(200)
  assert.equal(desk.lamps.get(0x29), true)
  desk.turnVpot(0, 10)
  assert.ok(program.calls.some(([op, key]) => op === 'set' && key === 'track.0.send.0.gain'))
  desk.sendMode()
  desk.turnVpot(0, 10)
  assert.ok(program.calls.some(([op, key]) => op === 'set' && key === 'track.0.send.1.gain'))
  desk.panMode()
  clock.advance(200)
  assert.equal(desk.lamps.get(0x28), true)
  assert.equal(desk.lamps.get(0x29), false)
  ctrl.close()
})

test('two desks side by side act as 16 faders and bank together by 16', async () => {
  const left = createStandInSurface({ id: 'left', name: 'X-Touch Left' })
  const right = createStandInSurface({ id: 'right', name: 'X-Touch Right' })
  const program = makeProgram(24)
  const clock = fakeClock()
  const ctrl = await connectControllers(program, {
    navigator: fakeNavigator([left, right]),
    surfaces: [
      { input: left.input.id, output: left.output.id, offset: 0, step: 16 },
      { input: right.input.id, output: right.output.id, offset: 8, step: 16 },
    ],
    clock,
  })
  clock.advance(200)
  assert.equal(left.names[0].trim(), 'Trk 1')
  assert.equal(right.names[0].trim(), 'Trk 9')

  left.bankRight()
  right.bankRight()
  clock.advance(200)
  assert.equal(left.names[0].trim(), 'Trk 17')
  assert.equal(right.names[0].trim(), '')
  ctrl.close()
})

test('a busy mix stays within the MIDI cable rate in one second', async () => {
  const desk = createStandInSurface()
  const program = makeProgram(8)
  const clock = fakeClock()
  const ctrl = await connectControllers(program, {
    navigator: fakeNavigator([desk]),
    surfaces: [{ input: desk.input.id, output: desk.output.id }],
    clock,
  })
  clock.advance(500)
  desk.sent.length = 0
  for (let i = 0; i < 1000; i++) {
    program.values.set(`track.${i % 8}.gain`, (i % 100) / 100)
    program.change()
    clock.advance(1)
  }
  clock.advance(200)
  const bytes = desk.sent.reduce((sum, msg) => sum + msg.length, 0)
  assert.ok(bytes <= 3125 * 1.25, `Expected rate-limited MIDI traffic under cable speed, got ${bytes} bytes in 1.2s`)
  ctrl.close()
})
