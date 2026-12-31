import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { openStretch } from './stretch-loop.js'
import { createStretches, stretchRows } from './stretches.js'
import { chunks, instantiate, lend, planSamples, pull } from './wasm.js'

const RATE = 48000
const OWN = 100
const BEATS = 4
const BEAT = (60 / OWN) * RATE
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const module = await wasm('engine')
const stretchModule = await wasm('stretch')
const x = instantiate(await wasm('app'))
const encode = (value) => new TextEncoder().encode(value)

/** One bar at 100 bpm with a beat of other sound before and after it. */
function recording(sound) {
  return { rate: RATE, channels: [Float32Array.from({ length: (BEATS + 2) * BEAT }, (_, i) => sound(i - BEAT))] }
}
const click = (i) => {
  const at = ((i % BEAT) + BEAT) % BEAT
  return at < 1200 ? 0.8 * Math.exp(-at / 180) * Math.cos((2 * Math.PI * 900 * at) / RATE) : 0
}
// Whole rounds in the bar, so that the recording itself repeats without a seam.
const tone = (i) => [110, 275, 440].reduce((sum, hz) => sum + 0.2 * Math.sin((2 * Math.PI * hz * i) / RATE), 0)

/** The app with that bar in a cell that follows the tempo. */
function launcher(sample, pitch = 0) {
  const h = x.open_surface(800, 600, 0)
  const [data] = sample.channels
  const id = lend(x, [encode('Loop')], (name, length) => x.app_import_begin(h, name, length, RATE, 1, data.length))
  lend(x, [data], (ptr, length) => x.app_import_feed(h, id, ptr, length, ptr, length))
  assert.ok(x.app_import_end(h, id, -1, -1))
  const samples = new Map([[id, sample]])
  const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
  const save = () => JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  const load = (json) => assert.ok(lend(x, [encode(JSON.stringify(json))], (ptr, length) => x.app_load(h, ptr, length)))
  const json = save()
  const track = json.project.tracks[0].id
  const clip = { id: 30, sample: id, name: 'Loop', offset: BEAT / RATE, dur: (BEATS * BEAT) / RATE, gain: 1, fade_in: 0, fade_out: 0, once: false, tempo: OWN, pitch }
  Object.assign(json.project, { clips: [], next_id: 1000, rows: [{ id: 20, name: 'A' }], cells: [{ row: 20, track, clip }] })
  load(json)
  const stretches = createStretches({
    app: {
      ready: () => read('app_stretches', Uint32Array),
      next: () => stretchRows(read('app_stretch_next', Float64Array)),
      map: (id) => pull(x, Float64Array, (ptr, length) => x.app_stretch_map(h, id, ptr, length)),
    done: (id, frames) => !!x.app_stretch_done(h, id, frames),
      drop: (id) => !!x.app_stretch_drop(h, id),
    },
    store: { has: (id) => samples.has(id), sample: async (id) => samples.get(id), putSample: async (id, made) => void samples.set(id, made) },
    audio: { provide: async () => {}, dropSample() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (run) => run(),
    work: (question) => ({ step: async (channels) => (question.run ??= openStretch(question))(channels), stop() {} }),
  })
  return {
    samples,
    settled: () => stretches.settled(),
    plan: () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length)),
    tempo(bpm) {
      const now = save()
      now.project.bpm = bpm
      load(now)
    },
  }
}

/** An engine that plays the cell. */
function player(samples) {
  const engine = new Engine(module, RATE)
  const ptr = engine.x.blood_alloc(4096 * 8, 16) >>> 0
  const held = new Set()
  return {
    use(plan) {
      for (const id of planSamples(plan)) {
        if (held.has(id)) continue
        held.add(id)
        const { channels } = samples.get(id)
        assert.ok(engine.begin(id, channels.length, channels[0].length))
        for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
      }
      assert.equal(lend(engine.x, [plan], (at, length) => engine.x.bl_plan(engine.handle, at, length)), 0)
    },
    launch: (seq) => lend(engine.x, [new Float64Array(2)], (out, length) => assert.equal(engine.x.bl_launch(engine.handle, seq, 0, 30, 0, 0, 0, out, length), 0)),
    render(frames, block = 4096) {
      const heard = new Float32Array(frames)
      for (let at = 0; at < frames; at += block) {
        const n = Math.min(block, frames - at)
        engine.x.bl_render(engine.handle, ptr, n, ptr + 4096 * 4, n)
        heard.set(new Float32Array(engine.x.memory.buffer, ptr, n), at)
      }
      return heard
    },
  }
}

