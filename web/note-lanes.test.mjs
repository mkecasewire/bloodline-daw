// The effects on notes of a song with lanes: the plan's notes of a clip against the same keys played by hand.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, planNotes, pull } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const compile = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [appModule, engineModule] = await Promise.all([compile('app'), compile('engine')])
const text = (bytes) => new TextDecoder().decode(bytes)

function openApp() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  let now = 0n
  const step = (kind, a = 0, b = 0) => {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, 0, a, b, ptr, length))
  }
  return {
    x,
    handle,
    press: (left, top) => { for (const kind of [0, 3, 4, 5, 0]) step(kind, left * 16, top * 16) },
    json: () => JSON.parse(text(read('app_save', Uint8Array))),
    load: (json) => lend(x, [new TextEncoder().encode(JSON.stringify(json))], (ptr, length) => x.app_load(handle, ptr, length)),
    plan: () => read('app_plan', Float64Array, 0),
    words: () => read('app_note_effects', Float64Array),
  }
}

const points = (...all) => all.map(([beat, value]) => ({ beat, value }))
const effect = (id, kind, params) => ({ id, kind, on: true, params, samples: [] })
const ARPEGGIO = [0, 1, 4, 0, 0.5, 0, 0, 0, 12, 0, 0, 0, 4, 0, 0, 0, 0, 0, 4, 0, 0]
const SCALE = [0, 0, 0, 0, 0, 127, ...Array.from({ length: 12 }, (_, i) => i + 1)]
const CHORD = [60, 63, 67]

test('keys played by hand follow the lanes as the same notes in a clip do', () => {
  const app = openApp()
  const song = app.json()
  assert.equal(song.project.tracks.length, 0)
  song.project.bpm = [{ beat: 0, bpm: 120, ramp: false }, { beat: 4, bpm: 90, ramp: false }]
  song.notes = [{ id: 1, notes: CHORD.flatMap((key) => [0, 8, key, 0.8, 0]) }]
  song.project.tracks = [{
    id: 1, name: 'Keys', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [],
    instrument: effect(2, 107, [0.5, 0.5, 0, 4, 0.3]), effects: [effect(3, 201, ARPEGGIO), effect(4, 203, SCALE)], lanes: [
      { target: 3, param: 2, points: points([0, 4], [1.1, 4], [1.1, 3], [2.6, 3], [2.6, 5], [5, 5], [6, 3]), name: '' },
      { target: 3, param: 4, points: points([0, 0.2], [8, 0.9]), name: '' },
      { target: 3, param: 9, points: points([3, 0], [3, 2]), name: '' },
      { target: 4, param: 3, points: points([4.5, 0], [4.5, 12]), name: '' },
    ],
  }]
  song.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Chord', start: 0, offset: 0, dur: 8, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  song.project.next_id = 9
  assert.ok(app.load(song))
  // A press on the name of the track.
  app.press(300, 150)
  assert.equal(app.x.app_live_track(app.handle), 1)
  const plan = app.plan()
  const want = planNotes(plan).map(([start, , pitch, velocity]) => [start, pitch, velocity])
  assert.ok(want.length > 30)

  const engine = new Engine(engineModule, RATE)
  assert.equal(engine.plan(plan), 0)
  assert.deepEqual(engine.noteEffects(app.words()), [])
  for (const key of CHORD) engine.x.bl_note_key(engine.handle, key, 0.8, true)
  engine.x.bl_play(engine.handle, 0)
  const got = []
  // Eight beats: two seconds, and four at 90 beats per minute.
  for (let at = 0; at / RATE < 2 + (4 * 60) / 90 - 0.01; at += BLOCK) {
    for (const [pitch, velocity] of engine.keys(BLOCK)) if (velocity) got.push([at / RATE, pitch, velocity])
    engine.render(BLOCK)
  }
  assert.deepEqual(got.map(([, pitch]) => pitch), want.map(([, pitch]) => pitch))
  for (const [i, [start, , velocity]] of want.entries()) {
    // A key counts from the start of its block.
    assert.ok(start - got[i][0] > -0.0001 && start - got[i][0] < BLOCK / RATE + 0.0001, `note ${i}: ${got[i][0]} for ${start}`)
    assert.ok(Math.abs(got[i][2] - velocity) < 1e-9)
  }
})

