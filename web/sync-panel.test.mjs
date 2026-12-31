import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SYNC_KEY, SYNC_STATE, createSyncPanel, sameDevice } from './sync-panel.js'

function createMemorySettings(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    get: (key) => data.get(key),
    set: (key, value) => data.set(key, value),
  }
}

function createFakeAudio() {
  let now = 0
  let start = 0
  let position = 0
  let playing = false
  const stops = []
  const plays = []
  const seeks = []
  const context = {
    get currentTime() { return now / 1000 + 0.04 },
    getOutputTimestamp() { return { contextTime: now / 1000, performanceTime: 1000 + now } },
  }
  return {
    stops,
    plays,
    seeks,
    time(ms) { now = ms },
    now: () => now,
    context: () => context,
    playhead: () => ({
      position: position + (playing ? (now - start) / 1000 : 0),
      playing,
    }),
    play(at = position) {
      plays.push(at)
      position = at
      start = now
      playing = true
    },
    stop() {
      stops.push(now)
      position = position + (playing ? (now - start) / 1000 : 0)
      playing = false
    },
    seek(seconds) {
      seeks.push(seconds)
      position = seconds
      start = now
    },
    isPlaying: () => playing,
  }
}

function createFakePort(id, name, getNow) {
  return {
    id,
    name,
    state: 'connected',
    messages: [],
    onmidimessage: null,
    send(data, at = 1000 + getNow()) {
      this.messages.push({ data, at })
    },
    clear() {
      this.messages = this.messages.filter((m) => m.at <= 1000 + getNow())
    },
  }
}

function createFakeUi({ bpm = 120, loopOn = false, loopStart = 0, loopEnd = 4, audio, config }) {
  const memory = new ArrayBuffer(1024 * 64)
  const reports = []
  const tempoCalls = []
  let nextPtr = 1024
  const state = { bpm, loopOn, loopStart, loopEnd, config }
  const exports = {
    memory: { buffer: memory },
    blood_alloc(size) {
      const ptr = nextPtr
      nextPtr += Math.ceil(size / 8) * 8
      return ptr
    },
    blood_free() {},
    app_transport_state(_h, ptr, len) {
      if (len >= 5) {
        const view = new Float64Array(memory, ptr, 5)
        view[0] = audio.isPlaying() ? 1 : 0
        view[1] = state.bpm
        view[2] = state.loopOn ? 1 : 0
        view[3] = state.loopStart
        view[4] = state.loopEnd
      }
      return 5
    },
    app_follow_tempo(_h, value) {
      tempoCalls.push(value)
      state.bpm = value
      return 1
    },
    app_sync(_h, code, ptr, len) {
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(memory, ptr, len)))
      reports.push({ code, ...json })
      return 1
    },
    app_sync_config(_h, ptr, len) {
      const bytes = new TextEncoder().encode(JSON.stringify(state.config))
      if (len >= bytes.length) new Uint8Array(memory, ptr, bytes.length).set(bytes)
      return bytes.length
    },
  }
  return {
    ui: { exports, handle: 1, wake() {} },
    reports,
    tempoCalls,
    state,
  }
}

test('off by default and does not request MIDI on resume', async () => {
  const settings = createMemorySettings()
  const audio = createFakeAudio()
  const { ui, reports } = createFakeUi({ audio, config: { on: false, input: '', outputs: [] } })
  let midiCalls = 0
  const panel = createSyncPanel({
    settings,
    audio,
    getUi: () => ui,
    requestMidi: async () => {
      midiCalls++
      return { inputs: new Map(), outputs: new Map(), onstatechange: null }
    },
    setTimer: () => 1,
    clearTimer: () => {},
  })

  const resumed = await panel.resume()
  assert.equal(resumed, false)
  assert.equal(midiCalls, 0)
  assert.equal(panel.isOn(), false)
  assert.equal(reports.at(-1).code, SYNC_STATE.off)
})

test('sameDevice detects matching id or case-insensitive name', () => {
  assert.equal(sameDevice({ id: 'a', name: 'In' }, { id: 'a', name: 'Out' }), true)
  assert.equal(sameDevice({ id: 'in-1', name: 'Drum Machine' }, { id: 'out-1', name: ' drum machine ' }), true)
  assert.equal(sameDevice({ id: 'in-1', name: 'Keyboard' }, { id: 'out-1', name: 'Drum Machine' }), false)
})

