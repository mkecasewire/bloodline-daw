import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { connectClipJobs, createClipJobs, lineAfter, removed, shapeLevel } from './clip-job.js'
import { instantiate, lend, pull } from './wasm.js'

// Run the same module the browser loads. Only the message ports need a shim.
class WebWorker {
  constructor(url) {
    this.thread = new Thread(`
      const { parentPort, workerData } = require('node:worker_threads')
      globalThis.WorkerGlobalScope = class {}
      globalThis.location = new URL(workerData)
      globalThis.onmessage = null
      globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer)
      const ready = import(workerData)
      parentPort.on('message', async data => { await ready; onmessage({ data }) })
    `, { eval: true, workerData: url.href })
    this.thread.on('message', (data) => this.onmessage({ data }))
    this.thread.on('error', (error) => this.onerror(error))
  }
  postMessage(data, transfer) { this.thread.postMessage(data, transfer) }
  terminate() { this.thread.terminate() }
}

const request = { tool: 'invert', clip: 3, settings: { strength: 1 } }

function setup(t, overrides = {}) {
  const workers = []
  const original = globalThis.Worker
  globalThis.Worker = class {
    constructor(url) { this.url = url; workers.push(this) }
    postMessage(input) { this.input = structuredClone(input) }
    send(data) { this.onmessage({ data }) }
    terminate() { this.stopped = true }
  }
  const channels = [1, -1].map((sign) => Float32Array.from({ length: 128 }, (_, i) => sign * (i + 1) / 128))
  const source = { sample: 7, channels, rate: 8000, offset: 0.002, dur: 0.01, gain: 0.7, fadeIn: 0.001, fadeOut: 0, line: [] }
  const clips = new Map([[3, 7], [4, 7]])
  const stored = new Map([[7, source]])
  const progress = [], errors = [], imported = [], cancelled = []
  const jobs = createClipJobs({
    read: async (clip) => clips.has(clip) ? source : null,
    importSample: async (tool, sample) => {
      imported.push({ tool, sample })
      return { id: 8, cancel() { cancelled.push(8) } }
    },
    replace(clip, id, offset, dur, sample) {
      if (!clips.has(clip)) return false
      stored.set(id, { ...sample, offset, dur })
      clips.set(clip, id)
      return true
    },
    progress: (value) => progress.push(value),
    report: (message) => errors.push(message),
    ...overrides,
  })
  t.after(() => { jobs.stop(); globalThis.Worker = original })
  return { jobs, source, workers, clips, stored, imported, cancelled, progress, errors }
}

test('connected clip jobs start Reverse and Repair gaps and keep only unrepaired marks', async (t) => {
  const { workers, errors } = setup(t)
  const memory = new WebAssembly.Memory({ initial: 1 })
  function write(ptr, data) {
    if (ptr) new data.constructor(memory.buffer, ptr, data.length).set(data)
    return data.length
  }
  const audio = { rate: 8000, channels: [new Float32Array(8000)] }
  const marked = [0.25, 1 / 64]
  for (const [edit, gaps] of [['Reverse', []], ['Reverse', marked], ['Repair gaps', marked]]) {
    const bytes = new TextEncoder().encode(JSON.stringify({ clip: 3, tool: edit, settings: { edit } }))
    const marks = []
    const x = {
      memory, blood_alloc: () => 16, blood_free() {}, app_job() {},
      app_job_request: (h, p) => write(p, bytes),
      app_clip_source: (h, clip, p) => write(p, Float64Array.of(7, 0, 1, 0, 0, 1)),
      app_sample_gaps(h, sample, p) {
        assert.deepEqual([h, sample], [42, 7])
        return write(p, Float64Array.from(gaps))
      },
      app_clip_replace: () => true,
      app_use_gaps: (h, p, n) => marks.push(...new Float64Array(memory.buffer, p, n)),
    }
    let applied
    const jobs = connectClipJobs({
      ui: () => ({ exports: x, handle: 42, wake() {} }),
      store: { sample: async () => audio, putSample() {} }, importSample: async () => 8,
      enqueue: (run) => { applied = run() }, report: (error) => errors.push(error),
    })
    jobs.register(edit, 'worker.js')
    const preview = { stop() {} }
    jobs.perform(67, 0, preview)
    await new Promise(setImmediate)
    assert.deepEqual(errors, [])
    const worker = workers.shift()
    assert.deepEqual(worker.input.settings, edit === 'Repair gaps' ? { edit, gaps: Float64Array.from(marked) } : { edit })
    worker.send({ channels: audio.channels, offset: 0, dur: 1 })
    jobs.perform(67, 1, preview)
    assert.equal(await applied, true)
    assert.deepEqual(marks, edit === 'Reverse' && gaps.length ? [8, 0.75 - 1 / 64, 1 / 64] : [])
  }
})

