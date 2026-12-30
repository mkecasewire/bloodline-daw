// A drum bus in a song, with the real app and engine: opened, saved, automated and exported.
// Run node tools/build.mjs first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const compile = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [appModule, engineModule] = await Promise.all([compile('app'), compile('engine')])

function openApp() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  return {
    json: () => JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array))),
    load: (json) => lend(x, [new TextEncoder().encode(JSON.stringify(json))], (ptr, length) => x.app_load(handle, ptr, length)),
    plan: () => read('app_plan', Float64Array, 0),
  }
}

const device = (id, kind, params) => ({ id, kind, on: true, params, samples: [] })
// Character, drive, crunch, hit, boom, note, decay, damp, squeeze, mix, output. The note is A1, 55 Hz.
const settings = (boom, mix = 100) => [0, 0, 0, 0, boom, 33, 0.8, 20000, 0, mix, 0]

/** Four kicks at 120 bpm of an electric piano's lowest notes, which the bus takes for kicks, one every two beats. */
function song(effects, lanes = []) {
  const app = openApp()
  const json = app.json()
  json.notes = [{ id: 1, notes: [0, 2, 4, 6].flatMap((beat) => [beat, 0.5, 28, 1, 0]) }]
  json.project.tracks = [{
    id: 1, name: 'Drums', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [],
    instrument: device(2, 107, [0.5, 0.5, 0, 4, 0.8]), effects, lanes,
  }]
  json.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Kicks', start: 0, offset: 0, dur: 8, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  json.project.next_id = 9
  assert.ok(app.load(json), 'the song opens')
  return app
}

async function exported(app) {
  const { blocks } = await renderMix(new Engine(engineModule, RATE), app.plan(), RATE)
  return [0, 1].map((side) => Float32Array.from(blocks.flatMap((block) => [...block[side]])))
}

const most = (xs) => xs.reduce((a, x) => Math.max(a, Math.abs(x)), 0)

test('a drum bus is saved, opened, automated and exported', async () => {
  const lane = { target: 3, param: 4, points: [{ beat: 0, value: 0 }, { beat: 4, value: 0 }, { beat: 4, value: 100 }], name: '' }
  const app = song([device(3, 32, settings(0))], [lane])
  const saved = app.json()
  assert.deepEqual(saved.project.tracks[0].effects[0].params, settings(0))
  const again = openApp()
  assert.ok(again.load(saved))
  assert.deepEqual(again.json(), saved)

  const plain = await exported(song([]))
  const [left, right] = await exported(again)
  assert.ok(most(plain[0]) > 0.1)
  // The lane keeps Boom at 0 for two seconds; from then on every note has a ring.
  const added = left.map((x, i) => x - (plain[0][i] ?? 0))
  assert.ok(most(added.subarray(0, 1.99 * RATE)) < 1e-6)
  assert.ok(most(added.subarray(2.05 * RATE, 2.5 * RATE)) > 0.05)
  assert.ok(left.every(Number.isFinite) && right.every(Number.isFinite))
  assert.deepEqual(await exported(again), [left, right], 'the same export twice')
})

test('with a mix of 0 the export is the one without the effect', async () => {
  const plain = await exported(song([]))
  const [left] = await exported(song([device(3, 32, [1, 80, 50, 60, 100, 33, 2, 4000, 70, 0, 6])]))
  assert.ok(most(plain[0].map((x, i) => x - left[i])) === 0)
})