test('sends 24 pulses per beat across a loop and a tempo change', async () => {
  const settings = createMemorySettings({
    [SYNC_KEY]: { on: true, input: '', outputs: [{ id: 'out-1', offset: 0 }] },
  })
  const audio = createFakeAudio()
  const out = createFakePort('out-1', 'Drum Machine', audio.now)
  const { ui, state } = createFakeUi({
    bpm: 120,
    loopOn: true,
    loopStart: 0,
    loopEnd: 2,
    audio,
    config: { on: true, input: '', outputs: [{ id: 'out-1', offset: 0 }] },
  })
  const panel = createSyncPanel({
    settings,
    audio,
    getUi: () => ui,
    requestMidi: async () => ({ inputs: new Map(), outputs: new Map([[out.id, out]]), onstatechange: null }),
    now: audio.now,
    setTimer: () => 1,
    clearTimer: () => {},
  })

  assert.equal(await panel.enable(), true)
  audio.play(0)
  // Step through 2 beats at 120 BPM (1000 ms), hitting the loop boundary cleanly.
  for (let t = 0; t <= 1000; t += 20) {
    audio.time(t)
    panel.tick()
  }
  const clocksBefore = out.messages.filter((m) => m.data[0] === 0xf8).length
  // 2 beats * 24 PPQN = 48 pulses (plus lookahead pulses within the forecast window).
  assert.ok(clocksBefore >= 48, `Expected at least 48 clock pulses in 2 beats, got ${clocksBefore}`)

  // Change tempo to 150 BPM and keep stepping 400 ms (1 beat at 150 BPM).
  state.bpm = 150
  const seenBeforeTempo = out.messages.filter((m) => m.data[0] === 0xf8).length
  for (let t = 1020; t <= 1400; t += 20) {
    audio.time(t)
    panel.tick()
  }
  const seenAfterTempo = out.messages.filter((m) => m.data[0] === 0xf8).length
  assert.ok(seenAfterTempo > seenBeforeTempo, 'Expected more clocks after tempo change')
  panel.disable()
})

test('never both sends to and follows the same device', async () => {
  const settings = createMemorySettings({
    [SYNC_KEY]: { on: true, input: 'in-1', outputs: [{ id: 'out-1', offset: 0 }, { id: 'out-2', offset: 5 }] },
  })
  const audio = createFakeAudio()
  const inp = createFakePort('in-1', 'Drum Machine', audio.now)
  const sameOut = createFakePort('out-1', 'Drum Machine', audio.now)
  const otherOut = createFakePort('out-2', 'Synth', audio.now)
  const { ui, reports } = createFakeUi({
    audio,
    config: { on: true, input: 'in-1', outputs: [{ id: 'out-1', offset: 0 }, { id: 'out-2', offset: 5 }] },
  })
  const panel = createSyncPanel({
    settings,
    audio,
    getUi: () => ui,
    requestMidi: async () => ({
      inputs: new Map([[inp.id, inp]]),
      outputs: new Map([[sameOut.id, sameOut], [otherOut.id, otherOut]]),
      onstatechange: null,
    }),
    now: audio.now,
    setTimer: () => 1,
    clearTimer: () => {},
  })

  await panel.enable()
  const last = reports.at(-1)
  assert.equal(last.inputs[0].on, true)
  assert.equal(last.outputs.find((o) => o.id === 'out-1').on, false)
  assert.equal(last.outputs.find((o) => o.id === 'out-2').on, true)
  panel.disable()
})

