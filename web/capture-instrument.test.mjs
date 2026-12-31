// Sampled copies with the real app and engine: node --test web/capture-instrument.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { setImmediate as soon } from 'node:timers/promises'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { createCapture, depthOf, onsetOf, releaseOf, trimmed } from './capture-instrument.js'
import { createPlayer } from './capture-worker.js'
import { Engine } from './engine.js'
import { chunks, drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'

const RATE = 48000
const COPY = 268
const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const engineModule = new WebAssembly.Module(bytes)
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))

/** The app, and the calls of `captureCalls` in main.js. */
function openApp() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  x.app_host_state(handle, 0, 1, RATE)
  const samples = new Map()
  let now = 0n
  const text = (data) => new TextDecoder().decode(data)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 1_000_000_000n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, mods, a, b, ptr, length))
  }
  step()
  return {
    x, handle, samples, step,
    json: () => JSON.parse(text(read('app_save', Uint8Array))),
    load: (json) => lend(x, [new TextEncoder().encode(JSON.stringify(json))], (ptr, n) => x.app_load(handle, ptr, n)),
    plan: () => read('app_plan', Float64Array, 0),
    undo: () => step(7, 1, 122),
    /** Presses a control by the name that a screen reader gives it. */
    press(name) {
      step()
      const names = x.blood_alloc(65536, 16) >>> 0
      const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
      const length = x.read_surface_names(handle, names, 65536)
      const count = x.read_surface_controls(handle, nodes, 500)
      const view = new DataView(x.memory.buffer, nodes)
      let found
      for (let at = 0; at < count * STRIDE.control; at += STRIDE.control) {
        const from = view.getUint32(at + A11Y.labelAt, true)
        if (text(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true))) !== name) continue
        const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
        found = [(left + w / 2) * 16, (top + h / 2) * 16]
      }
      x.blood_free(names, 65536)
      x.blood_free(nodes, 500 * STRIDE.control)
      assert(found, `there is no "${name}"`)
      for (const kind of [3, 4, 5]) step(kind, 0, ...found)
      step()
    },
    import(name, { rate, channels }) {
      const id = lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      if (!id) throw Error('the project is full')
      for (const { parts } of chunks(channels)) assert(lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    copy: {
      request: () => JSON.parse(text(read('app_copy_request', Uint8Array)) || 'null'),
      notes: (rows, seconds) => !!lend(x, [Float64Array.from(rows)], (ptr, n) => x.app_copy_notes(handle, ptr, n, seconds)),
      input: (device) => read('app_copy_input', Float64Array, device),
      plugins: () => JSON.parse(text(read('app_copy_plugins', Uint8Array)) || '[]'),
      state: (device) => text(read('app_copy_state', Uint8Array, device)),
      sound: (device, sample, seconds) => !!x.app_copy_sound(handle, device, sample, seconds),
      progress: (done, left) => !!x.app_copy_progress(handle, done, left),
      done: (ids, rows) => lend(x, [Uint32Array.from(ids), Float64Array.from(rows)], (...slices) => x.app_copy_done(handle, ...slices)),
      cancel: (id) => x.app_import_cancel(handle, id),
    },
  }
}

/** A song with one track, "Loop", that has an instrument and `notes`: rows of start and length in beats, key and velocity up to 127. */
function song(notes, change = (track) => track, instrument = 'Synth') {
  const app = openApp()
  const wave = { rate: RATE, channels: [new Float32Array(RATE)] }
  const sample = app.import('Loop', wave)
  app.samples.set(sample, wave)
  app.x.app_import_end(app.handle, sample, 500, 150)
  app.press('Loop menu')
  app.press('Instrument')
  app.press(instrument)
  const json = app.json()
  const { project } = json
  project.clips = [{ ...project.clips[0], sample: 50, start: 0, offset: 0, dur: 32, tempo: 60 }]
  project.tracks = [change(project.tracks[0])]
  json.notes = [{ id: 50, notes: notes.flatMap(([start, length, key, velocity]) => [start, length, key, velocity / 127, 0]) }]
  assert(app.load(json), 'the app refused the song')
  return app
}

