// Tidying up a messy song with the real app and engine: node --test web/tidy.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { runTidyJob, sameSides } from './tidy.js'
import { chunks, drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const load = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [appModule, engineModule] = await Promise.all([load('app'), load('engine')])
const encode = (text) => new TextEncoder().encode(text)
const decode = (data) => new TextDecoder().decode(data)

function openApp() {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  const samples = new Map()
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](h, ...args, ptr, length))
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 1_000_000_000n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(h, now, kind, mods, a, b, ptr, length))
  }
  const controls = () => {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(h, names, 65536)
    const count = x.read_surface_controls(h, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    return Array.from({ length: count }, (_, i) => {
      const at = i * STRIDE.control
      const [left, top, w, tall] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      const from = view.getUint32(at + A11Y.labelAt, true)
      const name = decode(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true)))
      return { name, x: left + w / 2, y: top + tall / 2 }
    })
  }
  const app = {
    samples,
    names: () => controls().map((one) => one.name),
    press(name) {
      const found = controls().findLast((one) => one.name === name)
      assert(found, `there is no "${name}" among ${app.names().join(', ')}`)
      for (const kind of [3, 4, 5]) step(kind, 0, found.x * 16, found.y * 16)
      step()
    },
    undo: () => step(7, 1, 122),
    add(name, sample) {
      const { rate, channels } = sample
      const id = lend(x, [encode(name)], (ptr, n) => x.app_import_begin(h, ptr, n, rate, channels.length, channels[0].length))
      for (const { parts } of chunks(channels)) lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => x.app_import_feed(h, id, ...slices))
      samples.set(id, sample)
      return id
    },
    place: (id) => assert(x.app_import_end(h, id, -1, -1)),
    save: () => JSON.parse(decode(read('app_save', Uint8Array))),
    load: (json) => assert(lend(x, [encode(JSON.stringify(json))], (ptr, n) => x.app_load(h, ptr, n))),
    host: {
      job: () => decode(read('app_tidy_job', Uint8Array)),
      read: async (id) => samples.get(id),
      add: async (name, sample) => app.add(name, sample),
      drop: (id) => x.app_import_cancel(h, id),
      keep: async () => {},
      done: (ids) => !!lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_tidy_done(h, ptr, n)),
    },
    /** Does the job that the app asked for. */
    async work() {
      assert(drainEffects(x, h).some(([effect]) => effect === 296), 'the app asked for nothing')
      await runTidyJob(app.host)
      step()
    },
    async listen() {
      const plan = read('app_plan', Float64Array, 0)
      const engine = new Engine(engineModule, RATE)
      for (const id of planSamples(plan)) {
        const { channels } = samples.get(id)
        assert(engine.begin(id, channels.length, channels[0].length))
        for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
      }
      const { blocks } = await renderMix(engine, plan, RATE)
      return [0, 1].map((side) => blocks.flatMap((block) => [...block[side]]))
    },
  }
  return app
}

const tone = (hz) => Float32Array.from({ length: 2 * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / RATE))