test('following moves tempo and transport, and losing the leader stops cleanly', async () => {
  const settings = createMemorySettings({
    [SYNC_KEY]: { on: true, input: 'in-1', outputs: [] },
  })
  const audio = createFakeAudio()
  const inp = createFakePort('in-1', 'Leader Box', audio.now)
  const problems = []
  const { ui, reports, tempoCalls } = createFakeUi({
    bpm: 120,
    audio,
    config: { on: true, input: 'in-1', outputs: [] },
  })
  const panel = createSyncPanel({
    settings,
    audio,
    getUi: () => ui,
    requestMidi: async () => ({ inputs: new Map([[inp.id, inp]]), outputs: new Map(), onstatechange: null }),
    report: (msg) => problems.push(msg),
    now: audio.now,
    setTimer: () => 1,
    clearTimer: () => {},
  })

  await panel.enable()
  assert.equal(reports.at(-1).following, 'Leader Box')

  // Send Start followed by 36 clocks at 150 BPM (2500/150 = 16.6667 ms per pulse).
  inp.onmidimessage({ data: [0xfa], timeStamp: 0 })
  for (let i = 0; i < 36; i++) {
    const t = 10 + i * (2500 / 150)
    audio.time(t)
    inp.onmidimessage({ data: [0xf8], timeStamp: t })
  }
  assert.equal(audio.isPlaying(), true)
  assert.ok(tempoCalls.length > 0, 'Expected follower to call app_follow_tempo')
  assert.ok(Math.abs(tempoCalls.at(-1) - 150) < 1, `Expected tempo near 150, got ${tempoCalls.at(-1)}`)

  // Simulate losing the leader (no clock for 1 second).
  audio.time(2000)
  panel.tick()
  assert.equal(audio.isPlaying(), false)
  assert.equal(panel.following(), '')
  assert.equal(reports.at(-1).following, '')
  assert.ok(problems.length === 1 && problems[0].includes('MIDI clock stopped'))
  panel.disable()
})

test('timecode leads instead of the clock: ports, rate and start as chosen, full frames only with permission', async () => {
  const audio = createFakeAudio()
  const inp = createFakePort('in-1', 'Recorder', audio.now)
  const out = createFakePort('out-1', 'Lights', audio.now)
  const { ui, reports, state } = createFakeUi({ audio, config: { on: true, input: '', outputs: [{ id: 'out-1', offset: 0 }], timecode: true, rate: 0, start: '02:00:00:00' } })
  const settings = createMemorySettings()
  const asked = []
  const panel = createSyncPanel({
    settings,
    audio,
    getUi: () => ui,
    requestMidi: async (options) => {
      asked.push(options)
      return { inputs: new Map([[inp.id, inp]]), outputs: new Map([[out.id, out]]), sysexEnabled: !!options?.sysex, onstatechange: null }
    },
    now: audio.now,
    setTimer: () => 1,
    clearTimer: () => {},
  })
  await panel.enable()
  await panel.applyConfig()
  assert.deepEqual(asked, [undefined, { sysex: true }])
  assert.deepEqual([settings.get(SYNC_KEY).timecode, reports.at(-1).rate, reports.at(-1).start], [true, 0, '02:00:00:00'])
  panel.tick()
  assert.deepEqual(out.messages.map((m) => m.data), [[0xf0, 0x7f, 0x7f, 1, 1, 2, 0, 0, 0, 0xf7]])
  audio.play(0)
  panel.tick()
  assert.ok(out.messages.some((m) => m.data[0] === 0xf1) && !out.messages.some((m) => m.data[0] === 0xf8))

  state.config = { ...state.config, input: 'in-1', outputs: [] }
  await panel.applyConfig()
  inp.onmidimessage({ data: [0xf0, 0x7f, 0x7f, 1, 1, 2, 0, 5, 0, 0xf7], timeStamp: 0 })
  assert.equal(audio.seeks.at(-1), 5)
  panel.disable()
})

// One input that is followed and one output, on a browser without `clear`.
async function followed(config, { sysexEnabled = true } = {}) {
  const audio = createFakeAudio()
  const inp = createFakePort('in-1', 'Recorder', audio.now)
  const out = createFakePort('out-1', 'Lights', audio.now)
  delete out.clear
  const access = { inputs: new Map([[inp.id, inp]]), outputs: new Map([[out.id, out]]), sysexEnabled, onstatechange: null }
  const { ui, reports, state } = createFakeUi({ audio, config })
  const asked = []
  const panel = createSyncPanel({
    settings: createMemorySettings({ [SYNC_KEY]: config }),
    audio,
    getUi: () => ui,
    requestMidi: async (options) => {
      asked.push(options)
      access.sysexEnabled = state.allowed ?? sysexEnabled
      return access
    },
    now: audio.now,
    setTimer: () => 1,
    clearTimer: () => {},
  })
  await panel.enable()
  // Timecode at 25 frames from 01:00:00:00 on; a piece takes 10 ms.
  let piece = 0
  const run = (pieces) => {
    for (const end = piece + pieces; piece < end; piece++) {
      const frame = Math.floor(piece / 8) * 2
      const values = [frame % 25 & 15, frame % 25 >> 4, Math.floor(frame / 25), 0, 0, 0, 1, 2]
      audio.time(piece * 10)
      inp.onmidimessage({ data: [0xf1, ((piece % 8) << 4) | values[piece % 8]], timeStamp: piece * 10 })
      panel.tick()
    }
  }
  return { panel, audio, access, inp, out, reports, state, asked, run }
}
const CODE = { on: true, input: 'in-1', outputs: [], timecode: true, rate: 1, start: '01:00:00:00' }

