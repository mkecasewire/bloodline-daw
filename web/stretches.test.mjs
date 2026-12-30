import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createAudio } from './audio.js'
import { Engine } from './engine.js'
import { savedAudioIds } from './store.js'
import { createStretches } from './stretches.js'
import { chunks, instantiate, lend, planSamples, planSeconds, pull, stretch } from './wasm.js'

const RATE = 8000
const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const module = new WebAssembly.Module(bytes)
const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
const encode = (value) => new TextEncoder().encode(value)

/** Two seconds with a click every half. */
function clicks(hz) {
  const data = new Float32Array(2 * RATE)
  for (let at = 0; at < data.length; at += RATE / 2) {
    for (let i = 0; i < 200; i++) data[at + i] = 0.8 * Math.exp(-i / 30) * Math.cos((2 * Math.PI * hz * i) / RATE)
  }
  return { rate: RATE, channels: [data] }
}

/** The app with 50 clips, end to end, whose audio runs at 60 bpm: two recordings, each at two pitches. */
function song(bpm) {
  const h = x.open_surface(800, 600, 0)
  const samples = new Map()
  for (const hz of [900, 1300]) {
    const sample = clicks(hz)
    const id = lend(x, [encode('Clicks')], (name, length) => x.app_import_begin(h, name, length, RATE, 1, 2 * RATE))
    lend(x, [sample.channels[0]], (data, length) => x.app_import_feed(h, id, data, length, data, length))
    samples.set(id, sample)
  }
  assert.ok(x.app_import_end(h, 1, -1, -1))
  const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
  const save = () => JSON.parse(new TextDecoder().decode(read('app_save', Uint8Array)))
  const load = (json) => assert.ok(lend(x, [encode(JSON.stringify(json))], (ptr, length) => x.app_load(h, ptr, length)))
  const json = save()
  const [clip] = json.project.clips
  json.project.clips = Array.from({ length: 50 }, (_, i) => ({ ...clip, id: 100 + i, sample: 1 + (i % 2), start: 2 * i, tempo: 60, pitch: i % 4 < 2 ? 0 : 3 }))
  json.project.next_id = 1000
  json.project.bpm = bpm
  load(json)
  const app = {
    ready: () => read('app_stretches', Uint32Array),
    next() {
      const [id, sample, speed, semitones, from, dur] = read('app_stretch_next', Float64Array)
      return id && { id, sample, speed, semitones, from, dur }
    },
    done: (id, frames) => !!x.app_stretch_done(h, id, frames),
    drop: (id) => !!x.app_stretch_drop(h, id),
  }
  return { app, samples, save, load, plan: () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length)) }
}

