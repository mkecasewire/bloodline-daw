// Follow the chords, Canon, Ornaments, Smooth chords and Bass player: the plan of a clip, which plays and is exported, against the same keys played by hand.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, planNotes, pull } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const LENGTH = 16
const compile = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [appModule, engineModule] = await Promise.all([compile('app'), compile('engine')])

// 120 beats per minute up to beat 4, then 90.
const seconds = (beat) => (beat < 4 ? beat / 2 : 2 + ((beat - 4) * 60) / 90)

function songWith(kind, params, notes, bars) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  const song = JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  song.project.bpm = [{ beat: 0, bpm: 120, ramp: false }, { beat: 4, bpm: 90, ramp: false }]
  song.project.beats_per_bar = bars
  song.notes = [{ id: 1, notes: notes.flat() }]
  song.project.tracks = [{
    id: 1, name: 'Keys', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [], lanes: [],
    instrument: { id: 2, kind: 107, on: true, params: [0.5, 0.5, 0, 4, 0.3], samples: [] },
    effects: [{ id: 3, kind, on: true, params, samples: [] }],
  }]
  song.project.key = { tonic: 0, scale: 0 }
  song.project.chords = CHORDS
  song.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Keys', start: 0, offset: 0, dur: LENGTH, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  song.project.next_id = 9
  assert.ok(lend(x, [new TextEncoder().encode(JSON.stringify(song))], (ptr, length) => x.app_load(handle, ptr, length)))
  let now = 0n
  for (const kind of [0, 3, 4, 5, 0]) {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, 0, 300 * 16, 150 * 16, ptr, length))
  }
  assert.equal(x.app_live_track(handle), 1)
  return { plan: read('app_plan', Float64Array, 0), words: read('app_note_effects', Float64Array) }
}

// Chords, a melody that overlaps itself, and hits on every sixteenth. They never end just when others begin.
const NOTES = []
for (let bar = 0; bar < 4; bar++) {
  for (const key of [48, 52 + (bar % 2), 55]) NOTES.push([4 * bar, 1.3, key, 0.6, 0])
  for (let i = 0; i < 4; i++) NOTES.push([4 * bar + i + 0.5, 1.2, 72 + ((bar + 2 * i) % 7), 0.3 + 0.15 * i, 0])
  for (let i = 0; i < 16; i++) NOTES.push([4 * bar + i / 4 + 0.05, 0.1, 90, 0.9, 0])
}
NOTES.sort((a, b) => a[0] - b[0] || a[2] - b[2])

// A line for the canon, with a pause in it.
const LINE = [60, 62, 64, 67, 65, 61, null, null, null, 69, 71, 72].flatMap((key, i) => (key ? [[i * 0.75, 0.5, key, 0.8, 0]] : []))

// C, A minor, F over A and G seventh, two beats each, over the change of tempo, then only the key.
const CHORDS = [[0, 0, 0], [9, 1, 9], [5, 0, 9], [7, 8, 7]].map(([root, kind, bass], i) => ({ beat: 2 * i, length: 2, root, kind, bass }))

// Four chords, a pause of a bar and more, and three chords that last until the next one or overlap it.
const SMOOTHED = [[0, 48, 52, 55], [1, 53, 57, 60, 63], [2, 55, 59, 62], [3, 60, 64, 67], [9, 65, 69, 72], [10, 55, 59, 62, 66], [11.5, 60, 64, 67]]
  .flatMap(([beat, ...keys]) => keys.map((key) => [beat, beat < 9 ? 0.9 : 1.6, key, 0.7, 0]))

const CANON = 214, ORNAMENTS = 216, SMOOTH = 217, BASS = 218
const RULES = {
  'the chord': [0, 40, 0, 0, 1],
  'its scale, and held notes stay': [1, 40, 0, 0, 0],
  'softer': [2, 40, 0, 0, 1],
  'played in C, with a bass': [0, 40, 50, 1, 1],
  'a canon of three voices, one of them upside down': [2, 2, 80, 0, 3, -9, 70, 1, 5, 14, 60, 0, 1, CANON],
  'smooth chords': [36, 84, 0, 0, 0, SMOOTH],
  'smooth chords, wide, over a root, with three voices': [40, 79, 1, 3, 1, SMOOTH],
  'a canon half as fast': [1, -7, 80, 2, 2, 0, 0, 0, 2, 0, 0, 0, 1, CANON],
  'a trill in time with the song': [3, 0, 0, 0, 0, 1, 0.8, 36, 5, 100, 50, ORNAMENTS],
  'a turn on long notes, free of the tempo': [1, 1, 2, 0, 1, 0.3, 0.8, 36, 0, 100, 0, ORNAMENTS],
  'a bass that walks under the chords of the song': [3, 28, 52, 0, 0.5, 0.7, 0, 0.85, BASS],
  'a bass in octaves under the held keys': [2, 28, 52, 1, 1, 0.7, 1, 0.85, BASS],
  'a bass that walks in 3/4, then in 6/8': [3, 28, 52, 0, 0.5, 0.7, 0, 0.85, BASS],
  'a held bass under the chords of the song': [6, 28, 52, 0, 0.5, 0.7, 0, 0.85, BASS],
}