test('the app hears when timecode leads, through new settings, until it ends, is unplugged or the page goes', async () => {
  const lost = await followed(CODE)
  assert.equal(lost.reports.at(-1).leads, false)
  lost.run(40)
  assert.equal(lost.audio.isPlaying(), true)
  assert.equal(lost.reports.at(-1).leads, true)
  // Another setting makes the follower anew, which is no end.
  const before = lost.reports.length
  lost.state.config = { ...CODE, outputs: [{ id: 'out-1', offset: 5 }] }
  lost.panel.applyConfig()
  lost.run(40)
  assert.ok(lost.reports.slice(before).every(({ leads }) => leads))
  lost.audio.time(5000)
  lost.panel.tick()
  assert.equal(lost.audio.isPlaying(), false)
  assert.equal(lost.reports.at(-1).leads, false)

  for (const end of [
    ({ panel }) => panel.disable(),
    ({ panel }) => panel.dispose(),
    ({ access, inp }) => {
      inp.state = 'disconnected'
      access.onstatechange()
    },
  ]) {
    const one = await followed(CODE)
    one.run(40)
    assert.equal(one.reports.at(-1).leads, true)
    end(one)
    assert.equal(one.reports.at(-1).leads, false)
  }
})

test('MIDI clock leads from start to stop, not while its clocks only run', async () => {
  const { inp, audio, reports, panel } = await followed({ on: true, input: 'in-1', outputs: [] })
  const send = (at, ...data) => {
    audio.time(at)
    inp.onmidimessage({ data, timeStamp: at })
  }
  for (let i = 0; i < 30; i++) send(i * 20, 0xf8)
  panel.tick()
  assert.equal(reports.at(-1).leads, false)
  send(600, 0xfa)
  send(620, 0xf8)
  assert.equal(reports.at(-1).leads, true)
  send(630, 0xfc)
  assert.equal(reports.at(-1).leads, false)
})

test('a browser that allows no full messages can be asked again', async () => {
  const { panel, state, asked, reports } = await followed({ ...CODE, input: '', outputs: [{ id: 'out-1', offset: 0 }] }, { sysexEnabled: false })
  assert.deepEqual([asked.length, reports.at(-1).partial], [1, true])
  assert.match(reports.at(-1).problem, /only during playback/)
  await panel.enable()
  assert.match(reports.at(-1).problem, /^Still refused/)
  state.allowed = true
  await panel.enable()
  assert.deepEqual([asked.length, reports.at(-1).partial, reports.at(-1).problem], [3, false, ''])
})

test('sending the clock to an output without clear works in the panel', async () => {
  const { panel, audio, out, reports } = await followed({ on: true, input: '', outputs: [{ id: 'out-1', offset: 0 }] })
  audio.play(0)
  for (let t = 0; t <= 200; t += 20) {
    audio.time(t)
    panel.tick()
  }
  audio.stop()
  panel.tick()
  panel.dispose()
  assert.equal(reports.at(-1).problem, '')
  assert.equal(out.messages[0].data[0], 0xfa)
  assert.equal(out.messages.at(-1).data[0], 0xfc)
  assert.ok(out.messages.some(({ data }) => data[0] === 0xf8))
})

test('plugging in another device disturbs neither what the song follows nor what it leads', async () => {
  const { panel, audio, access, inp, out, reports } = await followed({ on: true, input: 'in-1', outputs: [{ id: 'out-1', offset: 0 }] })
  const send = (at, ...data) => {
    audio.time(at)
    inp.onmidimessage({ data, timeStamp: at })
    panel.tick()
  }
  send(0, 0xfa)
  for (let i = 0; i < 40; i++) send(10 + i * 20, 0xf8)
  const stops = () => out.messages.filter(({ data }) => data[0] === 0xfc).length
  const before = stops()
  const other = createFakePort('in-2', 'Keyboard', audio.now)
  access.inputs.set(other.id, other)
  access.onstatechange()
  assert.equal(reports.at(-1).inputs.length, 2)
  assert.deepEqual([reports.at(-1).leads, stops()], [true, before])
  send(820, 0xf8)
  send(830, 0xfc)
  assert.equal(audio.isPlaying(), false)
})