test('notes a tool heard arrive before its result', async (t) => {
  const order = []
  const { jobs, workers } = setup(t, {
    notes: (clip, rows) => order.push([clip, ...rows]),
    progress: (value) => order.push(value),
  })
  const started = jobs.start(request)
  await new Promise(setImmediate)
  const { channels, offset, dur } = workers[0].input
  workers[0].send({ channels, offset, dur, notes: Float64Array.of(0, 1, 60, 61) })
  assert.equal(await started, true)
  assert.deepEqual(order, [0, [3, 0, 1, 60, 61], 1])
})

test('a tool that works in pieces asks for them, shows notes early and gives its result back in parts', async (t) => {
  const heard = []
  const { jobs, workers, source, progress } = setup(t, { notes: (clip, rows) => heard.push([clip, ...rows]) })
  jobs.register('pieces', 'pieces-worker.js', true)
  const started = jobs.start({ ...request, tool: 'pieces' })
  await new Promise(setImmediate)
  const [worker] = workers
  assert.deepEqual(worker.input, { settings: request.settings, rate: 8000, count: 2, frames: 128, offset: 0.002, dur: 0.01 })
  const room = () => [new Float32Array(50), new Float32Array(50)]
  worker.send({ need: [16, 20], parts: room() })
  assert.deepEqual(worker.input.parts.map((c) => c.slice(0, 4)), source.channels.map((c) => c.slice(16, 20)))
  assert.equal(source.channels[0].length, 128)
  worker.send({ found: [0, 1, 60, 61] })
  worker.send({ made: { at: 0, count: 50, frames: 80 }, parts: room().map((c) => c.fill(0.1)) })
  worker.send({ made: { at: 50, count: 30, frames: 80 }, parts: room().map((c) => c.fill(0.2)) })
  worker.send({ offset: 0, dur: 0.01, notes: [0, 1, 60, 61, 1, 2, 62, 62] })
  assert.equal(await started, true)
  assert.deepEqual(heard, [[3, 0, 1, 60, 61], [3, 0, 1, 60, 61, 1, 2, 62, 62]])
  assert.deepEqual([...jobs.after.channels[0]], [...new Float32Array(80).fill(0.1, 0, 50).fill(0.2, 50)])
  assert.equal(progress.at(-1), 1)
  // Closing the panel stops the work at once, and what still arrives is not taken.
  jobs.start({ ...request, tool: 'pieces' })
  await new Promise(setImmediate)
  jobs.stop()
  assert.equal(workers[1].stopped, true)
  workers[1].input = null
  workers[1].send({ need: [0, 4], parts: room() })
  assert.equal(workers[1].input, null)
})

test('for several clips a tool gets more of the recording, only the clip is heard, and messages name it', async (t) => {
  const { jobs, workers, errors } = setup(t)
  const part = { from: 0.001, dur: 0.014, name: 'Voice' }
  const started = jobs.start({ ...request, part })
  await new Promise(setImmediate)
  const { input } = workers[0]
  assert.deepEqual([input.offset, input.dur], [0.001, 0.014])
  workers[0].send({ channels: input.channels.map((c) => c.slice(8, 120)), offset: 0, dur: 0.014 })
  assert.equal(await started, true)
  assert.deepEqual([jobs.before.offset, jobs.before.dur, jobs.after.dur], [0.002, 0.01, 0.01])
  assert.ok(Math.abs(jobs.after.offset - 0.001) < 1e-12)
  assert.equal(jobs.after.channels[0].length, 112)

  jobs.start({ ...request, part })
  await new Promise(setImmediate)
  workers[1].send({ error: 'No hum' })
  assert.deepEqual(errors, ['Voice: No hum'])
})