/** Plays the plan and returns how far the click of each half beat of the recordings is from its place, in seconds. */
function lateness(plan, bpm, find) {
  const engine = new Engine(module, RATE)
  for (const id of planSamples(plan)) {
    const { channels } = find(id)
    assert.ok(engine.begin(id, channels.length, channels[0].length))
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  assert.equal(lend(engine.x, [plan], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  engine.x.bl_play(engine.handle, 0)
  const frames = Math.ceil(planSeconds(plan) * RATE)
  const heard = new Float32Array(frames + 4096)
  const ptr = engine.x.blood_alloc(4096 * 8, 16) >>> 0
  for (let at = 0; at < frames; at += 4096) {
    engine.x.bl_render(engine.handle, ptr, 4096, ptr + 4096 * 4, 4096)
    heard.set(new Float32Array(engine.x.memory.buffer, ptr, 4096), at)
  }
  const half = (0.5 * 60) / bpm
  let worst = 0
  // Half way into the clicks before and after. The first click has nothing before it.
  for (let n = 1; n < 200; n++) {
    const from = Math.round((n - 0.5) * half * RATE)
    let peak = 0
    let place = 0
    for (let i = from; i < from + half * RATE; i++) if (Math.abs(heard[i]) > peak) [peak, place] = [Math.abs(heard[i]), i]
    assert.ok(peak > 0.1, `click ${n} is missing`)
    worst = Math.max(worst, Math.abs(place / RATE - n * half))
  }
  return worst
}

function rig(parts, { work } = {}) {
  const log = { asked: [], dropped: [], provided: [], reports: [], stopped: 0 }
  const store = {
    has: (id) => parts.samples.has(id),
    sample: async (id) => parts.samples.get(id),
    putSample: async (id, sample) => void parts.samples.set(id, sample),
  }
  const audio = { provide: async (id) => void log.provided.push(id), dropSample: (id) => log.dropped.push(id) }
  const one = instantiate(module)
  const stretches = createStretches({
    app: parts.app, store, audio, wasm: async () => bytes, report: (text) => log.reports.push(text), later: (run) => run(),
    work(question) {
      log.asked.push(question.change)
      return work?.(question) ?? { answer: Promise.resolve(stretch(one, question.change, question.sample)), stop: () => log.stopped++ }
    },
  })
  return { stretches, log }
}

test('50 clips are in time while their audio is made and after, also when the tempo changes in the middle', async () => {
  const parts = song(90)
  const find = (id) => parts.samples.get(id)
  assert.ok(lateness(parts.plan(), 90, find) < 0.001)
  let hold = false
  let halted = 0
  const { stretches, log } = rig(parts, { work: () => (hold ? { answer: new Promise(() => {}), stop: () => halted++ } : undefined) })
  await stretches.settled()
  // Two recordings at two pitches: 50 clips need four.
  assert.equal(log.asked.length, 4)
  assert.deepEqual(log.asked.map((ask) => ask.speed), [1.5, 1.5, 1.5, 1.5])
  assert.equal(planSamples(parts.plan()).length, 4)
  const late = lateness(parts.plan(), 90, find)
  assert.ok(late < 0.005, `${late} s late`)

  // Another tempo, and one more while the first piece for it is under way.
  hold = true
  const slower = parts.save()
  slower.project.bpm = 75
  parts.load(slower)
  stretches.sync()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.ok(stretches.busy())
  assert.ok(lateness(parts.plan(), 75, find) < 0.006)
  hold = false
  const faster = parts.save()
  faster.project.bpm = 120
  parts.load(faster)
  await stretches.settled()
  assert.ok(halted > 0)
  assert.deepEqual(log.asked.slice(4).map((ask) => ask.speed), [1.25, 2, 2, 2, 2])
  assert.ok(lateness(parts.plan(), 120, find) < 0.005)
  // The engine forgets what was made for the first tempo.
  assert.ok(log.dropped.length >= 4)
  assert.deepEqual(log.reports, [])
})

test('it is busy until nothing is missing, also between two pieces and right after a song opened', async () => {
  const parts = song(90)
  const { stretches, log } = rig(parts)
  // An export asks this, and leaves out nothing only if it waits for all four.
  let asked = 0
  while (stretches.busy() && asked++ < 1000) await new Promise((resolve) => setTimeout(resolve))
  assert.equal(log.asked.length, 4)
  assert.equal(planSamples(parts.plan()).length, 4)
})

test('after a reload only what is missing from storage is made again', async () => {
  const parts = song(90)
  await rig(parts).stretches.settled()
  const saved = parts.save()
  assert.equal(saved.renders.length, 4)
  assert.deepEqual([...savedAudioIds(encode(JSON.stringify(saved)))].sort((a, b) => a - b), [...parts.samples.keys()].sort((a, b) => a - b))
  const [lost] = saved.renders
  parts.samples.delete(lost.id)
  parts.load(saved)
  const { stretches, log } = rig(parts)
  await stretches.settled()
  assert.deepEqual(log.asked, [{ speed: lost.speed, semitones: lost.pitch, from: 0, dur: 0 }])
  assert.ok(planSamples(parts.plan()).every((id) => parts.samples.has(id)))
})

test('audio that cannot be made is reported and not asked for again', async () => {
  const parts = song(90)
  const { stretches, log } = rig(parts, { work: () => ({ answer: Promise.reject(Error('out of memory')), stop() {} }) })
  await stretches.settled()
  await stretches.settled()
  assert.equal(log.asked.length, 4)
  assert.match(log.reports[0], /out of memory/)
  assert.ok(lateness(parts.plan(), 90, (id) => parts.samples.get(id)) < 0.001)
})

test('the engine makes room for a sample by forgetting those that nothing plays', async () => {
  const held = new Set()
  const posted = []
  const reports = []
  const port = {
    postMessage(message) {
      posted.push([message.type, message.id])
      let ok = true
      if (message.type === 'drop') held.delete(message.id)
      if (message.type === 'begin') {
        ok = held.size < 1
        if (ok) held.add(message.id)
      }
      if (message.type === 'begin' || message.type === 'write') queueMicrotask(() => port.onmessage({ data: { type: 'answer', ok } }))
    },
  }
  Object.assign(globalThis, {
    document: { hidden: false },
    AudioContext: class {
      state = 'running'
      sampleRate = RATE
      audioWorklet = { addModule: async () => {} }
      addEventListener() {}
    },
    AudioWorkletNode: class {
      port = port
      connect() {}
    },
    fetch: async () => ({ ok: true, arrayBuffer: async () => bytes }),
  })
  let sample = 1
  const plan = () => Float64Array.from([2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, sample, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, sample, 0, 0, 1, 1, 0, 0, 1, 0])
  const audio = createAudio({ store: { sample: async () => clicks(900) }, readPlan: plan, onState() {}, onSound() {}, report: (text) => reports.push(text) })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
  audio.planChanged()
  audio.gesture()
  await settle()
  assert.deepEqual([...held], [1])
  sample = 2
  audio.planChanged()
  await settle()
  assert.deepEqual([...held], [2])
  assert.deepEqual(posted.filter(([type]) => type === 'begin' || type === 'drop'), [['begin', 1], ['begin', 2], ['drop', 1], ['begin', 2]])
  assert.deepEqual(reports, [])
})
