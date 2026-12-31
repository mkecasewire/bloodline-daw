// Saving a song as a REAPER project with the real app and engine: node --test web/reaper-export.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { matchReaper, reaperProject } from './reaper.js'
import { floatWav, saveReaper, savedNote } from './reaper-export.js'
import { renderPart } from './render-worker.js'
import { drainEffects, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const engine = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const module = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)

/** The app on a surface that is never shown. */
function openApp() {
  const x = instantiate(module)
  const handle = x.open_surface(1440, 900, 0)
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 1_000_000_000n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, mods, a, b, ptr, length))
  }
  /** Presses a control by the name that a screen reader gives it. */
  function press(name) {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    let place
    for (let i = 0; i < count; i++) {
      const at = i * STRIDE.control
      const from = view.getUint32(at + A11Y.labelAt, true)
      if (decode(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true))) !== name) continue
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      place = [(left + w / 2) * 16, (top + h / 2) * 16]
    }
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    assert(place, `there is no "${name}"`)
    for (const kind of [3, 4, 5]) step(kind, 0, ...place)
    step()
  }
  return {
    x, handle, press, step,
    import(name, { rate, channels }) {
      const id = lend(x, [encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      assert(id && lend(x, [channels[0], channels[1] ?? channels[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    json: () => JSON.parse(decode(read('app_save', Uint8Array))),
    load: (json) => lend(x, [encode(JSON.stringify(json))], (ptr, n) => x.app_load(handle, ptr, n)),
    asked: (effect) => drainEffects(x, handle).filter(([one]) => one === effect).map(([, argument]) => argument),
    save: {
      plan: () => JSON.parse(decode(read('app_reaper_save_plan', Uint8Array)) || 'null'),
      input: (place) => read('app_reaper_save_input', Float64Array, place),
      rendered: (place, seconds) => x.app_reaper_save_rendered(handle, place, seconds),
      text: () => read('app_reaper_save_text', Uint8Array),
    },
  }
}

const KICK = { rate: 44100, channels: [Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i * 0.05) * Math.exp(-i / 9000))] }
const PAD = { rate: RATE, channels: [0, 1].map((side) => Float32Array.from({ length: 2 * RATE }, (_, i) => 1.5 * Math.sin(i * (0.01 + side / 100)))) }

/** Two recordings and an instrument, some of it in a group, with a return. */
function song() {
  const app = openApp()
  const samples = new Map([[app.import('Kick.wav', KICK), KICK], [app.import('Pad', PAD), PAD]])
  const [kick, pad] = samples.keys()
  for (const id of samples.keys()) app.x.app_import_end(app.handle, id, 500, 150)
  app.press('Kick.wav menu')
  app.press('Instrument')
  app.press('Synth')
  const json = app.json()
  const { project } = json
  const [plain] = project.tracks
  const track = (id, name, more) => ({ ...plain, id, name, instrument: null, effects: [], sends: [], lanes: [], ...more })
  project.name = 'Night: "take 2"'
  project.tracks = [
    track(101, 'Band', { kind: 1, gain: 0.5 }),
    track(102, 'Kick', { group: 101, pan: -0.25, sends: [{ id: 110, to: 105, gain: 0.5 }] }),
    track(103, 'Keys', { group: 101, instrument: plain.instrument, gain: 0.75 }),
    track(104, 'Pad', { mute: true }),
    track(105, 'Echo', { kind: 2 }),
  ]
  const [clip] = project.clips
  const window = (id, track, sample, start, dur, more) => ({ ...clip, id, track, sample, start, dur, offset: 0, name: `Clip ${id}`, ...more })
  project.clips = [
    window(120, 102, kick, 0, 0.75), window(121, 102, kick, 4, 0.5, { offset: 0.25, gain: 0.5, fade_out: 0.125 }),
    window(122, 103, 50, 2, 4, { tempo: 60, stretch_mode: 0 }), window(123, 104, pad, 8, 2),
  ]
  project.next_id = 200
  json.notes = [{ id: 50, notes: [0, 1, 57, 0.8, 0, 2, 1, 64, 0.6, 0] }]
  assert(app.load(json), 'the app refused the song')
  return { app, samples }
}

/** Opens the panel, presses Save and does the page's part. */
async function save({ app, samples }, { signal, onProgress, ...more } = {}) {
  app.press('Project menu')
  app.press('Save and send')
  app.press('REAPER project…')
  app.press('Save')
  assert.deepEqual(app.asked(287), [0])
  return saveReaper({
    app: app.save, rate: RATE, sample: async (id) => samples.get(id), load: async (id) => samples.get(id),
    make: async (job) => ({ channels: await renderPart({ ...job, wasm: engine }) }), ...more,
  }, onProgress, signal)
}

/** The parts of a WAV file with 32-bit float samples. */
async function readWav(blob) {
  const view = new DataView(await blob.arrayBuffer())
  assert.equal(view.getUint16(20, true), 3)
  assert.equal(view.getUint32(4, true), view.byteLength - 8)
  assert.equal(view.getUint32(54, true), view.byteLength - 58)
  const sides = view.getUint16(22, true)
  const frames = (view.byteLength - 58) / 4 / sides
  assert.equal(view.getUint32(46, true), frames)
  return {
    rate: view.getUint32(24, true),
    channels: Array.from({ length: sides }, (_, side) => Float32Array.from({ length: frames }, (_, i) => view.getFloat32(58 + (i * sides + side) * 4, true))),
  }
}

/** Reads the ZIP the way our own import does, up to the song it makes. */
async function reopen(file) {
  const { name, bytes, files } = await reaperProject([new File([file], 'song.zip')])
  const app = openApp()
  const { x, handle } = app
  assert(lend(x, [encode(name), bytes], (...slices) => x.app_reaper_open(handle, ...slices)), 'the project was refused')
  const paths = JSON.parse(decode(pull(x, Uint8Array, (ptr, length) => x.app_reaper_needs(handle, ptr, length))))
  const found = matchReaper(files, paths)
  const sounds = await Promise.all(found.map((one) => one && readWav(one)))
  lend(x, [Uint8Array.from(found, (one) => (one ? 1 : 0))], (ptr, length) => x.app_reaper_found(handle, ptr, length))
  app.press('Import')
  const ids = Uint32Array.from(sounds, (sound, i) => (sound ? app.import(paths[i], sound) : 0))
  assert(lend(x, [ids], (ptr, length) => x.app_reaper_build(handle, ptr, length)), 'the project was not built')
  return { name, paths, sounds, project: app.json().project, text: decode(bytes) }
}

test('the ZIP opens as the same song, with every recording bit for bit', async () => {
  const one = song()
  const parts = []
  const { file, name, missing } = await save(one, { onProgress: (part) => parts.push(part) })
  assert.equal(name, 'Night_ _take 2_ REAPER.zip')
  assert.deepEqual(missing, [])
  assert(parts.every((part, i) => part >= (parts[i - 1] ?? 0) && part <= 1), 'the progress goes back')

  const { paths, sounds, project, text } = await reopen(file)
  assert.deepEqual(paths, ['Media/01 Kick.wav', 'Media/02 Keys rendered.wav', 'Media/03 Pad.wav'])
  assert.deepEqual([sounds[0], sounds[2]], [KICK, PAD])
  assert.deepEqual(project.tracks.map(({ name, kind, gain, pan, mute }) => [name, kind, gain, pan, mute]), [
    ['Band', 1, 0.5, 0, false], ['Kick', 0, 1, -0.25, false], ['Keys', 0, 0.75, 0, false], ['Keys (original)', 0, 1, 0, true], ['Pad', 0, 1, 0, true], ['Echo', 2, 1, 0, false],
  ])
  const band = project.tracks[0].id
  assert.deepEqual(project.tracks.map(({ group }) => group === band), [false, true, true, true, false, false])
  const clips = project.clips.filter(({ track }) => track === project.tracks[1].id).sort((a, b) => a.start - b.start)
  assert.deepEqual(clips.map(({ name, start, offset, dur, gain, fade_out }) => [name, start, offset, dur, gain, fade_out]), [
    ['Clip 120', 0, 0, 0.75, 1, 0], ['Clip 121', 4, 0.25, 0.5, 0.5, 0.125],
  ])
  // The notes are there too, and the synth is heard from the first of them on.
  assert.match(text, /E 0 90 39 66\n/)
  const { channels: [left] } = sounds[1]
  const loudest = (from, to) => left.subarray(from * RATE, to * RATE).reduce((most, v) => Math.max(most, Math.abs(v)), 0)
  assert(loudest(0, 0.99) < 1e-4 && loudest(1, 2) > 0.1 && loudest(2, 3) > 0.01)
})

test('a missing recording is named, and the rest is saved', async () => {
  const one = song()
  const [kick] = one.samples.keys()
  const { file, name, missing } = await save(one, { sample: async (id) => (id === kick ? undefined : one.samples.get(id)) })
  assert.deepEqual(missing, ['Kick.wav'])
  assert.equal(savedNote(name, missing), 'Saved Night_ _take 2_ REAPER.zip without a missing recording: Kick.wav.')
  const { sounds, project } = await reopen(file)
  assert.equal(sounds[0], undefined)
  assert.equal(project.clips.filter(({ track }) => track === project.tracks[1].id).length, 0)
  assert.deepEqual(project.clips.map(({ name, track }) => [name, project.tracks.find(({ id }) => id === track).name]), [['Keys', 'Keys'], ['Clip 122', 'Keys (original)'], ['Clip 123', 'Pad']])
  assert.equal(savedNote('A.zip', ['a', 'b', 'c', 'd', 'e']), 'Saved A.zip without 5 missing recordings: a, b, c and 2 more.')
})

test('it can be stopped, and says why a track cannot be rendered', async () => {
  const stop = new AbortController()
  await assert.rejects(save(song(), { signal: stop.signal, onProgress: () => stop.abort() }), { name: 'AbortError' })
  await assert.rejects(save(song(), { make: async () => ({ error: 'there is not enough memory' }) }), /not enough memory/)
})

test('a WAV file has whole pieces and the rate of the recording', async () => {
  const long = { rate: 96000, channels: [0, 1].map((side) => Float32Array.from({ length: 600001 }, (_, i) => (i % 1000) / 1000 - side)) }
  assert.deepEqual(await readWav(floatWav(long)), long)
})