test('of several clips one with nothing to repair gives its own recording back, and no other is stored', async (t) => {
  const { jobs, workers, errors, imported } = setup(t, { read: async () => ({ channels: [new Float32Array(480)], rate: 48000, offset: 0, dur: 0.01, sample: 5 }), replace: (...given) => replaced.push(given) })
  const replaced = []
  const started = jobs.start({ ...request, part: { from: 0, dur: 0.01, name: 'Voice', others: true } })
  await new Promise(setImmediate)
  workers[0].send({ error: 'No hum', nothing: true })
  assert.equal(await started, true)
  assert.equal(await jobs.apply(), true)
  assert.deepEqual([replaced, imported, errors], [[[3, 5, 0, 0.01, null]], [], ['Voice: No hum. It is left as it was.']])
})

test('a clip up to the end of its recording works when rounding puts its end a hair behind', async (t) => {
  const rate = 44100
  const channels = [new Float32Array(14991).fill(0.5)]
  const offset = 3040 / rate
  const dur = channels[0].length / rate - offset
  assert.ok(offset + dur > channels[0].length / rate)
  const { jobs, workers, stored, errors } = setup(t, { read: async () => ({ channels, rate, offset, dur }) })
  const started = jobs.start(request)
  await new Promise(setImmediate)
  // As “Remove silence” answers.
  workers[0].send({ channels, offset, dur })
  assert.equal(await started, true)
  assert.equal(await jobs.apply(), true)
  assert.deepEqual(errors, [])
  const made = stored.get(8)
  assert.ok(made.offset + made.dur <= channels[0].length / rate && dur - made.dur < 1e-8)
})

test('invert leaves both clips untouched until Apply and stores only the new recording', async (t) => {
  const { jobs, source, clips, stored, imported, progress, errors } = setup(t)
  globalThis.Worker = WebWorker
  const original = structuredClone(source)
  assert.equal(await jobs.start(request), true)
  assert.deepEqual(progress, [0, 1])
  assert.deepEqual(jobs.before, { ...original, settings: request.settings })
  const inverse = original.channels.map((data) => data.map((x) => -x))
  assert.deepEqual(jobs.after.channels, inverse)
  assert.equal(imported.length, 0)
  assert.equal(stored.size, 1)
  assert.equal(await jobs.apply(), true)
  assert.equal(await jobs.apply(), false)
  assert.equal(clips.get(3), 8)
  assert.equal(clips.get(4), 7)
  assert.deepEqual(stored.get(7), original)
  assert.deepEqual(stored.get(8), { channels: inverse, rate: 8000, offset: 0.002, dur: 0.01 })
  assert.equal(imported.length, 1)
  assert.equal(jobs.before, undefined)
  assert.equal(jobs.after, undefined)
  assert.equal(progress.at(-1), -1)
  assert.deepEqual(errors, [])
})

test('what was removed is before minus after, also when their lengths differ by a frame', () => {
  const before = { rate: 8000, channels: [Float32Array.of(1, 0.5, 0.25), Float32Array.of(1, 1, 1)] }
  const after = { rate: 8000, channels: [Float32Array.of(0.5, 0.5), Float32Array.of(1, 0, 1)] }
  assert.deepEqual(removed(before, after), { rate: 8000, channels: [Float32Array.of(0.5, 0, 0.25), Float32Array.of(0, 1, 0)] })
})

test('an interrupted or superseded worker cannot publish a late result', async (t) => {
  const { jobs, workers, progress, source, errors, imported } = setup(t)
  jobs.register('custom', 'custom-worker.js')
  const first = jobs.start({ ...request, tool: 'custom' })
  await Promise.resolve()
  const worker = workers[0]
  assert.equal(worker.url, 'custom-worker.js')
  assert.deepEqual(worker.input, {
    settings: request.settings, rate: 8000, channels: source.channels, offset: 0.002, dur: 0.01,
  })
  worker.send({ progress: 0.4 })
  assert.equal(progress.at(-1), 0.4)
  const second = jobs.start(request)
  assert.equal(await first, false)
  assert.equal(worker.stopped, true)
  worker.send(source)
  worker.onerror(Error('too late'))
  assert.equal(progress.at(-1), 0)
  workers[1].send({ progress: 1 })
  assert.equal(await jobs.apply(), false)
  jobs.stop()
  assert.equal(workers[1].stopped, true)
  assert.equal(await second, false)
  workers[1].send(source)
  assert.equal(jobs.after, undefined)
  assert.equal(progress.at(-1), -1)
  assert.deepEqual(imported, [])
  assert.deepEqual(errors, [])
})

