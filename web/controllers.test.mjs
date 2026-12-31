import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectControllers } from './controllers.js'

// Web MIDI ports and a clock that can advance one message at a time.
function fixture(count = 10) {
  let time = 0
  const timers = new Map()
  const clock = {
    now: () => time,
    setTimeout(fn, delay) {
      timers.set(fn, time + delay)
      return fn
    },
    clearTimeout: (fn) => timers.delete(fn),
  }
  function advance(ms) {
    const end = time + ms
    while (timers.size) {
      const [fn, at] = [...timers].sort((a, b) => a[1] - b[1])[0]
      if (at > end) break
      time = at
      timers.delete(fn)
      fn()
    }
    time = end
  }

  const input = { id: 'in', state: 'connected' }
  const sent = []
  const output = { id: 'out', state: 'connected', send: (data) => sent.push([...data]) }
  const access = { inputs: new Map([[input.id, input]]), outputs: new Map([[output.id, output]]) }
  const navigator = { requestMIDIAccess: async () => access }
  const send = (...bytes) => input.onmidimessage({ data: Uint8Array.from(bytes) })

  const calls = []
  const listeners = new Set()
  const values = new Map([['tracks', count], ['master.gain', 0.5]])
  for (let i = 0; i < count; i++) {
    values.set(`track.${i}.gain`, 0.5)
    values.set(`track.${i}.pan`, 0.5)
    values.set(`track.${i}.meter`, 0)
    values.set(`track.${i}.name`, `Track ${i + 1}`)
    for (const key of ['mute', 'solo', 'arm', 'select']) values.set(`track.${i}.${key}`, false)
  }
  function change(key, value) {
    values.set(key, value)
    for (const notify of listeners) notify()
  }
  const program = {
    get: (key) => values.get(key),
    set(key, value) {
      calls.push(['set', key, value])
      change(key, value)
    },
    begin: (key) => calls.push(['begin', key]),
    commit: (key) => calls.push(['commit', key]),
    press: (...args) => calls.push(['press', ...args]),
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return { program, navigator, access, clock, input, output, sent, calls, advance, change, send }
}

const gain = 'track.0.gain'
const pan = 'track.0.pan'

async function knobs(assignments) {
  const f = fixture()
  const controls = await connectControllers(f.program, { navigator: f.navigator, assignments })
  return { ...f, ...controls }
}

test('a learned knob picks up the latest value, including after an edit in the app', async () => {
  const { learn, send, calls, change, program, assignments } = await knobs()
  learn(gain)
  learn(pan)
  send(0xf8)
  send(0xb3, 7, 10)
  send(0xb0, 7, 64)
  send(0xb3, 7, 60)
  assert.deepEqual(calls, [])
  assert.deepEqual(assignments(), [{ input: 'in', channel: 3, type: 'cc', number: 7, parameter: pan, mode: 'absolute' }])
  send(0xb3, 7, 65)
  assert.deepEqual(calls, [['begin', pan], ['set', pan, 65 / 127], ['commit', pan]])
  send(0xb3, 7, 100)
  assert.equal(program.get(pan), 100 / 127)
  change(pan, 0.25)
  send(0xb3, 7, 80)
  assert.equal(program.get(pan), 0.25)
  send(0xb3, 7, 31)
  assert.equal(program.get(pan), 31 / 127)
})

test('assignments round trip through JSON without retaining pickup or sharing state', async () => {
  const first = await knobs()
  first.learn(gain)
  first.send(0xb0, 1, 20)
  const saved = JSON.parse(JSON.stringify(first.assignments()))
  first.close()
  const restored = await knobs(saved)
  saved[0].parameter = pan
  restored.assignments()[0].number = 2
  restored.send(0xb0, 1, 90)
  assert.deepEqual(restored.calls, [])
  restored.send(0xb0, 1, 64)
  assert.equal(restored.program.get(gain), 64 / 127)
})

test('endless encoders preserve step counts and clamp at the ends', async () => {
  for (const [mode, up, down] of [
    ['twos-complement', 3, 126],
    ['binary-offset', 67, 62],
    ['signed-bit', 3, 66],
    ['signed-bit-inverted', 67, 2],
  ]) {
    const { learn, send, program, change, calls } = await knobs()
    learn(pan, mode)
    send(0xbf, 16, up)
    assert.deepEqual(calls, [])
    send(0xbf, 16, up)
    assert.equal(program.get(pan), 0.5 + 3 / 127)
    send(0xbf, 16, down)
    assert.equal(program.get(pan), 0.5 + 1 / 127)
    change(pan, 0.999)
    send(0xbf, 16, up)
    assert.equal(program.get(pan), 1)
    change(pan, 0.001)
    send(0xbf, 16, down)
    assert.equal(program.get(pan), 0)
  }
})

test('buttons toggle on press, with note and CC numbers kept separate', async () => {
  const { learn, send, change, program, calls } = await knobs()
  const mute = 'track.0.mute'
  change(mute, false)
  learn(mute)
  send(0x80, 60, 64)
  send(0x90, 60, 1)
  send(0x90, 60, 0)
  learn(gain, 'button')
  send(0xb0, 60, 127)
  send(0xb0, 60, 0)
  assert.deepEqual(calls, [])
  send(0x90, 60, 80)
  send(0x90, 60, 90)
  send(0x80, 60, 50)
  assert.equal(program.get(mute), true)
  send(0x90, 60, 2)
  assert.equal(program.get(mute), false)
  send(0xb0, 60, 64)
  send(0xb0, 60, 127)
  send(0xb0, 60, 63)
  assert.equal(program.get(gain), 0)
  send(0xb0, 60, 64)
  assert.equal(program.get(gain), 1)
})

test('a 14-bit pair waits for the fine byte, then accepts fine-only steps', async () => {
  const { learn, send, calls, assignments, program } = await knobs()
  learn(gain, 'absolute14')
  send(0xb2, 7, 63)
  send(0xb2, 39, 127)
  send(0xb2, 7, 64)
  send(0xb1, 39, 10)
  assert.deepEqual(calls, [])
  send(0xb2, 39, 1)
  assert.equal(program.get(gain), 8193 / 16383)
  send(0xb2, 39, 2)
  assert.equal(program.get(gain), 8194 / 16383)
  learn(pan)
  send(0xb2, 39, 30)
  assert.deepEqual(assignments().map(a => a.parameter), [pan])
  send(0xb2, 7, 100)
  send(0xb2, 39, 65)
  assert.equal(program.get(gain), 8194 / 16383)
  assert.equal(program.get(pan), 65 / 127)
})

async function surface(t) {
  const f = fixture()
  const { program, navigator, clock } = f
  const controllers = await connectControllers(program, {
    navigator, clock, surfaces: [{ input: 'in', output: 'out' }],
  })
  t.after(() => controllers.close())
  f.advance(500)
  f.initial = f.sent.splice(0)
  return f
}

test('strip and transport buttons fire once per press and their lamps follow the program', async (t) => {
  const { send, calls, change, sent, advance } = await surface(t)
  for (const [note, key] of [
    [0x00, 'track.0.arm'], [0x0b, 'track.3.solo'], [0x12, 'track.2.mute'], [0x1f, 'track.7.select'],
    [0x56, 'loop'], [0x5b, 'rewind'], [0x5c, 'forward'], [0x5d, 'stop'], [0x5e, 'play'], [0x5f, 'record'],
  ]) {
    send(0x90, note, 127)
    send(0x90, note, 0)
    assert.deepEqual(calls.splice(0), [['press', key]])
    change(key, true)
    advance(20)
    change(key, false)
    advance(20)
    assert.deepEqual(sent.splice(0), [[0x90, note, 127], [0x90, note, 0]])
  }
})

test('pan and jog decode signed speed, and only a changed pan segment reaches the ring', async (t) => {
  const { send, calls, change, sent, advance } = await surface(t)
  send(0xb0, 0x17, 0x43)
  send(0xb0, 0x3c, 0x02)
  send(0xb0, 0x3c, 0x46)
  assert.deepEqual(calls, [
    ['begin', 'track.7.pan'], ['set', 'track.7.pan', 0.5 - 3 / 127], ['commit', 'track.7.pan'],
    ['press', 'jog', 2], ['press', 'jog', -6],
  ])
  advance(20)
  assert.deepEqual(sent, [])
  change('track.7.pan', 1)
  advance(20)
  assert.deepEqual(sent, [[0xb0, 0x37, 0x1b]])
})

test('the LCD uses seven safe bytes per name and meters address the right strip', async (t) => {
  const { initial, change, sent, advance } = await surface(t)
  const header = [0xf0, 0, 0, 0x66, 0x14]
  assert.deepEqual(initial.filter((m) => m[5] === 0x21 || m[5] === 0x20), [
    [...header, 0x21, 0, 0xf7],
    ...Array.from({ length: 8 }, (_, i) => [...header, 0x20, i, 5, 0xf7]),
  ])
  change('track.2.name', 'Béll')
  advance(20)
  change('track.5.meter', 1)
  advance(20)
  change('track.5.meter', 0.99)
  advance(20)
  assert.deepEqual(sent, [
    [...header, 0x12, 14, 66, 63, 108, 108, 32, 32, 32, 0xf7],
    [0xd0, 0x5c],
  ])
})

test('touch cancels queued motor moves and groups 14-bit fader edits until release', async (t) => {
  const { send, calls, change, sent, advance } = await surface(t)
  change('play', true)
  change('track.1.gain', 0)
  send(0x90, 0x69, 127)
  send(0xe1, 1, 64)
  send(0xe1, 127, 127)
  change('track.1.gain', 0.25)
  change('master.gain', 1)
  advance(50)
  assert.deepEqual(sent.splice(0), [[0x90, 0x5e, 127], [0xe8, 127, 127]])
  send(0x80, 0x69, 64)
  advance(50)
  assert.deepEqual(sent, [[0xe1, 0, 32]])
  assert.deepEqual(calls, [
    ['begin', 'track.1.gain'], ['set', 'track.1.gain', 8193 / 16383],
    ['set', 'track.1.gain', 1], ['commit', 'track.1.gain'],
  ])
})

test('the master fader has independent touch and ignores its own motor echo', async (t) => {
  const { send, calls, change, sent, advance } = await surface(t)
  send(0x90, 0x70, 127)
  send(0xe8, 2, 32)
  change('master.gain', 0)
  change('track.0.gain', 1)
  advance(20)
  assert.deepEqual(sent.splice(0), [[0xe0, 127, 127]])
  send(0x90, 0x70, 0)
  advance(20)
  assert.deepEqual(sent, [[0xe8, 0, 0]])
  send(0xe8, 0, 0)
  assert.deepEqual(calls, [
    ['begin', 'master.gain'], ['set', 'master.gain', 4098 / 16383], ['commit', 'master.gain'],
  ])
})

test('bank changes wait for release and the last bank clears and ignores unused strips', async (t) => {
  const { send, calls, sent, advance } = await surface(t)
  send(0x90, 0x68, 127)
  send(0x90, 0x2f, 127)
  send(0xe0, 0, 0)
  advance(200)
  assert.deepEqual(sent, [])
  send(0x90, 0x68, 0)
  advance(200)
  assert.deepEqual(sent.find(([status]) => status === 0xe2), [0xe2, 0, 0])
  const nameAt = (offset) => sent.find((m) => m[5] === 0x12 && m[6] === offset)
  assert.deepEqual(nameAt(7), [0xf0, 0, 0, 0x66, 0x14, 0x12, 7, 84, 114, 97, 99, 49, 48, 32, 0xf7]) // Trac10
  assert.deepEqual(nameAt(14), [0xf0, 0, 0, 0x66, 0x14, 0x12, 14, 32, 32, 32, 32, 32, 32, 32, 0xf7])
  send(0x90, 0x2f, 127)
  send(0x90, 0x11, 127)
  send(0x90, 0x12, 127)
  send(0xb0, 0x12, 1)
  send(0xe2, 0, 64)
  send(0x90, 0x2e, 127)
  send(0x90, 0x2e, 127)
  send(0x90, 0x11, 127)
  assert.deepEqual(calls, [
    ['begin', 'track.0.gain'], ['set', 'track.0.gain', 0], ['commit', 'track.0.gain'],
    ['press', 'track.9.mute'], ['press', 'track.1.mute'],
  ])
})

test('removing the last bank while touched cannot move or edit the replacement fader', async (t) => {
  const { send, calls, change, sent, advance } = await surface(t)
  send(0x90, 0x2f, 127)
  advance(200)
  sent.length = 0
  send(0x90, 0x68, 127)
  change('tracks', 8)
  send(0xe0, 1, 1)
  advance(200)
  assert.equal(sent.some(([status]) => status === 0xe0), false)
  send(0x90, 0x68, 0)
  send(0x90, 0x10, 127)
  change('tracks', 0)
  send(0x90, 0x10, 127)
  assert.deepEqual(calls, [
    ['begin', 'track.8.gain'], ['commit', 'track.8.gain'], ['press', 'track.0.mute'],
  ])
})

const pair = { input: 'in', output: 'out' }

test('permission failures leave the app running without any controllers', async () => {
  const { program } = fixture()
  await assert.rejects(connectControllers(program, { navigator: {} }), /unavailable/)
  for (const surfaces of [[], [pair]]) {
    const denied = new DOMException('Denied', 'NotAllowedError')
    const navigator = {
      async requestMIDIAccess(options) {
        assert.deepEqual(options, { sysex: surfaces.length > 0 })
        throw denied
      },
    }
    await assert.rejects(connectControllers(program, { navigator, surfaces }), { cause: denied, message: /permission/ })
  }
})

test('two surfaces bank independently and unplugging one releases its gesture', async () => {
  const { program, navigator, clock, advance, access, input, send, sent, calls, change } = fixture()
  const other = { id: 'second' }
  const messages = []
  const surfaces = [pair, { input: other.id, output: 'other' }]
  const controllers = await connectControllers(program, { navigator, clock, surfaces })
  advance(500)
  access.inputs.set(other.id, other)
  access.outputs.set('other', { send: bytes => messages.push([...bytes]) })
  access.onstatechange()
  advance(500)
  messages.length = sent.length = 0
  send(0x90, 0x2f, 127)
  send(0x90, 0x68, 127)
  other.onmidimessage({ data: [0x90, 0x10, 127] })
  change('track.0.gain', 1)
  input.state = 'disconnected'
  access.onstatechange()
  advance(500)
  assert.deepEqual(calls, [['begin', 'track.8.gain'], ['press', 'track.0.mute'], ['commit', 'track.8.gain']])
  assert.deepEqual(sent, [])
  assert.deepEqual(messages, [[0xe0, 127, 127]])
  assert.equal(input.onmidimessage, null)

  input.state = 'connected'
  access.onstatechange()
  advance(500)
  assert.deepEqual(sent.find(([status]) => status === 0xe0), [0xe0, 127, 127])
  sent.length = 0
  change('track.0.gain', 0)
  controllers.close()
  change('play', true)
  advance(500)
  assert.equal(other.onmidimessage, null)
  assert.deepEqual(sent, [])
  assert.equal(messages.length, 1)
})

test('an output reconnect during touch cannot move that fader', async () => {
  const { program, navigator, clock, advance, access, output, send, sent, change } = fixture()
  const controllers = await connectControllers(program, { navigator, clock, surfaces: [pair] })
  send(0x90, 0x68, 127)
  access.outputs.delete('out')
  access.onstatechange()
  advance(500)
  assert.deepEqual(sent, [])
  change('track.0.gain', 1)
  access.outputs.set('out', output)
  access.onstatechange()
  advance(500)
  assert.ok(sent.length)
  assert.ok(!sent.some(([status]) => status === 0xe0))
  send(0x90, 0x68, 0)
  advance(10)
  assert.deepEqual(sent.at(-1), [0xe0, 127, 127])
  controllers.close()
})

test('1,000 changes in one second stay within the cable speed and leave every strip current', async () => {
  const { program, navigator, clock, advance, output, sent, change } = fixture()
  let ready = 0
  output.send = (bytes) => {
    assert.ok(clock.now() >= ready)
    ready = clock.now() + bytes.length * 0.32
    sent.push([...bytes])
  }
  const controllers = await connectControllers(program, { navigator, clock, surfaces: [pair] })
  advance(500)
  sent.length = 0
  for (let i = 0; i < 1000; i++) {
    change(`track.${i % 8}.name`, String(i))
    advance(1)
  }
  assert.ok(sent.length > 0 && sent.length * 15 <= 3125)
  advance(100)
  const last = new Map()
  for (const bytes of sent) {
    assert.deepEqual(bytes.slice(0, 6), [0xf0, 0, 0, 0x66, 0x14, 0x12])
    last.set(bytes[6], String.fromCharCode(...bytes.slice(7, -1)))
  }
  for (let i = 0; i < 8; i++) assert.equal(last.get(i * 7), String(992 + i).padEnd(7))
  sent.length = 0
  change('play', true)
  change('play', false)
  advance(100)
  assert.deepEqual(sent, [])
  controllers.close()
})

test('an unavailable parameter loses pickup and cannot be edited', async (t) => {
  const f = await knobs()
  f.learn(gain)
  f.send(0xb0, 7, 10)
  f.change(gain, undefined)
  f.send(0xb0, 7, 125)
  f.change(gain, 0.5)
  f.send(0xb0, 7, 126)
  assert.deepEqual(f.calls, [])

  const m = await surface(t)
  m.change(pan, undefined)
  m.send(0xb0, 0x10, 1)
  m.change(gain, undefined)
  m.send(0x90, 0x68, 127)
  m.send(0xe0, 127, 127)
  m.send(0x90, 0x68, 0)
  assert.deepEqual(m.calls, [])
})

test('closing gives both open ports back to other applications', async () => {
  const { program, navigator, clock, advance, input, output } = fixture()
  const closed = []
  for (const port of [input, output]) {
    port.connection = 'open'
    port.close = async () => closed.push(port.id)
  }
  const controllers = await connectControllers(program, { navigator, clock, surfaces: [pair] })
  advance(500)
  controllers.close()
  assert.deepEqual(closed.sort(), ['in', 'out'])
})

test('late motor echoes cannot undo edits and releasing at the right position needs no move', async (t) => {
  const { send, change, sent, calls, advance } = await surface(t)
  change(gain, 0.25)
  advance(10)
  change(gain, 1)
  send(0xe0, 0, 32)
  advance(10)
  assert.deepEqual(calls, [])
  assert.deepEqual(sent.splice(0), [[0xe0, 0, 32], [0xe0, 127, 127]])
  send(0x90, 0x68, 127)
  send(0xe0, 1, 2)
  send(0x90, 0x68, 0)
  advance(10)
  assert.deepEqual(sent, [])
})

test('two launcher pads release independently on note-off and zero velocity', async () => {
  const f = await knobs([1, 2].map((number) => ({
    input: 'in', type: 'note', channel: 0, number, parameter: `pad.cell.0.${number}`, mode: 'button',
  })))
  f.program.release = (key) => f.calls.push(['release', key])
  f.send(0x90, 1, 100)
  f.send(0x90, 2, 100)
  f.send(0x80, 2, 40)
  f.send(0x90, 1, 0)
  assert.deepEqual(f.calls, [
    ['press', 'pad.cell.0.1'], ['press', 'pad.cell.0.2'], ['release', 'pad.cell.0.2'], ['release', 'pad.cell.0.1'],
  ])
  f.close()
})