test('an arpeggio with more notes than a plan may have plays in part', () => {
  const app = openApp()
  const song = app.json()
  song.notes = [{ id: 1, notes: [0, 26000, 60, 0.8, 0] }]
  song.project.tracks = [{
    id: 1, name: 'Keys', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [],
    instrument: effect(2, 107, [0.5, 0.5, 0, 4, 0.3]), effects: [effect(3, 201, ARPEGGIO)],
    lanes: [{ target: 3, param: 2, points: points([0, 5]), name: '' }],
  }]
  song.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Long', start: 0, offset: 0, dur: 26000, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  song.project.next_id = 9
  assert.ok(app.load(song))
  const plan = app.plan()
  assert.equal(plan[16], 200000)
  assert.equal(new Engine(engineModule, RATE).plan(plan), 0)
})

// A step as `catalog.PatternStep.packed` writes it.
const step = (note, { octave = 0, velocity = 100, length = 10, tie = false, chance = 100, roll = 1 } = {}) =>
  (((((note * 7 + octave + 3) * 100 + velocity - 1) * 20 + length - 1) * 2 + Number(tie)) * 100 + chance - 1) * 4 + roll - 1

test('a step pattern played by hand starts and ends its notes where the clip does', () => {
  const [ALL, NEXT] = [9, 10]
  const steps = [
    step(1, { length: 20 }), step(NEXT, { chance: 60, roll: 3 }), step(0), step(ALL, { velocity: 60, length: 20 }), step(NEXT, { tie: true, length: 5 }),
    step(3, { octave: 1, roll: 4, chance: 80 }), step(NEXT, { octave: -1, length: 15 }),
  ]
  // Seven steps forwards and at random, with swing.
  for (const direction of [0, 3]) {
    const app = openApp()
    const song = app.json()
    song.project.bpm = [{ beat: 0, bpm: 120, ramp: false }, { beat: 4, bpm: 90, ramp: false }]
    song.notes = [{ id: 1, notes: CHORD.flatMap((key) => [0, 8, key, 0.8, 0]) }]
    song.project.tracks = [{
      id: 1, name: 'Keys', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [], lanes: [],
      instrument: effect(2, 107, [0.5, 0.5, 0, 4, 0.3]),
      effects: [effect(3, 209, [7, 4, 0, 0.2, direction, 0, 5, ...Array.from({ length: 32 }, (_, i) => steps[i % 7])])],
    }]
    song.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Chord', start: 0, offset: 0, dur: 8, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
    song.project.next_id = 9
    assert.ok(app.load(song))
    app.press(300, 150)
    const plan = app.plan()
    const notes = planNotes(plan)
    assert.ok(notes.length > 20)
    // The same song gives the same notes every time.
    const again = openApp()
    assert.ok(again.load(app.json()))
    assert.deepEqual(planNotes(again.plan()), notes)

    const engine = new Engine(engineModule, RATE)
    assert.equal(engine.plan(plan), 0)
    assert.deepEqual(engine.noteEffects(app.words()), [])
    for (const key of [...CHORD].reverse()) engine.x.bl_note_key(engine.handle, key, 0.8, true)
    engine.x.bl_play(engine.handle, 0)
    const length = 2 + (4 * 60) / 90
    const open = new Map()
    const got = []
    const end = (pitch, at) => { if (open.has(pitch)) got.push([...open.get(pitch), at]); open.delete(pitch) }
    for (let at = 0; at / RATE < length - 0.01; at += BLOCK) {
      for (const [pitch, velocity] of engine.keys(BLOCK)) {
        end(pitch, at / RATE)
        if (velocity) open.set(pitch, [at / RATE, pitch, velocity])
      }
      engine.render(BLOCK)
    }
    // Letting go ends what is left.
    for (const key of CHORD) engine.x.bl_note_key(engine.handle, key, 0, false)
    for (const [pitch] of engine.keys(BLOCK)) end(pitch, length)
    assert.equal(open.size, 0)
    const inOrder = (a, b) => a[0] - b[0] || a[1] - b[1]
    // Notes in one block come in the order of the block; both lists go by block and key.
    const want = notes.map(([start, stop, pitch, velocity]) => [Math.floor((start * RATE + 0.01) / BLOCK) * BLOCK / RATE, pitch, velocity, stop]).sort(inOrder)
    got.sort(inOrder)
    assert.deepEqual(got.map(([at, pitch]) => [at, pitch]), want.map(([at, pitch]) => [at, pitch]))
    for (const [i, [, pitch, velocity, stop]] of want.entries()) {
      assert.ok(Math.abs(got[i][2] - velocity) < 1e-9)
      assert.ok(Math.abs(stop - got[i][3]) < BLOCK / RATE + 0.0001, `note ${i} (${pitch}) ends at ${got[i][3]} for ${stop}`)
    }
  }
})