/** The host around `createCapture`. `more` replaces parts of it. */
function hostFor(app, more = {}) {
  const log = { reports: [], provided: [], dropped: [], players: 0 }
  const capture = createCapture({
    app: app.copy,
    audio: {
      sampleRate: () => RATE,
      load: async (id) => app.samples.get(id),
      provide: async (id) => void log.provided.push(id),
      dropSample: (id) => void log.dropped.push(id),
    },
    wasm: async () => bytes,
    player: async (job) => (log.players++, createPlayer(job)),
    newEngine: async () => new Engine(engineModule, RATE),
    companion: () => null,
    importSample: async (name, sample) => app.import(name, sample),
    store: { putSample: (id, sample) => app.samples.set(id, sample) },
    inTurn: (run) => run(),
    report: (words) => log.reports.push(words),
    ...more,
  })
  return { capture, log }
}

const asked = (app) => drainEffects(app.x, app.handle).filter(([effect]) => effect === COPY).map(([, argument]) => argument)

function openPanel(app, ...choices) {
  app.press('Loop menu')
  app.press('Freeze and flatten')
  app.press('Make a sampled copy…')
  for (const choice of choices) app.press(choice)
}

/** Opens the panel, presses `choices` and Make the copy, and does the host's part. */
async function makeCopy(app, choices = [], more = {}) {
  openPanel(app, ...choices, 'Make the copy')
  assert.deepEqual(asked(app), [1])
  const host = hostFor(app, more)
  await host.capture.start()
  app.step()
  return host.log
}

async function listen(app, seconds) {
  const player = await createPlayer({ wasm: bytes, rate: RATE })
  const plan = app.plan()
  for (const id of planSamples(plan)) player.load(id, app.samples.get(id).channels)
  return player.play(plan, seconds * RATE)
}

const loudness = (sides, from, to) => Math.sqrt(sides.reduce((sum, data) => sum + data.subarray(from * RATE, to * RATE).reduce((all, x) => all + x * x, 0), 0) / ((to - from) * RATE * 2))
const db = (x) => 20 * Math.log10(x)

/** The loudest difference between two sounds from second to second, in dB below the loudest of the first. */
function apart(a, b, from, to) {
  let most = 0
  let peak = 0
  for (const side of [0, 1]) for (let i = Math.round(from * RATE); i < to * RATE; i++) {
    most = Math.max(most, Math.abs(a[side][i] - b[side][i]))
    peak = Math.max(peak, Math.abs(a[side][i]))
  }
  return db(most / peak)
}

const names = (app) => app.json().project.tracks.map(({ name, mute }) => `${name}${mute ? ' (muted)' : ''}`)

/** A track whose Synth plays one sine, so that the random start of its oscillators does not change its level. */
const plain = (track) => ({ ...track, instrument: { ...track.instrument, params: track.instrument.params.map((x, i) => (i < 2 ? 3 : i === 3 ? 0 : x)) } })

// At 120 bpm. The longest note lasts a second, so the panel offers 1.25 s.
const NOTES = [[0, 2, 48, 32], [4, 2, 48, 96], [8, 1, 52, 96], [12, 2, 52, 60], [16, 1, 49, 96]]

