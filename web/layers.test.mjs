// Layers in the built app and engine: one track that plays the notes of another, against the same notes copied by hand.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { createLayerKeys } from './layers.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const load = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const [app, engine] = await Promise.all([load('app'), load('engine')])

let Player
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage() {} }
}
globalThis.registerProcessor = (_, type) => { Player = type }
await import('./worklet.js')

const TUNE = [[0, 1, 48, 0.9, 0], [0.5, 1, 60, 0.3, 0], [1, 0.5, 64, 0.8, 0], [1.5, 2, 72, 0.6, 0]]
const track = (id, layer) => ({
  id, name: `T${id}`, colour: 0, gain: 0.5, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [],
  instrument: { id: id + 10, kind: 107, on: true, params: [0.5, 0.5, 0, 4, 0.3], samples: [] }, effects: [], lanes: [], ...(layer && { layer }),
})
const clip = (id, track, list) => ({ id, track, sample: list, name: 'Tune', start: 0, offset: 0, dur: 4, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 })

/** The app with these tracks, and with `lists[i]` as the notes on track i + 1. */
function open(tracks, lists) {
  const x = instantiate(new WebAssembly.Module(app))
  const h = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](h, ...args, ptr, length))
  const song = JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  song.notes = lists.map((notes, i) => ({ id: i + 1, notes: notes.flat() }))
  song.project.tracks = tracks
  song.project.clips = lists.map((_, i) => clip(30 + i, i + 1, i + 1))
  song.project.next_id = 50
  assert.ok(lend(x, [new TextEncoder().encode(JSON.stringify(song))], (ptr, length) => x.app_load(h, ptr, length)))
  let now = 0n
  const press = (left, top) => {
    for (const kind of [0, 3, 4, 5, 0]) {
      now += 16_666_667n
      lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(h, now, kind, 0, left * 16, top * 16, ptr, length))
    }
  }
  return { plan: () => read('app_plan', Float64Array, 0), layers: () => read('app_layers', Float64Array), chosen: () => x.app_live_track(h), press }
}

/** Two seconds of the song. */
function render(plan) {
  const e = new Engine(new WebAssembly.Module(engine), RATE)
  assert.equal(e.plan(plan), 0)
  e.x.bl_play(e.handle, 0)
  const out = new Float32Array(RATE * 2)
  for (let at = 0; at + BLOCK <= out.length; at += BLOCK) {
    e.render(BLOCK)
    out.set(e.left, at)
  }
  return out
}

const split = { of: 1, low: 60, high: 127, soft: 64, loud: 127, transpose: 12 }

test('two and three layers sound as the same notes copied to each track, sample for sample', () => {
  const high = [[1, 0.5, 76, 0.8, 0], [1.5, 2, 84, 0.6, 0]]
  for (const [layers, lists] of [[[{ of: 1 }], [TUNE, TUNE]], [[{ of: 1 }, split], [TUNE, TUNE, high]]]) {
    const layered = render(open([track(1), ...layers.map((layer, i) => track(i + 2, layer))], [TUNE]).plan())
    const copied = render(open(lists.map((_, i) => track(i + 1)), lists).plan())
    assert.ok(layered.some((x) => Math.abs(x) > 0.05))
    assert.deepEqual(layered, copied)
    assert.notDeepEqual(layered, render(open(lists.map((_, i) => track(i + 1)), [TUNE]).plan()))
  }
})

test('keys and wheels on one track are heard on its layers within their limits', () => {
  const song = open([track(1), track(2, { of: 1 }), track(3, split)], [])
  song.press(300, 150)
  assert.equal(song.chosen(), 1)
  // Thirty blocks after each list of messages.
  const player = (steps) => {
    const p = new Player({ processorOptions: { wasm: engine } })
    const send = (data) => p.port.onmessage({ data })
    send({ type: 'plan', words: song.plan() })
    const out = []
    for (const step of steps) {
      step.forEach(send)
      for (let i = 0; i < 30; i++) {
        const block = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
        p.process([[]], [block])
        out.push(...block[0])
      }
    }
    return Float32Array.from(out)
  }
  const live = (track, pitch, velocity, on = true) => ({ type: 'live', track, pitch, velocity, on })
  const layers = { type: 'layers', track: 1, words: song.layers() }
  const none = { type: 'layers', track: 1, words: new Float64Array(0) }
  assert.equal(layers.words.length, 12)
  const wheels = (track) => ({ type: 'wheels', track, bend: 0.5, modulation: 0, pressure: 0 })
  const off = (track, pitch) => live(track, pitch, 0, false)
  // The layers go while the keys are held, which still ends their notes.
  const got = player([[layers], [live(1, 60, 0.8)], [live(1, 50, 0.8)], [live(1, 70, 0.2)], [wheels(1)], [none], [off(1, 60)], [off(1, 50)], [off(1, 70)]])
  const want = player([
    [], [live(1, 60, 0.8), live(2, 60, 0.8), live(3, 72, 0.8)], [live(1, 50, 0.8), live(2, 50, 0.8)], [live(1, 70, 0.2), live(2, 70, 0.2)],
    [wheels(1), wheels(2), wheels(3)], [], [off(1, 60), off(2, 60), off(3, 72)], [off(1, 50), off(2, 50)], [off(1, 70), off(2, 70)],
  ])
  assert.ok(got.some((x) => Math.abs(x) > 0.05))
  assert.deepEqual(got, want)
})

test('a held key ends what it started, though the layers changed since', () => {
  const keys = createLayerKeys()
  keys.set(Float64Array.of(2, 0, 127, 1, 127, 5))
  assert.deepEqual(keys.key(60, 0.5, true), [[2, 65, 0.5, true]])
  keys.set(Float64Array.of(3, 0, 59, 1, 127, 0))
  assert.deepEqual(keys.key(60, 0, false), [[2, 65, 0, false]])
  assert.deepEqual(keys.key(60, 0.5, true), [])
  assert.deepEqual(keys.key(60, 0, false), [])
})
