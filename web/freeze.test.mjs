// Freezing and bouncing with the real app and engine: node --test web/freeze.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { measure as measureSong, readTrack } from './album.js'
import { createFreezer } from './freeze.js'
import { createFinish } from './master.js'
import { matchMix } from './match.js'
import './thread-worker.mjs'
import { renderPart } from './render-worker.js'
import { exportStems } from './stems.js'
import { drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { exportFiles, renderMix, songSpan } from './wav.js'

const RATE = 48000
// Node 20 has none, and Finish for release asks it for the memory of the computer.
globalThis.navigator ??= {}
const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const engineModule = new WebAssembly.Module(bytes)
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))

/** The app on a surface that is never shown. Controls are pressed by the name a screen reader gives them. */
function openApp() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const text = (data) => new TextDecoder().decode(data)
  function step(kind = 0, mods = 0, a = 0, b = 0) {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, mods, a, b, ptr, length))
  }
  function controls() {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    const all = Array.from({ length: count }, (_, i) => {
      const at = i * STRIDE.control
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      const from = view.getUint32(at + A11Y.labelAt, true)
      const name = text(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true)))
      return { name, x: left + w / 2, y: top + h / 2 }
    })
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    return all
  }
  const app = {
    x,
    handle,
    samples,
    step,
    controls,
    press(name) {
      const found = controls().findLast((one) => one.name === name)
      assert(found, `there is no "${name}" among ${controls().map((one) => one.name).join(', ')}`)
      for (const kind of [3, 4, 5]) step(kind, 0, found.x * 16, found.y * 16)
      now += 1_000_000_000n
      step()
    },
    key(mods, code) {
      step(7, mods, code)
      step()
    },
    import(name, { rate, channels }) {
      const id = lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      assert(id && lend(x, [channels[0], channels[1] ?? channels[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    plan: () => read('app_plan', Float64Array, 0),
    json: () => JSON.parse(text(read('app_save', Uint8Array))),
    load: (json) => lend(x, [new TextEncoder().encode(JSON.stringify(json))], (ptr, n) => x.app_load(handle, ptr, n)),
    render: {
      request: () => JSON.parse(text(read('app_render_request', Uint8Array)) || '[]'),
      input: (place) => read('app_render_input', Float64Array, place),
      done: (ids) => lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_render_done(handle, ptr, n)),
      cancel: (id) => x.app_import_cancel(handle, id),
    },
  }
  return app
}

/** Presses what asks for audio, and does the host's part. */
async function turnIntoAudio(app, ask, before = () => {}) {
  ask()
  assert(drainEffects(app.x, app.handle).some(([effect]) => effect === 181), 'the app asked for nothing')
  const reports = []
  await createFreezer({
    app: app.render,
    audio: { sampleRate: () => RATE, load: async (id) => app.samples.get(id), provide: async () => {}, dropSample() {} },
    make: async (job) => {
      before()
      return { channels: await renderPart({ ...job, wasm: bytes }) }
    },
    ready: async () => {},
    importSample: async (name, sample) => app.import(name, sample),
    store: { putSample: (id, sample) => app.samples.set(id, sample) },
    status() {},
    report: (words) => reports.push(words),
  }).run()
  assert.deepEqual(reports, [])
  app.step()
}

function engineFor(app) {
  const engine = new Engine(engineModule, RATE)
  for (const id of planSamples(app.plan())) {
    const { channels } = app.samples.get(id)
    assert(engine.begin(id, channels.length, channels[0].length))
    for (let at = 0; at < channels[0].length; at += 16384) engine.write(id, at, channels.map((data) => data.subarray(at, at + 16384)))
  }
  return engine
}

async function listen(app) {
  const { blocks, frames } = await renderMix(engineFor(app), app.plan(), RATE)
  return { frames, sides: [0, 1].map((side) => blocks.flatMap((block) => [...block[side]])) }
}

/** The largest difference, in dB below full level. */
function difference(a, b) {
  let most = 0
  for (const side of [0, 1]) {
    for (let i = 0; i < Math.max(a.frames, b.frames); i++) most = Math.max(most, Math.abs((a.sides[side][i] ?? 0) - (b.sides[side][i] ?? 0)))
  }
  return 20 * Math.log10(most)
}

const SILENCE = { frames: 0, sides: [[], []] }

const names = (app) => app.json().project.tracks.map((track) => track.name)

// Where the menu keeps the effects that are not at its top.
const GROUPS = { Delay: 'Delay and tape', Limiter: 'Loudness and tone', Chorus: 'Movement', Saturator: 'Colour' }

/** The song of `song` in the app: devices come from its own menus, and the rest is written into the project. */
function song(automated = true, instrument = 'Synth') {
  const app = openApp()
  const wave = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i * 0.06) * Math.exp(-(i % 12000) / 3000))
  const sample = app.import('Loop', { rate: RATE, channels: [wave] })
  app.samples.set(sample, { rate: RATE, channels: [wave] })
  app.x.app_import_end(app.handle, sample, 500, 150)
  app.press('Effects of Loop')
  for (const name of ['Limiter', 'Delay', 'Chorus', 'Reverb', 'Saturator']) {
    app.press('+ Add')
    if (GROUPS[name]) app.press(GROUPS[name])
    app.press(name)
  }
  app.press('Loop menu')
  app.press('Instrument')
  app.press(instrument)
  const json = app.json()
  const { project } = json
  const [plain] = project.tracks
  const [limiter, delay, chorus, reverb, saturator] = plain.effects
  const track = (id, name, more) => ({ ...plain, id, name, instrument: null, effects: [], sends: [], lanes: [], ...more })
  const lane = (target, param, ...points) => ({ target, param, points: points.map(([beat, value]) => ({ beat, value })) })
  project.tracks = [
    track(101, 'Group', { kind: 1, effects: [saturator], gain: 0.7 }),
    track(102, 'Audio', {
      group: 101, gain: 0.8, pan: -0.3, effects: [limiter, delay], sends: [{ id: 110, to: 104, gain: 0.5 }],
      // The mix of the delay and the pan of the track.
      lanes: [lane(0, 1, [0, -0.3], [6, 0.6]), lane(delay.id, 5, [0, 0], [4, 80]), lane(110, 0, [0, 0.2], [5, 1])],
    }),
    track(103, 'Notes', { group: 101, gain: 0.6, instrument: plain.instrument, effects: [chorus] }),
    track(104, 'Return', { kind: 2, effects: [reverb] }),
  ]
  const [clip] = project.clips
  const window = (id, start, more) => ({ ...clip, id, start, ...more })
  const notes = { track: 103, sample: 50, tempo: 60 }
  project.clips = [
    window(120, 0, { track: 102 }), window(121, 2.3, { track: 102, offset: 0.1, dur: 0.7, gain: 0.5, fade_in: 0.05 }),
    window(122, 0.5, { ...notes, dur: 2 }), window(123, 4, { ...notes, dur: 1.5 }),
  ]
  project.next_id = 200
  if (!automated) for (const track of project.tracks) track.lanes = []
  json.notes = [{ id: 50, notes: [0, 1, 57, 0.8, 0, 0.5, 1, 64, 0.6, 0, 1.25, 0.5, 69, 0.9, 0] }]
  assert(app.load(json), 'the app refused the song')
  return app
}

const devices = (app) => app.plan()[9]

// What rings on is cut below -100 dB, on every track by itself once they are apart.
test('without automation a frozen group sounds the same down to -85 dB', async () => {
  const app = song(false)
  const live = await listen(app)
  await turnIntoAudio(app, () => {
    app.press('Group menu')
    app.press('Freeze and flatten')
    app.press('Freeze its tracks')
  })
  const apart = difference(live, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
})

const settingsOf = (app) => ({ ...JSON.parse(new TextDecoder().decode(pull(app.x, Uint8Array, (ptr, n) => app.x.app_export_settings(app.handle, ptr, n)))), format: 'wav', bits: 24 })
const exported = (app) => exportFiles({ module: engineModule, plan: app.plan(), samples: app.samples, projectRate: RATE, settings: settingsOf(app) })

/** The saved song of `app` as the album reads it. */
function albumSong(app) {
  const json = new TextEncoder().encode(JSON.stringify(app.json()))
  const x = app.x
  return readTrack({ id: 1, title: 'Song' }, {
    x,
    withHiddenApp: (work) => work(x.open_surface(1, 1, 0)),
    loadInto: (handle, bytes) => lend(x, [bytes], (ptr, n) => x.app_load(handle, ptr, n)),
    store: { wholeSong: async () => ({ json, samples: app.samples }) },
  }, new Engine(engineModule, RATE), new AbortController().signal)
}

/** What Finish for release says of the song and the length of its file. */
async function finished(app) {
  const said = {}
  const finish = createFinish({
    context: () => ({ sampleRate: RATE }), sample: async (id) => app.samples.get(id), readPlan: async () => app.plan(), readSpan: () => songSpan(settingsOf(app)),
    send: (step, values) => { if (step === 3) said.loudness = values[0] }, position: () => 0, name: () => 'Song', status() {}, report: assert.fail,
    settings: () => ({ format: 'wav' }), picture: () => null, loadEngine: async () => readFileSync(new URL('../dist/engine.wasm', import.meta.url)),
    download: (blob) => (said.frames = blob.arrayBuffer().then((bytes) => new DataView(bytes).getUint32(40, true) / 6)),
  })
  await finish.perform(148, 3000)
  await finish.perform(150, 1)
  return { ...said, frames: await said.frames }
}

/** The length of the song that Match a song compares, in frames. */
const matched = async (app) => (await matchMix({ plan: app.plan(), span: songSpan(settingsOf(app)), rate: RATE, goal: 1, amount: 100, sample: async (id) => app.samples.get(id) })).before[0].length

/** The loudness that the metres show at the end of the song. */
function played(app) {
  const engine = engineFor(app)
  const { x, handle } = engine
  assert.equal(engine.plan(app.plan()), 0)
  x.bl_measure(handle, 1)
  x.bl_play(handle, 0)
  for (let i = 0; i < 6 * RATE; i += 4096) engine.render(4096)
  return pull(x, Float32Array, (ptr, n) => x.bl_measured(handle, ptr, n))[4]
}

test('the metres, the export, the album and Finish for release name one loudness, also of a song over full level', async () => {
  const app = song(false)
  for (const gain of [1, 4]) {
    const json = app.json()
    json.project.master_gain = gain
    assert(app.load(json))
    const { lufs, clippedDb } = await exported(app)
    assert.equal(clippedDb > 0, gain === 4)
    const mix = await albumSong(app)
    const album = (await measureSong(new Engine(engineModule, RATE), mix.blocks, new AbortController().signal)).loudness - 20 * Math.log10(Math.max(1, mix.peak))
    // What plays is not turned down, and the export says by how much its file is.
    const all = { metres: played(app) - clippedDb, album, finish: (await finished(app)).loudness }
    for (const [name, value] of Object.entries(all)) assert(Math.abs(value - lufs) < 0.1, `${name}: ${value}, the export: ${lufs}`)
  }
})

test('the album, Finish for release and Match a song end a song with frozen tracks where its export ends', async () => {
  const app = song(false)
  const json = app.json()
  const [group, audio, notes, { effects: [reverb] }] = json.project.tracks
  group.effects = []
  group.gain = 0.1
  audio.sends = []
  notes.effects.push({ ...reverb, id: 160, params: reverb.params.with(1, 6) })
  assert(app.load(json))
  await turnIntoAudio(app, () => {
    for (const name of ['Group menu', 'Freeze and flatten', 'Freeze its tracks']) app.press(name)
  })
  const { frames } = (await exported(app)).files[0]
  assert((await listen(app)).frames > frames + RATE)
  assert.deepEqual([(await albumSong(app)).frames, (await finished(app)).frames, await matched(app)], [frames, frames, frames])
  // The main track fades out for good.
  const fades = app.json()
  fades.project.main_lanes = [{ target: 0, param: 0, points: [{ beat: 0, value: 1 }, { beat: 6, value: 0 }] }]
  assert(app.load(fades))
  const short = (await exported(app)).files[0].frames
  assert.equal(short, 3 * RATE)
  assert.deepEqual([(await albumSong(app)).frames, (await finished(app)).frames, await matched(app)], [short, short, short])
})

test('a frozen track that its group turns up rings on for as long as it did', async () => {
  const app = song(false)
  const json = app.json()
  const [group, audio, notes, { effects: [reverb] }] = json.project.tracks
  group.effects = []
  group.gain = 4
  audio.sends = []
  notes.effects.push({ ...reverb, id: 160, params: reverb.params.with(1, 6) })
  assert(app.load(json))
  const live = (await exported(app)).files[0].frames
  await turnIntoAudio(app, () => {
    for (const name of ['Group menu', 'Freeze and flatten', 'Freeze its tracks']) app.press(name)
  })
  const frozen = (await exported(app)).files[0].frames
  assert(Math.abs(frozen - live) < 0.1 * RATE, `${frozen / RATE} s frozen and ${live / RATE} s live`)
})

test('an export of frozen tracks is as long as before, also from a song saved with them, and lacks nothing above -100 dB', async () => {
  const app = song(false)
  const json = app.json()
  const [group, audio, notes, { effects: [reverb] }] = json.project.tracks
  // So quiet in the mix that it is silent there long before the render of the track is.
  group.effects = []
  group.gain = 0.1
  audio.sends = []
  notes.effects.push({ ...reverb, id: 160, params: reverb.params.with(1, 6) })
  assert(app.load(json), 'the app refused the song')
  const settings = (app) => ({ ...JSON.parse(new TextDecoder().decode(pull(app.x, Uint8Array, (ptr, n) => app.x.app_export_settings(app.handle, ptr, n)))), format: 'wav', bits: 24 })
  const mix = async (app) => (await exportFiles({ module: engineModule, plan: app.plan(), samples: app.samples, projectRate: RATE, settings: settings(app) })).files[0].frames / RATE
  // The size says how long the files are: 24 bits, two sides.
  const stems = async (app) => {
    const { file, count } = await exportStems({
      module: engineModule, rate: RATE, plan: app.plan(), saved: app.json(), sample: async (id) => app.samples.get(id), scratch: null, clipsEnd: settings(app).clips_end_s,
    })
    return file.size / count / 6 / RATE
  }
  const live = [await mix(app), await stems(app)]
  await turnIntoAudio(app, () => {
    for (const name of ['Group menu', 'Freeze and flatten', 'Freeze its tracks']) app.press(name)
  })
  const again = openApp()
  assert(again.load(app.json()))
  again.samples = app.samples
  for (const one of [app, again]) {
    const frozen = [await mix(one), await stems(one)]
    for (const i of [0, 1]) assert(Math.abs(frozen[i] - live[i]) < 0.1, `${['the mix', 'a stem'][i]} takes ${frozen[i]} s frozen and ${live[i]} s live`)
  }
  const { frames, sides } = await listen(app)
  assert(frames > (live[0] + 1) * RATE, 'the render rings on for longer than the export')
  for (const side of sides) assert(side.slice(Math.round(live[0] * RATE) + 1).every((x) => Math.abs(x) <= 1e-5))
})

test('a choir sounds the same each time, after opening the song again and frozen', async () => {
  const app = song(false, 'Voices')
  assert.equal(app.json().project.tracks[2].instrument.kind, 113)
  const live = await listen(app)
  assert(live.sides[0].some((x) => Math.abs(x) > 0.1))
  const again = openApp()
  assert(again.load(app.json()))
  again.samples = app.samples
  assert.deepEqual(await listen(again), live)
  await turnIntoAudio(app, () => {
    app.press('Notes menu')
    app.press('Freeze and flatten')
    app.press('Freeze')
  })
  assert.equal(app.plan()[9], again.plan()[9] - 2)
  const apart = difference(live, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
})

test('a track with a Split sounds the same frozen, with a limiter in one branch that the others wait for', async () => {
  const app = song(false)
  const json = app.json()
  const audio = json.project.tracks[1]
  const [limiter, delay] = audio.effects
  // Three ranges of frequencies, the highest one turned down.
  const split = { ...delay, id: 150, kind: 55, params: [1, 3, 200, 1500, 8000, ...Array(16).fill(0)] }
  split.params[13] = -6
  audio.effects = [split, { ...limiter, branch: 1, params: [-12, 50] }, { ...delay, branch: 3 }]
  assert(app.load(json), 'the app refused the Split')
  const live = await listen(app)
  assert.equal(devices(app), 7)
  // Without the Split between them, the two sound different.
  const again = openApp()
  assert(again.load({ ...json, project: { ...json.project, tracks: json.project.tracks.map((track) => (track === audio ? { ...audio, effects: [limiter, delay] } : track)) } }))
  again.samples = app.samples
  assert(difference(live, await listen(again)) > -40)
  await turnIntoAudio(app, () => {
    app.press('Audio menu')
    app.press('Freeze and flatten')
    app.press('Freeze')
  })
  assert.equal(devices(app), 4)
  const apart = difference(live, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
})

// Live, a track's volume, pan and sends move ahead of its sound by the delay of its effects, here 5 ms. A render has none.
const AUTOMATED_DB = -55

test('a frozen group sounds as it did, and all of it comes back', async () => {
  const app = song()
  const [plan, live] = [app.plan(), await listen(app)]
  assert(live.sides[0].some((x) => Math.abs(x) > 0.1))
  await turnIntoAudio(app, () => {
    app.press('Group menu')
    app.press('Freeze and flatten')
    app.press('Freeze its tracks')
  })
  // Those of the group and the return.
  assert.equal(devices(app), 2)
  const frozen = await listen(app)
  assert(difference(live, frozen) < AUTOMATED_DB, `frozen and live differ by ${difference(live, frozen)} dB`)

  // Saved and opened again.
  const again = openApp()
  assert(again.load(app.json()))
  again.samples = app.samples
  assert.deepEqual(again.plan().subarray(14), app.plan().subarray(14))

  // The level stays live. A new tempo has the devices play, and the old one the render.
  app.press('Mute Return')
  assert(difference(live, await listen(app)) > -40)
  app.key(1, 122)
  const { project, ...rest } = app.json()
  assert(again.load({ ...rest, project: { ...project, bpm: 100 } }))
  assert.equal(devices(again), 6)

  app.press('Group menu')
  app.press('Freeze and flatten')
  app.press('Unfreeze its tracks')
  assert.deepEqual(app.plan().subarray(14), plan.subarray(14))
  app.key(1, 122)
  assert.equal(devices(app), 2)

  app.press('Audio menu')
  app.press('Freeze and flatten')
  app.press('Flatten to audio')
  assert(difference(live, await listen(app)) < AUTOMATED_DB)
  assert.deepEqual(app.json().project.tracks[1].effects, [])
})

test('a bass line with slides and accents sounds the same live, frozen and opened again', async () => {
  const app = openApp()
  app.import('Loop', { rate: RATE, channels: [new Float32Array(RATE)] })
  app.x.app_import_end(app.handle, 1, 500, 150)
  for (const name of ['Loop menu', 'Instrument', 'Bass line']) app.press(name)
  const json = app.json()
  assert.equal(json.project.tracks[0].instrument.kind, 112)
  json.project.clips = [{ ...json.project.clips[0], start: 0, offset: 0, dur: 2, sample: 50, tempo: 60 }]
  json.project.next_id = 200
  json.notes = [{ id: 50, notes: [0, 0.3125, 36, 1, 0, 0.25, 0.125, 48, 0.7, 0, 0.75, 0.3125, 39, 0.7, 0, 1, 0.125, 43, 1, 0] }]
  assert(app.load(json), 'the app refused the song')
  const live = await listen(app)
  assert(live.sides[0].some((x) => Math.abs(x) > 0.1))
  const again = openApp()
  assert(again.load(app.json()))
  assert.equal(difference(live, await listen(again)), -Infinity)
  await turnIntoAudio(app, () => {
    for (const name of ['Loop menu', 'Freeze and flatten', 'Freeze']) app.press(name)
  })
  assert.equal(devices(app), 0)
  const apart = difference(live, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
})

test('muted clips are silent in an export, and a freeze sounds as they do', async () => {
  const app = song()
  const live = await listen(app)
  app.key(1, 97)
  app.key(4, 109)
  assert(app.json().project.clips.every((clip) => clip.mute))
  assert.equal(difference(await listen(app), SILENCE), -Infinity)
  app.key(1, 122)
  assert.equal(difference(live, await listen(app)), -Infinity)
  const json = app.json()
  for (const i of [1, 2]) json.project.clips[i].mute = true
  assert(app.load(json))
  const some = await listen(app)
  assert(difference(live, some) > -30)
  await turnIntoAudio(app, () => {
    app.press('Group menu')
    app.press('Freeze and flatten')
    app.press('Freeze its tracks')
  })
  const apart = difference(some, await listen(app))
  assert(apart < AUTOMATED_DB, `frozen and live differ by ${apart} dB`)
})

test('muting a clip while it plays fades it out within a few milliseconds', () => {
  const app = openApp()
  const channels = [new Float32Array(2 * RATE).fill(0.5)]
  const sample = app.import('Level', { rate: RATE, channels })
  app.samples.set(sample, { rate: RATE, channels })
  app.x.app_import_end(app.handle, sample, 500, 150)
  const engine = engineFor(app)
  assert.equal(engine.plan(app.plan()), 0)
  // At 120 bpm.
  engine.x.bl_play(engine.handle, app.json().project.clips[0].start / 2 + 0.1)
  const heard = []
  const play = () => { for (let i = 0; i < 40; i++) { engine.render(128); heard.push(...engine.left) } }
  play()
  const at = heard.length
  app.key(1, 97)
  app.key(4, 109)
  assert.equal(engine.plan(app.plan()), 0)
  play()
  assert(heard[at - 1] > 0.1 && heard.at(-1) === 0, `${heard[at - 1]} and ${heard.at(-1)}`)
  const silent = heard.findIndex((x, i) => i > at && x === 0) - at
  const step = heard.slice(at).reduce((most, x, i) => Math.max(most, Math.abs(x - heard[at + i - 1])), 0)
  assert(silent > 48 && silent < 2400 && step < heard[at - 1] / 20, `silent after ${silent} frames, with a step of ${step}`)
})

test('bounced clips sound as they did', async () => {
  const app = song()
  const live = await listen(app)
  await turnIntoAudio(app, () => {
    app.key(1, 97)
    app.step(7, 2, 63245)
    app.step()
    app.press('Edit')
    app.press('Bounce in place')
  })
  assert.deepEqual(names(app), ['Group', 'Audio', 'Audio (bounced)', 'Notes', 'Notes (bounced)', 'Return'])
  const { tracks, clips } = app.json().project
  assert.deepEqual(clips.map((clip) => [clip.track, clip.start]), [[tracks[2].id, 0], [tracks[4].id, 0.5]])
  const apart = difference(live, await listen(app))
  assert(apart < AUTOMATED_DB, `bounced and live differ by ${apart} dB`)
  // One step.
  app.key(1, 122)
  assert.deepEqual(names(app), ['Group', 'Audio', 'Notes', 'Return'])
})

test('audio made from a track that changed meanwhile is not used, and leaves nothing behind', async () => {
  const app = song()
  const count = app.json().samples.length
  await turnIntoAudio(
    app,
    () => {
      app.press('Audio menu')
      app.press('Freeze and flatten')
      app.press('Freeze')
    },
    () => {
      app.press('Effects of Audio')
      app.press('+ Add')
      app.press('Movement')
      app.press('Phaser')
    },
  )
  assert.equal(devices(app), 7)
  assert.equal(app.json().samples.length, count)
})

test('a track is frozen and sounds the same when the one it follows goes on longer', async () => {
  const app = song(false)
  const json = app.json()
  const [, audio, notes] = json.project.tracks
  // A compressor, which leaves no sound behind that would make the first track the longer one.
  audio.effects = [{ ...audio.effects[0], kind: 2, key: notes.id, params: [-40, 8, 5, 80, 6, 0, 100, 20, 20000, 0] }]
  assert(app.load(json), 'the app refused the compressor')
  const live = await listen(app)
  await turnIntoAudio(app, () => {
    app.press('Audio menu')
    app.press('Freeze and flatten')
    app.press('Freeze')
  })
  assert(app.json().project.tracks[1].frozen)
  const apart = difference(live, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
})

/** Bass ducks under Kick, which has a limiter that delays it and ducks under Click. */
function duckingSong(before) {
  const app = openApp()
  const wave = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i * 0.06) * Math.exp(-(i % 12000) / 6000))
  const sample = app.import('Bass', { rate: RATE, channels: [wave] })
  app.samples.set(sample, { rate: RATE, channels: [wave] })
  app.x.app_import_end(app.handle, sample, 500, 150)
  app.press('Effects of Bass')
  for (const name of ['Compressor', 'Delay', 'Limiter']) {
    app.press('+ Add')
    if (GROUPS[name]) app.press(GROUPS[name])
    app.press(name)
  }
  const json = app.json()
  const { project } = json
  const [plain] = project.tracks
  const [compressor, delay, limiter] = plain.effects
  const track = (id, name, effects) => ({ ...plain, id, name, effects })
  // Deep and fast, so that it is easy to hear.
  const duck = (id, key) => ({ ...compressor, id, key, key_before: before, params: compressor.params.map((value, i) => [-40, 8, 5, 80][i] ?? value) })
  project.tracks = [
    track(101, 'Bass', [duck(130, 102), delay]),
    track(102, 'Kick', [limiter, duck(131, 103)]),
    track(103, 'Click', []),
  ]
  const [clip] = project.clips
  const window = (id, track, start, more) => ({ ...clip, id, track, start, name: `Clip ${id}`, ...more })
  project.clips = [
    window(120, 101, 0), window(121, 101, 2), window(122, 101, 4),
    ...[0.5, 1.5, 2.5, 3.5, 4.5, 6.5, 9].map((start, i) => window(140 + i, 102, start, { dur: 0.2 })), window(150, 103, 2.4, { dur: 0.3 }),
  ]
  project.next_id = 200
  assert(app.load(json), 'the app refused the song')
  return app
}

for (const before of [false, true]) {
  test(`a track that follows another ${before ? 'before' : 'after'} its effects sounds as it did, frozen, flattened and bounced`, async () => {
    const app = duckingSong(before)
    const live = await listen(app)
    // The keys can be heard at all.
    const json = app.json()
    for (const { effects } of json.project.tracks) for (const effect of effects) Object.assign(effect, { key: 0, key_before: false })
    const alone = duckingSong(before)
    assert(alone.load(json))
    alone.samples = app.samples
    assert(difference(live, await listen(alone)) > -20)

    const close = async (what) => {
      const apart = difference(live, await listen(app))
      assert(apart < -80, `${what} and live differ by ${apart} dB`)
    }
    await turnIntoAudio(app, () => {
      app.press('Bass menu')
      app.press('Freeze and flatten')
      app.press('Freeze')
    })
    await close('frozen')
    // Only as long as the bass itself sounds, although the kick goes on.
    const { tracks } = app.json().project
    assert(tracks[0].frozen && !tracks[0].frozen.outdated && tracks[0].frozen.seconds < 5 + 30)
    app.press('Bass menu')
    app.press('Freeze and flatten')
    app.press('Flatten to audio')
    await close('flattened')
    app.key(1, 122)
    app.key(1, 122)
    assert.equal(app.json().project.tracks[0].frozen, null)

    // One clip from the middle.
    await turnIntoAudio(app, () => {
      // The second one begins at beat 2, 408 from the left. Its name picks it.
      const lane = app.controls().find(({ name }) => name === 'Bass menu')
      for (const kind of [3, 4, 5]) app.step(kind, 0, 414 * 16, lane.y * 16)
      app.step(7, 2, 63245)
      app.step()
      app.press('Edit')
      app.press('Bounce in place')
    })
    assert.equal(names(app)[1], 'Bass (bounced)')
    assert.deepEqual(app.json().project.clips.filter(({ track }) => track === 101).map(({ start }) => start), [0, 4])
    await close('bounced')
  })
}

/** The song with clips in the launcher of two tracks: a loop and notes. */
function launcherSong() {
  const app = song(false)
  const json = app.json()
  const { project } = json
  const cell = (row, track, clip) => ({ row, track, clip: { offset: 0, gain: 1, fade_in: 0, fade_out: 0, once: false, ...clip } })
  project.rows = [{ id: 300, name: 'One' }]
  project.cells = [
    cell(300, 102, { id: 301, sample: project.clips[0].sample, name: 'Loop', dur: 0.5 }),
    cell(300, 103, { id: 302, sample: 51, name: 'Line', dur: 2, tempo: 60 }),
  ]
  project.next_id = 400
  json.notes.push({ ...json.notes[0], id: 51 })
  assert(app.load(json), 'the app refused the cells')
  return app
}

const freezeAll = (app) => turnIntoAudio(app, () => {
  app.press('Group menu')
  app.press('Freeze and flatten')
  app.press('Freeze its tracks')
})

/** What the engine says that tracks play, for the app. */
const report = (app, ...values) => {
  assert(lend(app.x, [Float64Array.from(values)], (ptr, n) => app.x.app_launches(app.handle, ptr, n)))
  app.step()
}

test('tracks with launcher clips are frozen, and a launched one sounds as it did before', async () => {
  const [live, app] = [launcherSong(), launcherSong()]
  const [before, saved] = [await listen(app), app.json().project]
  await freezeAll(app)
  assert.equal(devices(app), 2, 'only the effects of the group and the return are live')
  const apart = difference(before, await listen(app))
  assert(apart < -85, `frozen and live differ by ${apart} dB`)
  assert(app.load(app.json()), 'a saved song with both can be opened')

  const playing = [102, 301, 0, 0, 0, 0, 103, 302, 0, 0, 0, 0]
  const quiet = app.plan()
  const engines = [live, app].map((one) => ({ one, engine: engineFor(one) }))
  const heard = engines.map(({ one, engine }) => {
    if (one === app) assert.equal(engine.plan(quiet), 0)
    if (one === app) report(app, ...playing)
    assert.equal(engine.plan(one.plan()), 0)
    lend(engine.x, [new Float64Array(2)], (ptr, n) => assert.equal(engine.x.bl_launch(engine.handle, 1, 1, 300, 0, 0, 0, ptr, n), 0))
    const out = [[], []]
    const take = (blocks) => {
      for (let i = 0; i < blocks; i++) {
        engine.render(480)
        out[0].push(...engine.left)
        out[1].push(...engine.right)
      }
    }
    take(100)
    const sounding = out.map((side) => side.slice())
    // Back, and the app has the render again at the next report.
    lend(engine.x, [new Float64Array(2)], (ptr, n) => assert.equal(engine.x.bl_launch(engine.handle, 2, 5, 0, 0, 0, 0, ptr, n), 0))
    take(3)
    if (one === app) report(app)
    assert.equal(engine.plan(one.plan()), 0)
    take(300)
    return { sounding: { frames: sounding[0].length, sides: sounding }, out }
  })
  assert(heard[0].sounding.sides[0].some((x) => Math.abs(x) > 0.05), 'the cells are heard')
  assert.equal(difference(heard[0].sounding, heard[1].sounding), -Infinity)
  assert.deepEqual([...app.plan().slice(14)], [...quiet.slice(14)])
  // Then the song goes on from its render, without a jump.
  const { out: [left] } = heard[1]
  assert(left.slice(-120000).some((x) => Math.abs(x) > 0.02) && left.every(Number.isFinite))
  let [most, jump] = [0, 0]
  heard[0].out[0].forEach((x, i, all) => { if (i) most = Math.max(most, Math.abs(x - all[i - 1])) })
  left.forEach((x, i) => { if (i) jump = Math.max(jump, Math.abs(x - left[i - 1])) })
  assert(jump <= most * 1.2, `a step of ${jump}, and ${most} without freezing`)

  app.press('Group menu')
  app.press('Freeze and flatten')
  app.press('Unfreeze its tracks')
  assert.deepEqual({ ...app.json().project, next_id: 0 }, { ...saved, next_id: 0 })
})

test('an export fades the sides of the crossfader, by hand and along its lane', async () => {
  const app = song(false)
  const json = app.json()
  // Two tracks straight into the main track, so that the mix is their sum.
  json.project.tracks = json.project.tracks.filter(({ kind }) => kind === 0).map((track) => ({ ...track, group: 0, sends: [] }))
  const sounding = (sides, more, silent = []) => {
    const tracks = json.project.tracks.map((track, i) => ({ ...track, gain: silent.includes(i) ? 0 : track.gain, ...(sides[i] && { side: sides[i] }) }))
    assert(app.load({ ...json, project: { ...json.project, tracks, ...more } }), 'the app refused the song')
    return listen(app)
  }
  const [a, b] = [await sounding([], {}, [1]), await sounding([], {}, [0])]
  // The end is cut where it is quieter than -100 dB, sooner for one alone.
  const frames = Math.max(a.frames, b.frames)
  const mixed = (gains) => ({ frames, sides: [0, 1].map((side) => Float64Array.from({ length: frames }, (_, i) => {
    const [p, q] = gains(i)
    return (a.sides[side][i] ?? 0) * p + (b.sides[side][i] ?? 0) * q
  })) })
  for (const [curve, place, p, q] of [['Even', 0.5, Math.SQRT1_2, Math.SQRT1_2], ['Cut', 0.95, 0.5, 1], ['Slow', 0.25, 0.75, 0.25], ['Slow', 1, 0, 1]]) {
    const apart = difference(await sounding(['A', 'B'], { crossfader: { place, curve } }), mixed(() => [p, q]))
    assert(apart < -95, `${curve} at ${place} is ${apart} dB apart`)
  }
  const lane = { target: 0, param: 2, points: [{ beat: 0, value: 0 }, { beat: 4, value: 1 }] }
  const { bpm } = json.project
  const beats = ((Array.isArray(bpm) ? bpm[0].bpm : bpm) / 60) / RATE
  const way = (i) => Math.min(1, ((i + 1) * beats) / 4)
  const led = await sounding(['A', 'B'], { crossfader: { place: 0.5, curve: 'Slow' }, main_lanes: [lane] })
  assert(difference(led, mixed((i) => [1 - way(i), way(i)])) < -90, `the lane is ${difference(led, mixed((i) => [1 - way(i), way(i)]))} dB apart`)
})

test('an export has the automation of a linked fader on each of its tracks', async () => {
  const app = song(false)
  const json = app.json()
  const tracks = json.project.tracks.filter(({ kind }) => kind === 0).map((track) => ({ ...track, group: 0, sends: [] }))
  const id = json.project.next_id
  const points = [{ beat: 0, value: 0 }, { beat: 4, value: 1.5 }]
  const sounding = (more) => {
    assert(app.load({ ...json, project: { ...json.project, tracks, next_id: id + 1, ...more } }), 'the app refused the song')
    return listen(app)
  }
  // The same lane on the volume of every track, which are all at one level.
  const level = tracks[0].gain
  const linked = await sounding({ tracks: tracks.map((track) => ({ ...track, gain: level })), links: [{ id, name: 'All', colour: 0, tracks: tracks.map((track) => track.id) }], main_lanes: [{ target: id, param: 0, points }] })
  const lanes = [{ target: 0, param: 0, points: points.map((x) => ({ ...x, value: x.value * level })) }]
  const single = await sounding({ tracks: tracks.map((track) => ({ ...track, lanes })) })
  assert(linked.sides[0].some((x) => Math.abs(x) > 0.01), 'nothing is heard')
  assert(difference(linked, single) < -90, `they are ${difference(linked, single)} dB apart`)
})

test('a frozen group with sides in it sounds as it did, and still fades', async () => {
  const app = song(false)
  const json = app.json()
  const { project } = json
  const main_lanes = [{ target: 0, param: 2, points: [{ beat: 0, value: 0 }, { beat: 3, value: 1 }] }]
  for (const [inside, outside] of [[['A', 'B'], null], [[null, null], 'A']]) {
    const tracks = project.tracks.map((track) => {
      const side = track.id === 101 ? outside : { 102: inside[0], 103: inside[1] }[track.id]
      return side ? { ...track, side } : track
    })
    assert(app.load({ ...json, project: { ...project, tracks, main_lanes } }), 'the app refused the song')
    const live = await listen(app)
    await turnIntoAudio(app, () => {
      app.press('Group menu')
      app.press('Freeze and flatten')
      app.press('Freeze its tracks')
    })
    const apart = difference(live, await listen(app))
    assert(apart < AUTOMATED_DB, `frozen and live differ by ${apart} dB`)
  }
})