test('a new offset for an output does not make the song forget that it follows', async () => {
  const { panel, audio, inp, state } = await followed({ on: true, input: 'in-1', outputs: [{ id: 'out-1', offset: 0 }] })
  inp.onmidimessage({ data: [0xfa], timeStamp: 0 })
  inp.onmidimessage({ data: [0xf8], timeStamp: 1 })
  state.config = { ...state.config, outputs: [{ id: 'out-1', offset: 5 }] }
  panel.applyConfig()
  inp.onmidimessage({ data: [0xfc], timeStamp: 10 })
  assert.equal(audio.isPlaying(), false)
})

test('unplugging the device that leads stops the song and says so', async () => {
  const { panel, audio, access, inp, reports } = await followed({ on: true, input: 'in-1', outputs: [] })
  inp.onmidimessage({ data: [0xfa], timeStamp: 0 })
  inp.onmidimessage({ data: [0xf8], timeStamp: 1 })
  assert.equal(audio.isPlaying(), true)
  inp.state = 'disconnected'
  access.onstatechange()
  assert.equal(audio.isPlaying(), false)
  assert.deepEqual([reports.at(-1).leads, reports.at(-1).problem], [false, 'Recorder was unplugged, so the song stopped.'])
  // Back again, it leads as before.
  inp.state = 'connected'
  access.onstatechange()
  inp.onmidimessage({ data: [0xfa], timeStamp: 100 })
  inp.onmidimessage({ data: [0xf8], timeStamp: 101 })
  panel.tick()
  assert.deepEqual([audio.isPlaying(), reports.at(-1).leads], [true, true])
})

test('devices that are unplugged while something else is changed are not forgotten', async () => {
  const { panel, audio, access, inp, out, reports, state } = await followed({ on: true, input: 'in-1', outputs: [{ id: 'out-1', offset: 7 }] })
  const other = createFakePort('out-2', 'Synth', audio.now)
  access.outputs.set(other.id, other)
  out.send = () => { throw Error('InvalidStateError') }
  inp.state = out.state = 'disconnected'
  access.onstatechange()
  const { inputs, outputs } = reports.at(-1)
  assert.deepEqual(inputs, [{ id: 'in-1', name: 'Recorder (not connected)', on: true, offset: 0 }])
  // What the app answers with is what is on in its lists.
  outputs.find(({ id }) => id === 'out-2').on = true
  const chosen = outputs.filter((port) => port.on).map(({ id, offset }) => ({ id, offset }))
  state.config = { ...state.config, input: inputs.find((port) => port.on).id, outputs: chosen }
  panel.applyConfig()
  inp.state = out.state = 'connected'
  access.onstatechange()
  assert.deepEqual(reports.at(-1).inputs.map(({ name, on }) => [name, on]), [['Recorder', true]])
  assert.deepEqual(reports.at(-1).outputs.map(({ id, on, offset }) => [id, on, offset]), [['out-1', true, 7], ['out-2', true, 0]])
  // Switched off while it is away, it stays off.
  inp.state = 'disconnected'
  access.onstatechange()
  state.config = { ...state.config, input: '' }
  panel.applyConfig()
  assert.deepEqual(reports.at(-1).inputs, [])
})

test('web/main.js imports createSyncPanel and wires resume, dispose, and effects 95-97', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('./main.js', import.meta.url), 'utf8')
  assert.match(source, /import\s+\{\s*createSyncPanel\s*\}\s+from\s+'\.\/sync-panel\.js'/)
  assert.match(source, /const\s+syncPanel\s*=\s*createSyncPanel\(/)
  assert.match(source, /settle\(syncPanel\.resume\(\)\)/)
  assert.match(source, /syncPanel\.dispose\(\)/)
  assert.match(source, /syncOff:\s*95/)
  assert.match(source, /syncOn:\s*96/)
  assert.match(source, /syncApply:\s*97/)
})
