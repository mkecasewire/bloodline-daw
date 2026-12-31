// A looper in a song, with the real app, engine and audio-thread processor. Run node tools/build.mjs first.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const BLOCK = 128
const bytes = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const [appBytes, engineBytes] = await Promise.all([bytes('app'), bytes('engine')])
const [appModule, engineModule] = [appBytes, engineBytes].map((data) => new WebAssembly.Module(data))

let posted = []
let Player
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage: (message) => posted.push(message) }
}
globalThis.registerProcessor = (name, type) => (Player = type)
await import('./worklet.js')

// Pedal, stop, undo, clear, level, wait, play on, half speed, backwards.
const settings = (pedal = 0, level = 100) => [pedal, 0, 0, 0, level, 0, 0, 0, 0]

/** Two notes of an electric piano in a track with these effects. */
function song(effects, lanes = []) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const app = {
    json: () => JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array))),
    load: (json) => lend(x, [new TextEncoder().encode(JSON.stringify(json))], (ptr, length) => x.app_load(handle, ptr, length)),
    plan: () => read('app_plan', Float64Array, 0),
  }
  const json = app.json()
  json.notes = [{ id: 1, notes: [0, 1, 40, 1, 0, 2, 1, 47, 1, 0] }]
  json.project.tracks = [{
    id: 1, name: 'Piano', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [],
    instrument: { id: 2, kind: 107, on: true, params: [0.5, 0.5, 0, 4, 0.8], samples: [] }, effects, lanes,
  }]
  json.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Notes', start: 0, offset: 0, dur: 4, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  json.project.next_id = 9
  assert.ok(app.load(json), 'the song opens')
  return app
}

const looper = (params = settings()) => ({ id: 3, kind: 54, on: true, params, samples: [] })

test('a looper is saved and opened, and an export is the same as without it, also with an automated pedal', async () => {
  const lane = { target: 3, param: 0, points: [{ beat: 0, value: 0 }, { beat: 1, value: 0 }, { beat: 1, value: 1 }, { beat: 2, value: 1 }, { beat: 2, value: 2 }], name: '' }
  const app = song([looper(settings(1, 80))], [lane])
  const saved = app.json()
  assert.deepEqual(saved.project.tracks[0].effects[0].params, settings(1, 80))
  assert.deepEqual(song([looper(settings(1, 80))], [lane]).json(), saved)
  const exported = async (app) => (await renderMix(new Engine(engineModule, RATE), app.plan(), RATE)).blocks
  const [plain, looped] = [await exported(song([])), await exported(app)]
  const samples = (blocks) => blocks.flatMap(([left]) => [...left])
  const [a, b] = [samples(plain), samples(looped)]
  assert.ok(a.some((x) => Math.abs(x) > 0.01))
  a.forEach((x, i) => assert.ok(Math.abs(x - (b[i] ?? 0)) < 1e-6))
})

test('the audio thread records, reports and hands over a loop in a stopped song', () => {
  const player = new Player({ processorOptions: { wasm: engineBytes } })
  const send = (message) => player.port.onmessage({ data: message })
  const render = (seconds, level = 0) => {
    let most = 0
    for (let i = 0; i < seconds * RATE / BLOCK; i++) {
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
      player.process([level ? [new Float32Array(BLOCK).fill(level)] : []], [out])
      for (const x of out[0]) most = Math.max(most, Math.abs(x))
    }
    return most
  }
  const loops = () => [...(posted.findLast(({ type }) => type === 'state')?.loops ?? [])]
  const press = (pedal) => send({ type: 'plan', words: song([looper(settings(pedal))]).plan() })
  press(0)
  render(0.2)
  assert.deepEqual(loops(), [3, 0, 0, 0], 'the page hears of the looper at rest')
  send({ type: 'hear', inputs: [{ track: 1, left: 0, right: 0 }] })
  render(0.2, 0.25)
  press(1)
  render(1, 0.25)
  assert.equal(loops()[1], 1)
  press(2)
  render(6)
  const [device, doing, seconds] = loops()
  assert.deepEqual([device, doing], [3, 2])
  assert.ok(Math.abs(seconds - 1) < 0.02, `${seconds} seconds`)
  assert.ok(render(1.1) > 0.2, 'it goes round')
  send({ type: 'readLoop', id: 7, device: 3, at: 40960, frames: 8192 })
  const { id, total, parts } = posted.findLast(({ type }) => type === 'loop')
  assert.equal(id, 7)
  assert.equal(total, Math.round(seconds * RATE))
  assert.deepEqual(parts.map((part) => part.length), [total - 40960, total - 40960])
  assert.equal(parts[1][100], 0.25)
  send({ type: 'readLoop', id: 8, device: 4, at: 0, frames: 8192 })
  assert.equal(posted.findLast(({ type }) => type === 'loop').total, 0)
  send({ type: 'plan', words: song([]).plan() })
  render(1)
  assert.deepEqual(loops(), [])
})