test('a copy of a Synth sounds as it did, with its velocities and after the keys are let go', async () => {
  const app = song(NOTES, plain)
  const before = app.json()
  const live = await listen(app, 10)
  const { reports } = await makeCopy(app, ['Record every 4 semitones', 'Velocities 2 velocities'])
  assert.deepEqual(reports, [])
  assert.deepEqual(names(app), ['Loop (muted)', 'Loop (sampled)'])
  const copy = await listen(app, 10)
  // The first note is one that was recorded, from the same start of the oscillators.
  assert(apart(live, copy, 0, 0.99) < -100, `${apart(live, copy, 0, 0.99)} dB`)
  for (const [beat, length] of NOTES) {
    const from = beat / 2
    const end = from + length / 2
    const close = (a, b, most) => {
      const [x, y] = [db(loudness(live, a, b)), db(loudness(copy, a, b))]
      assert(Math.abs(x - y) < most, `at ${a} s the copy has ${y} dB instead of ${x}`)
    }
    close(from, end, 1)
    // A key that is let go fades as fast.
    close(end, end + 0.05, 1)
    close(end + 0.05, end + 0.1, 6)
    assert(loudness(copy, end + 0.6, end + 0.9) < 1e-5)
  }
  // The notes came along, and one step takes all of it back.
  const { project } = app.json()
  const [old, made] = project.tracks
  const list = (track) => project.clips.filter((clip) => clip.track === track.id).map(({ sample, start, dur }) => [sample, start, dur])
  assert.deepEqual(list(made), list(old))
  app.undo()
  assert.deepEqual(app.json().project.tracks, before.project.tracks)
  assert.deepEqual(app.json().project.clips, before.project.clips)
})

test('one velocity follows the instrument too, and keys between the recordings are in tune', async () => {
  const notes = [127, 100, 70, 40, 20].map((velocity, i) => [4 * i, 2, 48, velocity])
  const app = song([...notes, [20, 2, 49, 100]], plain)
  const live = await listen(app, 12)
  assert.deepEqual((await makeCopy(app, ['Velocities 1 velocities'])).reports, [])
  const copy = await listen(app, 12)
  for (const at of [0, 2, 4, 6, 8]) {
    const [x, y] = [live, copy].map((sound) => db(loudness(sound, at, at + 1)))
    assert(Math.abs(x - y) < 1.5, `at ${at} s the copy has ${y} dB instead of ${x}`)
  }
  const crossings = ([data]) => data.subarray(10.1 * RATE, 10.9 * RATE).reduce((sum, x, i, all) => sum + (i && all[i - 1] < 0 && x >= 0 ? 1 : 0), 0)
  assert(Math.abs(crossings(live) - crossings(copy)) <= 1, `${crossings(live)} and ${crossings(copy)} rounds`)
})

test('with the effects in the recordings the new track has none, else it keeps them', async () => {
  const saturator = (app) => app.json().project.tracks.map((track) => track.effects.length)
  const wet = song(NOTES, plain)
  wet.press('Effects of Loop')
  wet.press('+ Add')
  wet.press('Loudness and tone')
  wet.press('Limiter')
  const again = openApp()
  assert(again.load(wet.json()))
  again.samples = wet.samples
  await makeCopy(wet)
  assert.deepEqual(saturator(wet), [1, 1])
  await makeCopy(again, ['Record with the effects'])
  assert.deepEqual(saturator(again), [1, 0])
})

test('no note has anything of the one before it, or comes late', async () => {
  const app = song(NOTES, plain)
  app.press('Effects of Loop')
  app.press('+ Add')
  app.press('Space and voice')
  app.press('Reverb')
  openPanel(app, 'Record with the effects', 'Make the copy')
  const player = await createPlayer({ wasm: bytes, rate: RATE })
  const played = []
  for (let i = 0; i < 3; i++) {
    assert(app.copy.notes([0.1, 0.5, 48, 100], 1))
    const [data] = player.play(app.copy.input(0), RATE)
    played.push(data.findIndex((x) => Math.abs(x) > 1e-7))
  }
  assert(played.every((at) => Math.abs(at - 0.1 * RATE) < 10), `they begin at ${played}`)
})