test('stopping during a storage read prevents the worker from starting', async (t) => {
  let finish
  const { jobs, workers, source } = setup(t, { read: () => new Promise((resolve) => { finish = resolve }) })
  const pending = jobs.start(request)
  jobs.stop()
  assert.equal(await pending, false)
  finish(source)
  await Promise.resolve()
  assert.equal(workers.length, 0)
})

test('deletion during processing prevents the swap and discards a staged import', async (t) => {
  const { jobs, clips, workers, source, stored, cancelled, errors } = setup(t)
  const pending = jobs.start(request)
  await Promise.resolve()
  clips.delete(3)
  workers[0].send(source)
  await pending
  assert.equal(await jobs.apply(), false)
  assert.deepEqual(cancelled, [8])
  assert.equal(stored.size, 1)
  assert.equal(clips.get(4), 7)
  assert.equal(errors.length, 1)
})

test('cancelling a pending Apply drops the import and a queued Apply cannot use a newer result', async (t) => {
  let finish, cancelled = false
  const { jobs, workers, source, stored } = setup(t, {
    importSample: () => new Promise((resolve) => { finish = resolve }),
  })
  const first = jobs.start(request)
  await Promise.resolve()
  workers[0].send(source)
  await first
  const old = jobs.after
  const applying = jobs.apply()
  assert.equal(await jobs.apply(), false)
  const second = jobs.start({ ...request, clip: 4 })
  finish({ id: 8, cancel() { cancelled = true } })
  assert.equal(await applying, false)
  assert.equal(cancelled, true)
  workers[1].send(source)
  await second
  assert.equal(await jobs.apply(old), false)
  assert.equal(stored.size, 1)
  assert.equal(jobs.clip, 4)
})

test('a failed job stops and reports a problem without importing its output', async (t) => {
  const { jobs, workers, errors, progress, imported } = setup(t)
  const data = new Float32Array(128)
  const replies = [
    { error: 'tool failed' },
    { channels: [], offset: 0, dur: 1 },
    { channels: [data, data.subarray(1)], offset: 0, dur: 0.01 },
    { channels: [data], offset: -0.01, dur: 0.01 },
    { channels: [data], offset: NaN, dur: 0.01 },
    { channels: [data], offset: 0, dur: 0.0009 },
    { channels: [data], offset: 0.0061, dur: 0.01 },
  ]
  for (const reply of replies) {
    const pending = jobs.start(request)
    await Promise.resolve()
    workers.at(-1).send(reply)
    assert.equal(await pending, false)
    assert.equal(workers.at(-1).stopped, true)
    assert.equal(progress.at(-1), -1)
    assert.equal(await jobs.apply(), false)
  }
  assert.deepEqual(imported, [])
  assert.equal(errors.length, replies.length)
})

test('a level line goes straight from point to point, holds at its ends and moves with the sound of a tool', () => {
  const ones = () => new Float32Array(10).fill(1)
  const near = (data, wanted) => data.forEach((v, i) => assert.ok(Math.abs(v - wanted[i]) < 1e-6, `${i}: ${v}`))
  const data = ones()
  // The recording begins at 1 s, with ten frames a second.
  shapeLevel([data], 10, 1, [1.2, 0, 1.6, 2])
  near(data, [0, 0, 0, 0.5, 1, 1.5, 2, 2, 2, 2])
  const untouched = ones()
  shapeLevel([untouched], 10, 1, [])
  near(untouched, ones())

  const before = { offset: 1, dur: 1, line: [1.2, 0, 1.6, 2] }
  const longer = lineAfter(before, { offset: 0, dur: 2, settings: { edit: 'Loop' } })
  near(longer, [0.4, 0, 1.2, 2])
  near(lineAfter(before, { offset: 0, dur: 1, settings: { edit: 'Reverse' } }), [0.4, 2, 0.8, 0])
  assert.deepEqual(lineAfter({ ...before, line: [] }, { offset: 0, dur: 1 }), [])
})

