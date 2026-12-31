import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createAudio } from './audio.js'
import { Engine } from './engine.js'
import { savedAudioIds } from './store.js'
import { openStretch } from './stretch-loop.js'
import { createStretches, stretchRows, workersFor } from './stretches.js'
import { chunks, instantiate, lend, planSamples, planSeconds, pull, stretch } from './wasm.js'

const RATE = 8000
const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const module = new WebAssembly.Module(bytes)
const stretchModule = new WebAssembly.Module(await readFile(new URL('../dist/stretch.wasm', import.meta.url)))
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
    next: () => stretchRows(read('app_stretch_next', Float64Array)),
    started: (id, frames) => !!x.app_stretch_started(h, id, frames),
    map: (id) => pull(x, Float64Array, (ptr, length) => x.app_stretch_map(h, id, ptr, length)),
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
  const stretches = createStretches({
    app: parts.app, store, audio, wasm: async () => stretchModule, report: (text) => log.reports.push(text), later: (run) => run(),
    work(question) {
      log.asked.push(question.change)
      const step = openStretch(question)
      return work?.(question) ?? { step: async (channels) => step(channels), stop: () => log.stopped++ }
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
  const { stretches, log } = rig(parts, { work: () => (hold ? { step: () => new Promise(() => {}), stop: () => halted++ } : undefined) })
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
  assert.deepEqual(log.asked, [{ speed: lost.speed, semitones: lost.pitch, mode: lost.stretch_mode ?? 0, from: 0, dur: 0, loop: false }])
  assert.ok(planSamples(parts.plan()).every((id) => parts.samples.has(id)))
})

test('audio that cannot be made is reported and not asked for again', async () => {
  const parts = song(90)
  const { stretches, log } = rig(parts, { work: () => ({ step: () => Promise.reject(Error('out of memory')), stop() {} }) })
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
      createGain() { return { connect() {}, disconnect() {} } }
    },
    // The guard of the previews has a port of its own.
    AudioWorkletNode: class {
      constructor(_, name) { this.port = name === 'bloodline-engine' ? port : { postMessage() {} } }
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

/** The host's part alone. The app is `rows`, and steps are done only when they are let `go`, a number of them at a time. */
function bench(rows, { seconds = 100, places = 1 } = {}) {
  const sample = { rate: RATE, channels: [Float32Array.from({ length: seconds * RATE }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE))] }
  const log = { order: [], started: [], done: [], patched: [], provided: [], dropped: [], kept: new Map(), stopped: 0, most: 0 }
  const rest = { heard: 1, silent: 0 }
  const ready = []
  const waiting = []
  const stretches = createStretches({
    app: {
      ready: () => ready,
      map: () => [],
      next: () => rows.map((row) => ({ sample: 1, speed: 1.25, semitones: row.id, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, ...rest, ...row })),
      started: (id, frames) => void log.started.push([id, frames]),
      done(id) {
        log.done.push(id)
        rows.splice(rows.findIndex((row) => row.id === id), 1)
        ready.push(id)
        return true
      },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async (id, made) => void log.kept.set(id, made) },
    audio: {
      sampleRate: () => RATE, provide: async (id) => void log.provided.push(id), dropSample: (id) => log.dropped.push(id),
      patch: (id, at, [data]) => log.patched.push([id, at, data.length]),
    },
    wasm: async () => stretchModule, report: assert.fail, later: (run) => run(), room: () => places,
    work(question) {
      const step = openStretch(question)
      return {
        async step(channels) {
          await new Promise((resolve) => {
            waiting.push(resolve)
            log.most = Math.max(log.most, waiting.length)
          })
          log.order.push(question.change.semitones)
          return step(channels)
        },
        stop: () => log.stopped++,
      }
    },
  })
  const soon = () => new Promise((resolve) => setTimeout(resolve, 1))
  async function until(done) {
    for (let i = 0; i < 3000 && !done(); i++) await soon()
    assert.ok(done())
  }
  async function go(count = Infinity) {
    for (; count && rows.length; count--) {
      await until(() => waiting.length || !rows.length)
      waiting.shift()?.()
      await soon()
    }
  }
  return { stretches, sample, log, rest, until, go }
}

test('a long recording can be heard before all of it is done, and ends up as if made at once', async () => {
  const { stretches, sample, log, until, go } = bench([{ id: 7, semitones: 0 }])
  stretches.sync()
  await go(3)
  await until(() => log.started.length)
  const { channels: [data] } = stretches.sample(7)
  assert.deepEqual(log.started, [[7, 80 * RATE]])
  assert.deepEqual(log.provided, [7])
  const whole = stretch(instantiate(module), { speed: 1.25, semitones: 0 }, sample)[0]
  assert.deepEqual(data.slice(0, 1 << 16), whole.slice(0, 1 << 16))
  // What is still missing is the recording at another speed, in time.
  for (const at of [40, 60, 79]) assert.ok(Math.abs(data[at * RATE] - sample.channels[0][at * 1.25 * RATE]) < 1e-6)
  await go()
  assert.deepEqual(log.done, [7])
  assert.ok(log.patched.length > 0)
  assert.deepEqual(log.kept.get(7).channels[0], whole)
  assert.deepEqual(log.dropped, [])
  assert.equal(log.stopped, 1)
})

test('a jump goes on from there, and the pieces meet without a hole or a bump', async () => {
  const rows = [{ id: 7, semitones: 0 }]
  const { stretches, log, until, go } = bench(rows, { seconds: 200 })
  stretches.sync()
  await go(3)
  await until(() => log.started.length)
  rows[0].at = 120
  const before = log.patched.length
  stretches.sync()
  await go(4)
  assert.ok(log.patched.slice(before).some(([, at]) => at === 96 * RATE))
  await go()
  const [data] = log.kept.get(7).channels
  assert.equal(data.length, 160 * RATE)
  const level = (from) => Math.sqrt(data.subarray(from, from + 400).reduce((sum, v) => sum + v * v, 0) / 400)
  for (let at = 4000; at < data.length - 4000; at += 200) {
    const now = level(at)
    assert.ok(now > 0.18 && now < 0.36, `level ${now} at ${at / RATE} s`)
  }
  // No clicks: a sine of 220 Hz moves by at most 0.07 from frame to frame.
  for (let i = 4001; i < data.length - 4000; i++) assert.ok(Math.abs(data[i] - data[i - 1]) < 0.12, `a jump at ${i / RATE} s`)
})

test('what sounds together gets on together, what sounds later comes after it', async () => {
  const { stretches, log, go } = bench([{ id: 1 }, { id: 2 }, { id: 3, wait: 30 }], { seconds: 60 })
  stretches.sync()
  await go(6)
  assert.deepEqual(log.order.toSorted(), [1, 1, 1, 2, 2, 2])
  await go()
  assert.equal(log.order.indexOf(3) > 6, true)
  assert.equal(log.kept.size, 3)
})

test('several steps run at once, and what nobody needs any more ends', async () => {
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]
  const { stretches, log, until, go } = bench(rows, { seconds: 30, places: 2 })
  stretches.sync()
  await until(() => log.most === 2)
  rows.splice(0, 1)
  stretches.sync()
  assert.equal(log.stopped, 1)
  await go()
  await until(() => !rows.length)
  assert.deepEqual(log.done.toSorted(), [2, 3, 4])
  assert.equal(log.stopped, 4)
})

test('an export waits for what is heard, and other work may go on', async () => {
  const { stretches, log, rest, go } = bench([{ id: 1 }, { id: 2, wait: 1e8 }, { id: 3, wait: 1e8 }], { seconds: 4 })
  const wait = stretches.settled('heard')
  await go(1)
  assert.ok(stretches.busy('heard'))
  Object.assign(rest, { heard: 0, silent: 1 })
  await go(1)
  await wait
  assert.ok(!stretches.busy('heard') && stretches.busy('clips') && stretches.busy())
  // Short ones are not played before they are complete.
  assert.deepEqual(log.started, [])
  stretches.forget()
})

test('one core stays free, and half of them while the song plays', () => {
  assert.deepEqual([1, 2, 4, 8, 32].map((cores) => workersFor(false, cores)), [1, 1, 3, 6, 6])
  assert.deepEqual([1, 2, 4, 8, 32].map((cores) => workersFor(true, cores)), [1, 1, 2, 4, 6])
})