test('Stop at any moment leaves nothing behind', async () => {
  let stops = 0
  for (let moment = 1; ; moment++) {
    const app = song(NOTES.slice(0, 3), plain)
    const before = app.json()
    let count = 0
    let stopped = false
    const step = () => {
      if (++count !== moment) return
      stopped = true
      app.press('Stop')
      assert.deepEqual(asked(app), [0])
      host.capture.stop()
    }
    // Every call of the host is a moment.
    const around = (calls, wanted) => Object.fromEntries(Object.entries(calls).map(([name, run]) => [name, wanted.includes(name) ? (...args) => (step(), run(...args)) : run]))
    const host = hostFor(app, {
      app: around(app.copy, ['notes', 'input', 'progress', 'done']),
      player: async (job) => around(await createPlayer(job), ['load', 'play']),
      importSample: async (name, sample) => {
        const id = app.import(name, sample)
        step()
        return id
      },
    })
    openPanel(app, 'Record every 6 semitones', 'Velocities 1 velocities', 'Make the copy')
    asked(app)
    await host.capture.start()
    // What was on its way ends by itself.
    await soon()
    if (!stopped) {
      assert.deepEqual(names(app), ['Loop (muted)', 'Loop (sampled)'])
      break
    }
    stops++
    assert.deepEqual(app.json(), before, `after ${moment} calls`)
    assert.deepEqual(host.log.reports, [])
    assert.deepEqual(host.log.dropped.length, host.log.provided.length)
  }
  assert(stops > 10, `${stops} moments`)
})

test('the song can change while a copy is made', async () => {
  const app = song(NOTES, plain)
  let changed = false
  const { reports } = await makeCopy(app, [], {
    importSample: async (name, sample) => {
      if (!changed) {
        app.press('Close')
        app.press('Mute Loop')
        app.press('Loop menu')
        app.press('Rename')
        app.step(7, 0, 27)
      }
      changed = true
      return app.import(name, sample)
    },
  })
  assert.deepEqual(reports, [])
  assert.deepEqual(names(app), ['Loop (muted)', 'Loop (sampled)'])
})

test('too large for memory is said in plain words, and the song stays as it was', async () => {
  const says = /^No sampled copy was made: there is not enough memory for the recordings\. Take fewer keys/
  const broken = [
    { player: async () => ({ load() {}, play() { throw new RangeError('Array buffer allocation failed') } }) },
    { player: async () => ({ load() {}, play() { throw Error('there is not enough memory') } }) },
    { importSample: async () => { throw new RangeError('Array buffer allocation failed') } },
    { most: 1000 },
  ]
  for (const { most, ...more } of broken) {
    const app = song(NOTES, plain)
    const before = app.json()
    if (most) more.app = { ...app.copy, request: () => ({ ...app.copy.request(), most_bytes: most }) }
    const { reports } = await makeCopy(app, [], more)
    assert.equal(reports.length, 1)
    assert.match(reports[0], says)
    assert.deepEqual(app.json(), before)
    assert.equal(app.copy.request(), null)
  }
})

/** A companion with one instrument: a tone for each key, as loud as its velocity, `LATE` frames late. `broken` names the call that never answers. */
const LATE = 100
const KEYS = '5A1D0C113B7E4F029C6A2D8471E05B93'
function fakeCompanion(broken = '') {
  const held = new Map()
  const log = { open: 0, closed: 0 }
  let late = new Float32Array(LATE)
  const never = new Promise(() => {})
  const calls = {
    open: async () => (log.open++, { plugin: 9, latency: LATE, window: false }),
    state: async () => Uint8Array.of(1),
    setState: async () => {},
    reset: async () => void (held.clear(), (late = new Float32Array(LATE))),
    close: async () => void log.closed++,
    async process(_, { left, at, notes }) {
      const out = new Float32Array(left.length + LATE)
      out.set(late)
      let next = 0
      for (let i = 0; i < left.length; i++) {
        for (; next < notes.length && notes[next].at === i; next++) notes[next].velocity ? held.set(notes[next].key, [at + i, notes[next].velocity]) : held.delete(notes[next].key)
        for (const [key, [from, velocity]] of held) out[LATE + i] += velocity * 0.5 * Math.sin((2 * Math.PI * 440 * 2 ** ((key - 69) / 12) * (at + i - from)) / RATE)
      }
      late = out.slice(left.length)
      const side = out.slice(0, left.length)
      return { left: side, right: side.slice(), count: 0 }
    },
  }
  if (broken) calls[broken] = () => never
  return { log, companion: { notes: true, settings: true, wheels: true, hands: true, sides: true, ...calls }, plugins: [{ id: KEYS }] }
}