test('the wasm host can read a clip and replace it without placing a second clip', async (t) => {
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1440, 900, 0)
  t.after(() => x.close_surface(h))
  const save = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
  function sample(level) {
    const id = lend(x, [new TextEncoder().encode('loop')], (p, n) => x.app_import_begin(h, p, n, 8000, 1, 8000))
    assert.ok(id)
    assert.ok(lend(x, [new Float32Array(8000).fill(level)], (p, n) => x.app_import_feed(h, id, p, n, p, n)))
    return id
  }

  const old = sample(0.5)
  assert.ok(x.app_import_end(h, old, -1, -1))
  const [clip] = save().project.clips
  const read = () => [...pull(x, Float64Array, (p, n) => x.app_clip_source(h, clip.id, p, n))]
  assert.deepEqual(read(), [old, 0, 1, 0, 0, 1])
  assert.equal(x.app_clip_source(h, 0, 0, 0), 0)
  const plain = save()
  const lined = structuredClone(plain)
  lined.project.clips[0].line = [{ at: 0.25, level: 0.5 }, { at: 0.75, level: 2 }]
  const put = (song) => lend(x, [new TextEncoder().encode(JSON.stringify(song))], (p, n) => x.app_load(h, p, n))
  assert.ok(put(lined))
  assert.deepEqual(read(), [old, 0, 1, 0, 0, 1, 0.25, 0.5, 0.75, 2])
  assert.ok(put(plain))
  assert.equal(x.app_job_request(h, 0, 0), 0)
  const fresh = sample(-0.5)
  const before = x.app_revision(h)
  assert.equal(x.app_clip_replace(h, clip.id, fresh, NaN, 0.5), 0)
  assert.equal(x.app_revision(h), before)
  assert.ok(x.app_clip_replace(h, clip.id, fresh, 0.25, 0.5))
  assert.deepEqual(read(), [fresh, 0.25, 0.5, 0, 0, 1])
  assert.deepEqual(save().project.clips, [{ ...clip, sample: fresh, offset: 0.25, dur: 0.5 }])
})

test('a message goes away when a tool works again', async (t) => {
  const taken = []
  const { jobs, workers, errors } = setup(t, { forget: (message) => taken.push(message) })
  jobs.start(request)
  await new Promise(setImmediate)
  workers[0].send({ error: 'No hum', nothing: true })
  assert.deepEqual([errors, taken], [['No hum'], []])
  const started = jobs.start(request)
  await new Promise(setImmediate)
  const { channels, offset, dur } = workers[1].input
  workers[1].send({ channels, offset, dur })
  assert.equal(await started, true)
  assert.deepEqual(taken, ['No hum'])
})

test('the original under covered places is worked on instead of what the clip plays', async (t) => {
  const original = { rate: 8000, channels: [new Float32Array(400).fill(0.25), new Float32Array(400).fill(0.25)] }
  const { jobs, workers, stored } = setup(t, { sample: async (id) => id === 5 ? original : null })
  const started = jobs.start({ ...request, part: { from: 0, dur: 0.05, name: 'Voice', others: true, sample: 5 } })
  await new Promise(setImmediate)
  const { input } = workers[0]
  assert.deepEqual([input.offset, input.dur, input.channels[0].length, input.channels[0][0]], [0, 0.05, 400, 0.25])
  workers[0].send({ channels: input.channels, offset: 0, dur: 0.05 })
  assert.equal(await started, true)
  assert.equal(await jobs.apply(), true)
  assert.equal(stored.get(8).channels[0].length, 400)
})

test('a new recording has the name of its track in front', async (t) => {
  const { jobs, imported } = setup(t)
  globalThis.Worker = WebWorker
  await jobs.start({ ...request, track: 'Voice' })
  await jobs.apply()
  assert.equal(imported[0].tool, 'Voice - Turn upside down')
})
