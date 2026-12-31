// Audio that follows the tempo through slides and jumps, measured on what is heard: in the arrangement, in the export and in the launcher.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { openStretch } from './stretch-loop.js'
import { createStretches, stretchRows } from './stretches.js'
import { chunks, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 24000
const module = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [engineModule, stretchModule, appModule] = await Promise.all(['engine', 'stretch', 'app'].map(module))
const encode = (value) => new TextEncoder().encode(value)

/** From 80 to 160 bpm over eight beats, back over the next eight, and a jump to 120. */
const TEMPO = [{ beat: 0, bpm: 80 }, { beat: 4, bpm: 80 }, { beat: 12, bpm: 160, ramp: true }, { beat: 20, bpm: 80, ramp: true }, { beat: 24, bpm: 120 }]
const BEATS = 32

/** The second of a beat, worked out apart from the app. */
function second(beat) {
  let at = 0
  for (const [i, from] of TEMPO.entries()) {
    const to = TEMPO[i + 1] ?? { beat: Infinity, bpm: from.bpm }
    const beats = Math.min(beat, to.beat) - from.beat
    const rise = to.ramp ? (to.bpm - from.bpm) / (to.beat - from.beat) : 0
    at += rise ? (60 / rise) * Math.log1p((rise * beats) / from.bpm) : (60 * beats) / from.bpm
    if (beat <= to.beat) return at
  }
}

/** A recording at 120 bpm with a click on each beat. */
function clicks(beats) {
  const data = new Float32Array((beats * RATE) / 2)
  for (let at = 0; at < data.length; at += RATE / 2) {
    for (let i = 0; i < 500; i++) data[at + i] = 0.8 * Math.exp(-i / 90) * Math.cos((2 * Math.PI * 900 * i) / RATE)
  }
  return data
}

const HZ = 440
const tone = (beats) => Float32Array.from({ length: (beats * RATE) / 2 }, (_, i) => 0.4 * Math.sin((2 * Math.PI * HZ * i) / RATE))

/** The app with a recording as a clip from beat 0 on, or as a repeating cell, and what makes its audio. */
function open(data, { cell = false, pause } = {}) {
  const x = instantiate(appModule)
  const h = x.open_surface(800, 600, 0)
  const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
  const id = lend(x, [encode('Sound')], (name, length) => x.app_import_begin(h, name, length, RATE, 1, data.length))
  for (const { parts } of chunks([data])) lend(x, parts, (ptr, length) => x.app_import_feed(h, id, ptr, length, ptr, length))
  assert.ok(x.app_import_end(h, id, -1, -1))
  const json = JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  const { project } = json
  const [{ track, ...clip }] = project.clips
  const { start, cross_in, cross_out, line, ...window } = { ...clip, tempo: 120 }
  Object.assign(project, cell
    ? { clips: [], rows: [{ id: 500, name: 'Row' }], cells: [{ row: 500, track, clip: { ...window, id: 501, once: false } }] }
    : { clips: [{ ...clip, track, tempo: 120 }] }, { bpm: TEMPO, next_id: 1000 })
  assert.ok(lend(x, [encode(JSON.stringify(json))], (ptr, length) => x.app_load(h, ptr, length)))

  const samples = new Map([[id, { rate: RATE, channels: [data] }]])
  const plan = () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
  // Node 20 has no Promise.withResolvers.
  const begun = {}
  begun.promise = new Promise((resolve) => (begun.resolve = resolve))
  const stretches = createStretches({
    app: {
      ready: () => read('app_stretches', Uint32Array),
      next: () => stretchRows(read('app_stretch_next', Float64Array)),
      map: (id) => pull(x, Float64Array, (ptr, length) => x.app_stretch_map(h, id, ptr, length)),
      started(id, frames) {
        x.app_stretch_started(h, id, frames)
        begun.resolve(id)
        return true
      },
      done: (id, frames) => !!x.app_stretch_done(h, id, frames),
      drop: (id) => !!x.app_stretch_drop(h, id),
    },
    store: { has: (id) => samples.has(id), sample: async (id) => samples.get(id), putSample: async (id, sample) => void samples.set(id, sample) },
    audio: {
      provide: async (id) => { samples.set(id, stretches.sample(id)) },
      dropSample() {}, patch() {}, sampleRate: () => RATE,
    },
    wasm: async () => stretchModule, report: assert.fail, later: (run) => run(),
    work: (question) => ({ step: async (channels) => { await pause?.(); return (question.run ??= openStretch(question))(channels) }, stop() {} }),
  })
  return { x, h, track, samples, stretches, plan, begun: begun.promise }
}

/** An engine that has the plan and all it needs. */
function engineFor({ samples }, plan) {
  const engine = new Engine(engineModule, RATE)
  for (const id of planSamples(plan)) {
    const { channels } = samples.get(id)
    assert.ok(engine.begin(id, channels.length, channels[0].length))
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  assert.equal(lend(engine.x, [plan], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  return engine
}

/** Plays from the beginning in blocks as the page does, or launches the cell there. */
function play(song, plan, { cell = false } = {}) {
  const { x, handle } = engineFor(song, plan)
  const ptr = x.blood_alloc(128 * 8, 16) >>> 0
  if (cell) assert.equal(x.bl_launch(handle, 1, 0, 501, 0, 0, 0, ptr, 2), 0)
  else x.bl_play(handle, 0)
  const heard = new Float32Array(Math.ceil((second(BEATS) * RATE) / 128) * 128)
  for (let at = 0; at < heard.length; at += 128) {
    x.bl_render(handle, ptr, 128, ptr + 512, 128)
    heard.set(new Float32Array(x.memory.buffer, ptr, 128), at)
  }
  return heard
}

async function exported(song, plan) {
  const { blocks } = await renderMix(engineFor(song, plan), plan, RATE)
  return Float32Array.from(blocks.flatMap(([left]) => [...left]))
}

/** The most that a click is from its beat, in ms. Each is there once. */
function lateness(heard, last = BEATS) {
  let worst = 0
  for (let beat = 1; beat < last; beat++) {
    const [from, to] = [Math.round(second(beat - 0.5) * RATE), Math.round(second(beat + 0.5) * RATE)]
    let place = from
    for (let i = from; i < to; i++) if (Math.abs(heard[i]) > Math.abs(heard[place])) place = i
    assert.ok(Math.abs(heard[place]) > 0.3, `the click of beat ${beat} is missing`)
    for (let i = from; i < to; i++) if (Math.abs(i - place) > 0.03 * RATE) assert.ok(Math.abs(heard[i]) < 0.15, `something else sounds in beat ${beat}`)
    worst = Math.max(worst, Math.abs(place / RATE - second(beat)) * 1000)
  }
  return worst
}

/** The most that half a second of the tone is off its pitch, in cents, leaving out half a second at each end. */
function detuned(heard) {
  const step = Math.round(0.02 * RATE)
  const turns = [0]
  let before = null
  for (let at = 0.5 * RATE; at + step < heard.length - 0.5 * RATE; at += step) {
    let [re, im] = [0, 0]
    for (let i = at; i < at + step; i++) {
      re += heard[i] * Math.cos((2 * Math.PI * HZ * i) / RATE)
      im -= heard[i] * Math.sin((2 * Math.PI * HZ * i) / RATE)
    }
    const phase = Math.atan2(im, re) / (2 * Math.PI)
    if (before !== null) turns.push(turns.at(-1) + (phase - before) - Math.round(phase - before))
    before = phase
  }
  let worst = 0
  for (let i = 25; i < turns.length; i++) worst = Math.max(worst, Math.abs(1200 * Math.log2(1 + (turns[i] - turns[i - 25]) / 0.5 / HZ)))
  return worst
}

test('in the arrangement and the export every beat is in its place and the pitch stays, through slides and a jump', async (t) => {
  const song = open(clicks(BEATS))
  // At once, before anything is made.
  const early = lateness(play(song, song.plan()))
  song.stretches.sync()
  await song.stretches.settled()
  const plan = song.plan()
  const made = lateness(play(song, plan))
  const mix = lateness(await exported(song, plan))
  const held = open(tone(BEATS))
  held.stretches.sync()
  await held.stretches.settled()
  const cents = [detuned(play(held, held.plan())), detuned(await exported(held, held.plan()))]
  t.diagnostic(`at most ${early.toFixed(2)} ms off at once, ${made.toFixed(2)} ms when made, ${mix.toFixed(2)} ms in the export; pitch ${cents.map((x) => x.toFixed(2)).join(' and ')} cents`)
  assert.ok(early < 5 && made < 5 && mix < 5)
  assert.ok(cents.every((x) => x < 3))
})

test('a long recording is heard while the rest of it is made', async (t) => {
  // A few pieces come, and then nothing more.
  let pieces = 4
  const song = open(clicks(240), { pause: () => pieces-- > 0 || new Promise(() => {}) })
  song.stretches.sync()
  await song.begun
  const plan = song.plan()
  const heard = lateness(play(song, plan))
  t.diagnostic(`at most ${heard.toFixed(2)} ms off`)
  assert.ok(heard < 5)
})

test('in the launcher every beat is in its place and the pitch stays, through slides and a jump', async (t) => {
  const worst = []
  for (const beats of [4, 16]) {
    const song = open(clicks(beats), { cell: true })
    // At once, with the recording as it is, and with the audio for some tempos.
    worst.push(lateness(play(song, song.plan(), { cell: true })))
    song.stretches.sync()
    await song.stretches.settled()
    worst.push(lateness(play(song, song.plan(), { cell: true })))
  }
  const held = open(tone(16), { cell: true })
  held.stretches.sync()
  await held.stretches.settled()
  const cents = detuned(play(held, held.plan(), { cell: true }))
  t.diagnostic(`at most ${worst.map((x) => x.toFixed(2)).join(', ')} ms off; pitch ${cents.toFixed(2)} cents`)
  assert.ok(worst.every((x) => x < 5))
  assert.ok(cents < 10)
})