const withPlugin = (track) => ({ ...track, instrument: { ...track.instrument, kind: 1000, params: [], samples: [], plugin: { id: KEYS, name: 'Keys', vendor: 'Nobody', state: '' } } })

/** A song on a plugin that the app takes for a running one. */
function pluginSong() {
  const app = song(NOTES, withPlugin)
  const { id } = app.json().project.tracks[0].instrument
  assert(app.x.app_plugin_status(app.handle, id, 2))
  return app
}

test('a plugin is played through an instance of its own, and both velocity and pitch come along', async () => {
  const app = pluginSong()
  const fake = fakeCompanion()
  const { reports } = await makeCopy(app, ['Record every 4 semitones', 'Velocities 2 velocities'], { companion: () => fake })
  assert.deepEqual(reports, [])
  assert.deepEqual(names(app), ['Loop (muted)', 'Loop (sampled)'])
  assert.deepEqual(fake.log, { open: 1, closed: 1 })
  const copy = await listen(app, 10)
  // The velocities and keys that were recorded.
  for (const [beat, , key, velocity] of NOTES.slice(0, 3)) {
    const wanted = Float32Array.from({ length: RATE / 4 }, (_, i) => (velocity / 127) * 0.5 * Math.sin((2 * Math.PI * 440 * 2 ** ((key - 69) / 12) * i) / RATE))
    const heard = copy.map((data) => data.subarray((beat / 2) * RATE, (beat / 2 + 0.25) * RATE))
    assert(apart([wanted, wanted], heard, 0.01, 0.2) < -35, `key ${key}: ${apart([wanted, wanted], heard, 0.01, 0.2)} dB`)
  }
})

for (const call of ['open', 'setState', 'process']) {
  test(`a plugin that never answers "${call}" ends the copy, not the app`, async () => {
    const app = pluginSong()
    if (call === 'setState') assert(lend(app.x, [new TextEncoder().encode('QUJD')], (ptr, n) => app.x.app_plugin_keep(app.handle, app.json().project.tracks[0].instrument.id, ptr, n)))
    const before = app.json()
    const fake = fakeCompanion(call)
    // The wait is over at once.
    const { reports } = await makeCopy(app, [], { companion: () => fake, later: (run, ms) => setTimeout(run, ms / 1000) })
    assert.deepEqual(reports, ['No sampled copy was made: the plugin does not answer.'])
    assert.deepEqual(app.json(), before)
    assert.equal(fake.log.closed, call === 'open' ? 0 : 1)
  })
}

test('a plugin that crashes, or a companion that is gone, ends the copy too', async () => {
  const app = pluginSong()
  const before = app.json()
  const fake = fakeCompanion()
  let first = true
  const process = fake.companion.process
  fake.companion.process = async (...args) => {
    if (first) return (first = false), process(...args)
    host.capture.onEvent({ event: 'gone', plugin: 9 })
    throw Error('The plugin crashed.')
  }
  openPanel(app, 'Make the copy')
  const host = hostFor(app, { companion: () => fake })
  await host.capture.start()
  assert.equal(host.log.reports.length, 1)
  assert.match(host.log.reports[0], /^No sampled copy was made: /)
  asked(app)
  const { reports } = await makeCopyAgain(app)
  assert.deepEqual(reports, ['No sampled copy was made: the companion app is not running.'])
  assert.deepEqual(app.json(), before)
})

