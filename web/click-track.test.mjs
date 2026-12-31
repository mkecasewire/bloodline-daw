// The click for the band in the real app and engine. Run after `node tools/build.mjs`: node --test web/click-track.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { CLICK_NAME, makeClick, playMiddle, withoutClicks } from './click-track.js'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const engineModule = new WebAssembly.Module(wasm)
const encode = (value) => new TextEncoder().encode(value)
const decode = (data) => new TextDecoder().decode(data)

/** An app that nobody sees, with 14 s of a steady 0.25 on both sides. The song is 4/4, then 7/8, and slides from 120 to 90. */
function openApp(level = 0.25) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  function step(kind = 0, a = 0, b = 0) {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, 0, a, b, ptr, length))
  }
  function press(...path) {
    for (const wanted of path) {
      step()
      const names = x.blood_alloc(65536, 16) >>> 0
      const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
      const text = new Uint8Array(x.memory.buffer, names, x.read_surface_names(handle, names, 65536))
      const view = new DataView(x.memory.buffer, nodes, 500 * STRIDE.control)
      const found = Array.from({ length: x.read_surface_controls(handle, nodes, 500) }, (_, i) => i * STRIDE.control).findLast((at) => {
        const from = view.getUint32(at + A11Y.labelAt, true)
        return decode(text.slice(from, from + view.getUint32(at + A11Y.labelLen, true))) === wanted
      })
      assert(found !== undefined, `there is no "${wanted}"`)
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(found + A11Y.x + k, true))
      for (const kind of [3, 4, 5]) step(kind, (left + w / 2) * 16, (top + h / 2) * 16)
      now += 1_000_000_000n
      step()
    }
  }
  function add(name, sample) {
    const id = lend(x, [encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, sample.rate, 1, sample.channels[0].length))
    assert(id && lend(x, [sample.channels[0], sample.channels[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
    samples.set(id, sample)
    return id
  }
  const json = () => JSON.parse(decode(read('app_save', Uint8Array)))
  const app = {
    x, handle, samples, press, add, json,
    load: (song) => assert(lend(x, [encode(JSON.stringify(song))], (ptr, n) => x.app_load(handle, ptr, n))),
    plan: () => read('app_plan', Float64Array, 0),
    done: () => x.app_click_track_state(handle, 2, 1, 0, 0),
    clicks: () => [...read('app_click_tracks', Uint32Array)],
    make: () => makeClick({
      ui: () => ({ exports: x, handle }),
      rate: RATE,
      request: (rate) => JSON.parse(decode(read('app_click_track_plan', Uint8Array, rate)) || 'null'),
      readPlan: async () => withoutClicks(app.plan(), app.clicks()),
      load: async (id) => samples.get(id),
      make: async (job) => ({ song: await playMiddle({ ...job, wasm }) }),
      async keep(name, sample) {
        assert.equal(name, CLICK_NAME)
        assert(x.app_click_track_place(handle, add(name, sample)))
      },
    }),
  }
  add('Steady', { rate: RATE, channels: [new Float32Array(14 * RATE).fill(level)] })
  assert(x.app_import_end(handle, 1, -1, -1))
  const song = json()
  Object.assign(song.project, {
    bpm: [{ beat: 0, bpm: 120, ramp: false }, { beat: 16, bpm: 120, ramp: false }, { beat: 30, bpm: 90, ramp: true }],
    beats_per_bar: [{ bar: 0, beats: 4 }, { bar: 4, beats: 7, value: 8 }],
  })
  app.load(song)
  return app
}

/** The sides of a WAV file of 24 bits, from -1 to 1. */
async function sidesOf(blob) {
  const file = Buffer.from(await blob.arrayBuffer())
  assert.equal(file.toString('latin1', 36, 40), 'data')
  const [sides, frames] = [file.readUInt16LE(22), file.readUInt32LE(40) / 3 / file.readUInt16LE(22)]
  return Array.from({ length: sides }, (_, side) => Float32Array.from({ length: frames }, (_, i) => file.readIntLE(44 + (i * sides + side) * 3, 3) / 2 ** 23))
}

async function mixOf(app, plan) {
  const engine = new Engine(engineModule, RATE)
  for (const [id, { channels }] of app.samples) {
    assert(engine.begin(id, 1, channels[0].length))
    for (let at = 0; at < channels[0].length; at += 16384) engine.write(id, at, [channels[0].subarray(at, at + 16384)])
  }
  return renderMix(engine, plan, RATE)
}

test('the click is that of the metronome on every frame, through 4/4, 7/8 and a slide of the tempo', async () => {
  const app = openApp(0)
  app.press('Export…', 'Click for the band…', 'None', 'Nothing', 'Make the click')
  const { file, name, note } = await app.make()
  assert.equal(name, 'Untitled click.wav')
  assert.equal(note, 'Saved Untitled click.wav.')
  const [click, ...more] = await sidesOf(file)
  assert.equal(more.length, 0)
  const plan = app.plan()
  plan[3] = 1
  const engine = new Engine(engineModule, RATE)
  assert.equal(engine.plan(plan), 0)
  assert(engine.x.bl_play(engine.handle, 0))
  let [worst, loud] = [0, 0]
  for (let at = 0; at + 4096 <= 14 * RATE; at += 4096) {
    engine.render(4096)
    for (let i = 0; i < 4096; i++) {
      // The metronome has a level of 0.4.
      worst = Math.max(worst, Math.abs(engine.left[i] * (0.45 / 0.4) - click[at + i]))
      loud = Math.max(loud, engine.left[i])
    }
  }
  assert.ok(loud > 0.2, String(loud))
  assert.ok(worst < 1e-5, String(worst))
})

test('click left and song right stay apart, and the song begins where the count-in ends', async () => {
  const app = openApp()
  app.press('Export…', 'Click for the band…', 'Click left, song right', 'Count every bar', 'Make the click')
  const { file, note } = await app.make()
  assert.match(note, /The song begins 2\.000 s into it/)
  const [left, right] = await sidesOf(file)
  assert.equal(right.findIndex((x) => x !== 0), 2 * RATE)
  // Nothing of the click or the voice is in the steady sound of the song.
  const song = right.subarray(2 * RATE + 200, 16 * RATE - 200)
  assert.ok(song.every((x) => Math.abs(x - song[0]) < 1e-6) && song[0] > 0.1)
  app.done()
  // Nothing of the song is left: between two clicks without a word it is silent.
  app.press('Nothing', 'Make the click')
  const [alone] = await sidesOf((await app.make()).file)
  assert.ok(alone.subarray(2 * RATE + 5000, 2 * RATE + 20000).every((x) => x === 0))
  assert.ok(left.some((x) => x > 0.3) && left.every((x) => Math.abs(x) < 1))
})

test('a click track that is heard in the app is not in the mix', async () => {
  const app = openApp()
  const before = await mixOf(app, withoutClicks(app.plan(), app.clicks()))
  app.press('Export…', 'Click for the band…', 'A track in the song', 'Make the click')
  await app.make()
  const song = app.json()
  const track = song.project.tracks.at(-1)
  assert.equal(track.mute, true)
  assert.deepEqual(app.clicks(), [track.id])
  // Somebody turns it on, and the recording is still the click after the song is opened again.
  track.mute = false
  app.load(song)
  assert.deepEqual(app.clicks(), [track.id])
  const heard = await mixOf(app, app.plan())
  const mix = await mixOf(app, withoutClicks(app.plan(), app.clicks()))
  assert.ok(heard.peak > mix.peak + 0.1)
  assert.equal(mix.frames, before.frames)
  for (const [i, [left, right]] of mix.blocks.entries()) {
    assert.deepEqual(left, before.blocks[i][0])
    assert.deepEqual(right, before.blocks[i][1])
  }
})