/** How far the hit of each beat is from its place at most, in seconds. The first beat is at `from`, in frames. */
function lateness(heard, bpm, from = 0) {
  const beat = (60 / bpm) * RATE
  let worst = 0
  for (let n = 1; from + (n + 0.5) * beat < heard.length; n++) {
    const first = Math.round(from + (n - 0.5) * beat)
    let [peak, place] = [0, 0]
    for (let i = first; i < first + beat - 1; i++) if (Math.abs(heard[i]) > peak) [peak, place] = [Math.abs(heard[i]), i]
    assert.ok(peak > 0.2, `the hit on beat ${n} is missing at ${bpm} bpm`)
    worst = Math.max(worst, Math.abs(place - from - n * beat) / RATE)
  }
  return worst
}

test('the hits of a cell are on the beat at 90, 120 and 140 bpm, before and after it is stretched', async () => {
  const song = launcher(recording(click))
  for (const bpm of [90, 120, 140]) {
    song.tempo(bpm)
    for (const ready of [false, true]) {
      if (ready) await song.settled()
      const engine = player(song.samples)
      engine.use(song.plan())
      engine.launch(1)
      const late = lateness(engine.render(Math.round((17 * 60 * RATE) / bpm)), bpm)
      assert.ok(late < 0.003, `${late} s off at ${bpm} bpm, stretched: ${ready}`)
    }
  }
})

test('another tempo while a cell plays, and the arrival of its sound, leave it on the beat', async () => {
  const song = launcher(recording(click))
  song.tempo(120)
  await song.settled()
  let first
  for (const block of [64, 128, 4096]) {
    song.tempo(120)
    await song.settled()
    const engine = player(song.samples)
    engine.use(song.plan())
    engine.launch(1)
    // Two beats and a half, then slower.
    const parts = [engine.render(60000, block)]
    song.tempo(90)
    engine.use(song.plan())
    parts.push(engine.render(100000, block))
    await song.settled()
    engine.use(song.plan())
    parts.push(engine.render(200000, block))
    const slow = Float32Array.from([...parts[1], ...parts[2]])
    // The next beat is half a beat of 32,000 frames away.
    const late = lateness(slow, 90, -16000)
    assert.ok(late < 0.003, `${late} s off`)
    engine.launch(2)
    parts.push(engine.render(100000, block))
    assert.ok(lateness(parts[3], 90) < 0.003)
    first ??= parts
    assert.deepEqual(parts, first)
  }
})

for (const pitch of [0, 5]) test(`a loop has no seam at any tempo, ${pitch} semitones up`, async () => {
  const song = launcher(recording(tone), pitch)
  /** The largest change from frame to frame, and the quietest and loudest hundredth of a second. */
  const measure = (data) => {
    const levels = []
    for (let at = 0; at + 480 <= data.length; at += 480) levels.push(Math.hypot(...data.subarray(at, at + 480)))
    let step = 0
    for (let i = 1; i < data.length; i++) step = Math.max(step, Math.abs(data[i] - data[i - 1]))
    return { step, low: Math.min(...levels), high: Math.max(...levels) }
  }
  for (const bpm of [90, 120, 140]) {
    song.tempo(bpm)
    await song.settled()
    const engine = player(song.samples)
    engine.use(song.plan())
    engine.launch(1)
    const cycle = Math.round((BEATS * 60 * RATE) / bpm)
    const heard = engine.render(3 * cycle)
    const middle = measure(heard.subarray(cycle + cycle / 4, 2 * cycle - cycle / 4))
    const seam = measure(heard.subarray(2 * cycle - 4800, 2 * cycle + 4800))
    const words = `${bpm} bpm: ${JSON.stringify({ middle, seam })}`
    if (process.env.SHOW) console.log(words)
    // A cycle that is not a whole number of frames leaves one out now and then, which is a change twice as large.
    assert.ok(seam.step < 2 * middle.step, words)
    assert.ok(seam.low > 0.7 * middle.low && seam.high < 1.2 * middle.high, words)
  }
})