/** The panel is still open. */
async function makeCopyAgain(app, more) {
  app.press('Make the copy')
  const host = hostFor(app, more)
  await host.capture.start()
  return host.log
}

const PORT = 'Desk'

/**
 * A synth on the desk and the input it comes back through, on a clock of their own: a tone for each key, `delay` seconds after the
 * message, over some noise. `mute` never sounds. `loses` says of each recording whether a part of it gets lost, which
 * `log.lost` hears.
 */
function fakeDesk({ delay = 0.0413, jitter = 0, mute = false, problem = () => '', loses = () => false } = {}) {
  let time = 1
  let from = 0
  const presses = []
  const log = { recordings: 0, problem: '' }
  const sound = (at) => {
    let sum = 0.0003 * Math.sin(at * 91234.5)
    for (const { key, velocity, on, off } of presses) {
      if (at < on || mute) continue
      const fade = at < off ? 1 : Math.exp((-(at - off) * Math.log(1000)) / 0.4)
      if (fade > 1e-6) sum += 0.6 * velocity * fade * Math.sin(2 * Math.PI * 440 * 2 ** ((key - 69) / 12) * (at - on) + 0.5)
    }
    return sum
  }
  return {
    log,
    presses,
    problem: (track) => problem(log) || (track ? '' : 'no track'),
    play(track, key, velocity, on) {
      const late = delay + jitter * Math.sin(presses.length)
      if (on) presses.push({ key, velocity, on: time + late, off: Infinity })
      else for (const one of presses) if (one.key === key && one.off === Infinity) one.off = time + late
      return true
    },
    start(channels) {
      assert.deepEqual(channels, [0, 1])
      from = time
      log.recordings++
    },
    async stop(at) {
      time = Math.max(time, at)
      if (loses(log.recordings)) log.lost()
      const data = new Float32Array(Math.round((at - from) * RATE))
      for (const one of presses.splice(0, presses.length - 1)) assert(one.off < Infinity)
      for (let i = 0; i < data.length; i++) data[i] = sound(from + i / RATE)
      return { rate: RATE, startTime: from, channels: [data, data.slice()] }
    },
    time: () => time,
    async wait(seconds) {
      time += seconds
    },
  }
}

function deskSong() {
  const outside = (track) => ({ ...track, instrument: { ...track.instrument, kind: 111, params: [1, -1, -1, 0, 0, ...Array(16).fill(0)], samples: [], outlet: { port: PORT, names: [] } } })
  const app = song(NOTES, outside)
  lend(app.x, [new TextEncoder().encode(JSON.stringify([PORT]))], (ptr, n) => app.x.app_midi_outputs(app.handle, 2, ptr, n))
  return app
}

/** Opens the panel and the input, which has two channels. */
function openDesk(app) {
  openPanel(app, 'Open the input')
  app.x.app_input(app.handle, 1, 2)
  app.press('Record every 4 semitones')
}

test('a synth on the desk is recorded through the input, however late it is heard', async () => {
  for (const [delay, jitter] of [[0.0413, 0], [0.31, 0.004]]) {
    const app = deskSong()
    openDesk(app)
    const desk = fakeDesk({ delay, jitter })
    const { reports } = await makeCopyAgain(app, { desk })
    assert.deepEqual(reports, [])
    assert.deepEqual(names(app), ['Loop (muted)', 'Loop (sampled)'])
    // Three to learn the delay, then for each of two keys three velocities and a short note.
    assert.equal(desk.log.recordings, 3 + 2 * 4)
    const copy = await listen(app, 10)
    for (const [beat, length, , velocity] of NOTES) {
      const at = beat / 2
      const level = db(loudness(copy, at + 0.01, at + length / 2))
      const wanted = db((0.6 * velocity) / 127 / Math.SQRT2)
      assert(Math.abs(level - wanted) < 1.3, `velocity ${velocity} has ${level} dB instead of ${wanted}`)
      // It begins with the key, not with the wait, and ends as the synth does.
      assert(loudness(copy, at, at + 0.012) > loudness(copy, at + 0.02, at + 0.1) / 3, `${db(loudness(copy, at, at + 0.012))} dB at first`)
      const fallen = db(loudness(copy, at + length / 2 + 0.1, at + length / 2 + 0.12)) - level
      assert(Math.abs(fallen + 16.5) < 5, `${fallen} dB after 0.11 s`)
    }
  }
})

