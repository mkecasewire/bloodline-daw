// The kits of the drum machine with the real app and engine: node --test web/drum-kits.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createBuiltin, renderBuiltin } from './builtin.js'
import { packProject, unpackProject } from './bundle.js'
import { Engine } from './engine.js'
import { chunks, drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const PLACE = 77
const FORGET = 23
const load = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await load('engine')
const appModule = await load('app')
const engine = instantiate(engineModule)

/** The app with a host that makes the sounds it asks for, without a page or a connection. */
function openApp() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  const reports = []
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const json = () => JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  const step = (kind = 0, mods = 0, a = 0) => {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, mods, a, 0, ptr, length))
  }
  const builtin = createBuiltin({
    ui: () => ({ exports: x, handle, wake: step }),
    rate: () => RATE,
    preview: () => {},
    select() {},
    async importSample(name, { rate, channels }) {
      const id = lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      assert(id)
      for (const { parts } of chunks(channels)) assert(lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    cancel: (id) => x.app_import_cancel(handle, id),
    keep: (id, sample) => samples.set(id, sample),
    samples: () => json().samples,
    read: async (id) => samples.get(id),
    report: (text) => reports.push(text),
    status() {},
    make: async (request, rate) => renderBuiltin(engine, request, rate),
  })
  step()
  return {
    samples,
    reports,
    json,
    step,
    plan: () => read('app_plan', Float64Array, 0),
    load: (song) => lend(x, [new TextEncoder().encode(JSON.stringify(song))], (ptr, n) => x.app_load(handle, ptr, n)),
    run(name) {
      assert(lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_run(handle, ptr, n)), `no command "${name}"`)
      step()
    },
    /** Does what the app asked for since. */
    async work() {
      for (const [effect, argument] of drainEffects(x, handle)) {
        if (effect === PLACE) await builtin.place(argument)
        if (effect === FORGET) samples.delete(argument)
      }
      step()
    },
  }
}

async function listen(app) {
  const player = new Engine(engineModule, RATE)
  for (const id of planSamples(app.plan())) {
    const { channels } = app.samples.get(id)
    assert(player.begin(id, channels.length, channels[0].length))
    for (let at = 0; at < channels[0].length; at += 16384) player.write(id, at, channels.map((data) => data.subarray(at, at + 16384)))
  }
  const { blocks } = await renderMix(player, app.plan(), RATE)
  return [0, 1].map((side) => Float32Array.from(blocks.flatMap((block) => [...block[side]])))
}

test('a song with four kits is made, exported, saved and opened', async (t) => {
  const app = openApp()
  const kits = ['Trap', 'Rock', 'Lo-fi', 'Percussion']
  const start = performance.now()
  for (const kit of kits) {
    app.run('Add instrument track')
    app.run(`Use drum kit: ${kit}`)
    await app.work()
  }
  const made = performance.now() - start
  assert.deepEqual(app.reports, [])
  const song = app.json()
  const machines = song.project.tracks.map((track) => track.instrument)
  assert.equal(machines.length, 4)
  for (const { samples } of machines) assert.equal(samples.filter(Boolean).length, 16)

  // Each machine plays all of its pads in turn, in a bar of its own.
  song.notes = song.project.tracks.map((_, i) => ({ id: 1000 + i, notes: Array.from({ length: 16 }, (_, pad) => [pad / 4, 0.25, 36 + pad, 1, 0]).flat() }))
  song.project.clips = song.project.tracks.map((track, i) => ({
    id: 1500 + i, track: track.id, sample: 1000 + i, name: 'Pads', start: i * 4, offset: 0, dur: 4, gain: 1, fade_in: 0, fade_out: 0,
    tempo: 60, pitch: 0, cross_in: 0, cross_out: 0, line: [],
  }))
  song.project.next_id = 2000
  assert(app.load(song), 'the app refused the song')
  const mix = await listen(app)
  for (const side of mix) {
    assert(side.every((v) => Number.isFinite(v) && Math.abs(v) < 1))
    for (let bar = 0; bar < 4; bar++) assert(Math.max(...side.subarray(bar * 96000, bar * 96000 + 4800).map(Math.abs)) > 0.05, `bar ${bar + 1} is silent`)
  }

  const began = performance.now()
  const file = await packProject(new TextEncoder().encode(JSON.stringify(app.json())), app.samples)
  const packed = performance.now() - began
  t.diagnostic(`${app.samples.size} sounds made in ${made.toFixed(0)} ms; ${(file.size / 1e6).toFixed(2)} MB saved in ${packed.toFixed(0)} ms`)
  assert(file.size < 12e6)
  const back = await unpackProject(file)
  const other = openApp()
  for (const [id, sample] of back.samples) other.samples.set(id, sample)
  assert(other.load(JSON.parse(new TextDecoder().decode(back.json))))
  assert.deepEqual(await listen(other), mix)
})

test('one undo takes a kit back, also while its sounds are made', async () => {
  const app = openApp()
  app.run('Add instrument track')
  const before = app.json().project
  app.run('Use drum kit: Garage')
  app.run('Undo')
  await app.work()
  assert.deepEqual(app.json().project.tracks, before.tracks)
  // Redo brings the kit with the sounds that came meanwhile.
  app.run('Redo')
  assert.equal(app.json().project.tracks[0].instrument.samples.filter(Boolean).length, 16)
})