test('a messy song is tidied up in one step and sounds the same', async () => {
  const app = openApp()
  const [kick, wide, vocal] = [
    app.add('Kick01', { rate: RATE, channels: [tone(80), tone(80)] }),
    app.add('Room', { rate: RATE, channels: [tone(210), tone(330)] }),
    app.add('Vocal take', { rate: RATE, channels: [tone(440)] }),
  ]
  app.place(kick)
  const saved = app.save()
  const { project } = saved
  const [plain] = project.tracks
  const [part] = project.clips
  const track = (id, name, more) => ({ ...plain, id, name, colour: 4, instrument: null, effects: [], sends: [], lanes: [], ...more })
  const clip = (id, on, sample, start, more) => ({ ...part, id, track: on, sample, start, dur: 1, ...more })
  const echo = [0.25, 40, 100, 8000, 0, 30]
  const effect = (id, on) => ({ id, kind: 3, on, params: echo, samples: [], plugin: null, key: 0, key_before: false, motions: [], original: null })
  const lane = { target: 0, param: 1, points: [{ beat: 0, value: -0.5 }, { beat: 3, value: 0.5 }] }
  project.next_id = 1000
  project.tracks = [
    track(101, 'Audio 1', { pan: 0.4, lanes: [lane] }),
    track(102, 'Audio 2', { pan: -0.3, effects: [effect(201, false)], sends: [{ id: 110, to: 105, gain: 0.5 }] }),
    track(103, 'MIDI 3'),
    track(104, 'Pumped', { effects: [effect(202, true)] }),
    track(105, 'Echo', { kind: 2, effects: [effect(203, true)] }),
    track(106, 'Unused', { kind: 2 }),
  ]
  project.clips = [
    // The first two begin together, so only one is heard; the third begins 2 ms before the first ends.
    clip(301, 102, kick, 0, { dur: 0.25 }), clip(302, 102, kick, 0), clip(303, 102, kick, 1.996, { offset: 1 }),
    clip(304, 101, vocal, 1), clip(305, 104, wide, 0, { dur: 1.5, name: 'Room' }),
  ]
  app.load(saved)
  const made = app.save().project
  const before = await app.listen()

  app.press('Project menu')
  app.press('Project')
  app.press('Tidy up…')
  await app.work()
  const list = app.names()
  for (const line of ['MIDI 3: an empty track', 'Unused: a return without a send', 'Audio 2: Delay is switched off', 'Audio 2: a clip behind others, never heard', 'Audio 2: an overlap under 5 ms', 'Kick01: both sides are the same']) {
    assert(list.includes(line), `"${line}" is not in ${list.join(', ')}`)
  }
  assert(!list.some((line) => line.startsWith('Room')))
  app.press('Drums, bass, chords, melody, voice and effects below each other')
  app.press('Tidy up')
  await app.work()

  const { tracks, clips } = app.save().project
  assert.deepEqual(tracks.map((one) => one.name), ['Kick', 'Voice', 'Pumped', 'Echo'])
  assert.deepEqual([tracks[0].effects.length, clips.length, tracks[1].lanes.length], [0, 4, 1])
  const now = clips.filter((one) => one.track === 102).map((one) => app.samples.get(one.sample).channels.length)
  assert.deepEqual(now, [1, 1])
  const after = await app.listen()
  let worst = 0
  for (const side of [0, 1]) {
    assert.equal(after[side].length, before[side].length)
    for (let i = 0; i < before[side].length; i++) worst = Math.max(worst, Math.abs(before[side][i] - after[side][i]))
  }
  assert(Math.max(...before[0].slice(0, RATE)) > 0.05, 'the song is silent')
  assert(worst <= 1e-6, `it differs by ${20 * Math.log10(worst)} dB`)
  app.undo()
  assert.deepEqual(app.save().project.tracks, made.tracks)
  assert.deepEqual(app.save().project.clips, made.clips)
})

test('sides are the same within -120 dB, and a mono file has only one', () => {
  const left = tone(100)
  assert(sameSides({ channels: [left, left.slice()] }))
  assert(!sameSides({ channels: [left, left.map((value) => value + 1e-5)] }))
  assert(!sameSides({ channels: [left, left.map(() => NaN)] }))
  assert(!sameSides({ channels: [left] }))
})

test('all mono copies are on their way to the store before the page can ask for one', async () => {
  const left = tone(100)
  const asked = []
  let next = 10
  let open = true
  const work = runTidyJob({
    job: () => (open ? '{"turn":1,"make":true,"samples":[1,2,3],"names":["a","b","c"]}' : ''),
    read: async () => ({ rate: RATE, channels: [left, left] }),
    add: async () => next++,
    drop: assert.fail,
    // Storing takes long; the song asks for its new files meanwhile.
    keep: (id) => (asked.push(id), new Promise((done) => setTimeout(done, 20))),
    done: () => { open = false; setTimeout(() => assert.deepEqual(asked, [10, 11, 12])); return true },
  })
  await work
  assert.deepEqual(asked, [10, 11, 12])
})

test('closing the window drops the copies that were made', async () => {
  const left = tone(100)
  const dropped = []
  let open = true
  await runTidyJob({
    job: () => (open ? '{"turn":1,"make":true,"samples":[1,2],"names":["a","b"]}' : ''),
    read: async () => ({ rate: RATE, channels: [left, left] }),
    add: async () => ((open = false), 9),
    drop: (id) => dropped.push(id),
    keep: assert.fail,
    done: assert.fail,
  })
  assert.deepEqual(dropped, [9])
})