for (const [name, rule] of Object.entries(RULES)) {
  // For the others than Follow the chords, the kind is the last number.
  const kind = [CANON, ORNAMENTS, SMOOTH, BASS].includes(rule.at(-1)) ? rule.at(-1) : 213
  const params = kind === 213 ? rule : rule.slice(0, -1)
  const all = { [CANON]: LINE, [ORNAMENTS]: LINE, [SMOOTH]: SMOOTHED, [BASS]: SMOOTHED, 213: NOTES }[kind]
  // Smooth chords also from the middle, behind the pause.
  for (const from of kind === SMOOTH ? [0, 8] : [0]) test(`${name}: a hand and a clip play the same${from ? ' from the middle' : ''}`, () => {
    const { plan, words } = songWith(kind, params, all, name.includes('3/4') ? [{ bar: 0, beats: 3 }, { bar: 2, beats: 6, value: 8 }] : 4)
    const played = all.filter(([start]) => start >= from)
    // The voices of a canon go on behind the clip, where the hand has pressed Stop.
    const want = planNotes(plan).filter(([start]) => start >= seconds(from) && start < seconds(LENGTH)).map(([start, stop, ...rest]) => [start, Math.min(stop, seconds(LENGTH)), ...rest])
    assert.ok(want.length > 3)

    const engine = new Engine(engineModule, RATE)
    assert.equal(engine.plan(plan), 0)
    assert.deepEqual(engine.noteEffects(words), [])
    const keys = played.flatMap(([start, length, key, velocity]) => [[seconds(start), 1, key, velocity], [seconds(start + length), 0, key, 0]])
    keys.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const got = []
    const open = new Map()
    const take = (at) => {
      for (const [key, velocity] of engine.keys(BLOCK)) {
        if (open.has(key)) {
          const note = open.get(key)
          note.end = at
          open.delete(key)
        }
        if (velocity) {
          const note = { start: at, end: Infinity, key, velocity }
          open.set(key, note)
          got.push(note)
        }
      }
    }
    engine.x.bl_play(engine.handle, seconds(from))
    let next = 0
    const end = seconds(LENGTH)
    for (let at = Math.round(seconds(from) * RATE); at < end * RATE - BLOCK; at += BLOCK) {
      for (; next < keys.length && keys[next][0] * RATE < at + 0.5; next++) {
        const [, on, key, velocity] = keys[next]
        assert.ok(engine.x.bl_note_key(engine.handle, key, velocity, !!on))
      }
      take(at / RATE)
      engine.render(BLOCK)
    }
    // The keys that are still down go up, and Stop ends what is held: nothing hangs.
    for (; next < keys.length; next++) engine.x.bl_note_key(engine.handle, keys[next][2], 0, false)
    engine.x.bl_stop(engine.handle)
    take(end)
    assert.equal(open.size, 0)

    const order = (a, b) => a[2] - b[2] || a[0] - b[0]
    // Two keys that go to one pitch at once sound once.
    const hand = got.filter((n) => n.end > n.start).map((n) => [n.start, n.end, n.key, n.velocity]).sort(order)
    const clip = want.map(([start, stop, key, velocity]) => [start, stop, key, velocity]).sort(order)
    assert.deepEqual(hand.map((n) => n[2]), clip.map((n) => n[2]))
    for (const [i, n] of clip.entries()) {
      // A key counts from the start of the next block.
      const near = (a, b) => Math.abs(a - b) < (BLOCK / RATE) * 2.01
      assert.ok(near(hand[i][0], n[0]) && near(hand[i][1], n[1]), `${hand[i]} for ${n}`)
      assert.ok(Math.abs(hand[i][3] - n[3]) < 1e-9)
    }
  })
}