test('a note that lost a part is recorded again, and the copy says so if that does not help', async () => {
  // The fourth recording is the first note after the delay is known.
  const cases = [
    [(n) => n === 4, false, 12, []],
    [(n) => n >= 4 && n <= 6, false, 13, [/one note of the sampled copy may have a short gap/]],
    [(n) => n === 4, true, 4, [/^No sampled copy was made: The input is gone\.$/]],
  ]
  for (const [loses, ended, recordings, says] of cases) {
    const app = deskSong()
    openDesk(app)
    app.press('Make the copy')
    const desk = fakeDesk({ loses })
    const host = hostFor(app, { desk })
    assert(!host.capture.problem('Of another recording.', false))
    desk.log.lost = () => assert(host.capture.problem('The input is gone.', ended))
    await host.capture.start()
    assert.equal(desk.log.recordings, recordings)
    assert.equal(host.log.reports.length, says.length)
    says.forEach((one, i) => assert.match(host.log.reports[i], one))
    assert.equal(names(app).length, ended ? 1 : 2)
  }
})

test('a synth that is not heard, or a song that begins to play, ends the copy', async () => {
  const cases = [
    [fakeDesk({ mute: true }), /the synth was not heard within two seconds/],
    [fakeDesk({ problem: (log) => (log.recordings > 5 ? 'the song began to play' : '') }), /: the song began to play\.$/],
  ]
  for (const [desk, says] of cases) {
    const app = deskSong()
    openDesk(app)
    const before = app.json()
    const { reports } = await makeCopyAgain(app, { desk })
    assert.equal(reports.length, 1)
    assert.match(reports[0], says)
    assert.deepEqual(app.json(), before)
    assert(desk.presses.every(({ off }) => off < Infinity), 'a key hangs')
  }
})

test('the parts that measure a note', () => {
  const tone = (seconds, level = () => 0.5) => Float32Array.from({ length: seconds * RATE }, (_, i) => level(i / RATE) * Math.sin(i * 0.1))
  // One channel for the same on both sides, and no silence at the end.
  const click = tone(1, (t) => (t < 0.5 ? 0.5 : 0))
  assert.deepEqual(trimmed([click, click.slice()], RATE).map((data) => Math.abs(data.length - RATE / 2) < 4), [true])
  assert.equal(trimmed([click, tone(1)], RATE).length, 2)
  assert.equal(trimmed([new Float32Array(RATE)], RATE), null)
  // One that was cut off fades out.
  assert.equal(Math.abs(trimmed([tone(1)], RATE)[0].at(-1)), 0)
  for (const release of [0.05, 0.5, 5]) {
    const short = tone(2, (t) => (t < 0.3 ? 0.5 : 0.5 * 10 ** ((-3 * (t - 0.3)) / release)))
    const found = releaseOf([short], [tone(2)], 0.3 * RATE, 2 * RATE, RATE)
    assert(Math.abs(found / release - 1) < 0.1, `${found} s instead of ${release}`)
  }
  assert.equal(releaseOf([tone(2)], [tone(2)], 0.3 * RATE, 2 * RATE, RATE), 60)
  assert.equal(depthOf(1, 40, 100), 0)
  assert(Math.abs(depthOf((40 / 100) ** 2, 40, 100) - 1) < 1e-9)
  const late = new Float32Array(RATE)
  late.set(tone(0.5), 12345)
  assert(Math.abs(onsetOf([late], 1000) - 12345) < 5)
  assert.equal(onsetOf([new Float32Array(RATE)], 1000), -1)
})
