import test from 'node:test'
import assert from 'node:assert/strict'
import { connectListening } from './clip-listen.js'
import { CHUNK } from './wasm.js'

function setup(t, { mono = false, frames = 8000, refuse = false, unmix } = {}) {
  const old = globalThis.Worker
  let worker
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage(data) { this.input = data }
    send(data) { this.onmessage({ data }) }
    terminate() { this.stopped = true }
  }
  t.after(() => { globalThis.Worker = old })
  const audio = { rate: 8000, channels: Array.from({ length: mono ? 1 : 2 }, () => new Float32Array(frames)) }
  const replies = [], cancelled = [], saved = [], errors = [], feeds = []
  const memory = new WebAssembly.Memory({ initial: 4 })
  let top = 16, next = 10, finished
  let feeding
  const firstBlock = new Promise((resolve) => { feeding = resolve })
  const x = {
    memory,
    blood_alloc(n) { const at = top; top += Math.ceil(n / 16) * 16; return at },
    blood_free(ptr) { top = ptr },
    app_clip_source(h, clip, ptr, length) {
      if (length) new Float64Array(memory.buffer, ptr, length).set([1, 0.25, 0.5, 0, 0, 1])
      return 6
    },
    app_import_begin() { return next++ },
    app_import_feed(h, id, ptr, n) { feeds.push([id, n]); feeding(); return true },
    app_import_cancel(h, id) { cancelled.push(id) },
    app_listen(h, clip, p, ptr, n) {
      replies.push([clip, p, ...new Float64Array(memory.buffer, ptr, n)])
      return p !== 1 || !refuse
    },
  }
  const played = []
  const dispatch = connectListening({
    unmix,
    preview: () => ({ select(id) { if (id) played.push(dispatch.sample(id)) }, play() {} }),
    ui: () => ({ exports: x, handle: 1n, wake() {} }),
    store: { sample: async () => audio, putSample: (id) => saved.push(id) },
    enqueue(job) { finished = job() },
    report(error) { errors.push(error) },
  })
  return { dispatch, played, audio, replies, saved, errors, feeds, cancelled, firstBlock,
    async start(effect) { dispatch(effect, 7); await Promise.resolve(); return worker },
    stop() { dispatch(64, 0) },
    done() { return finished },
  }
}

test('key analysis sends only the clip window and returns both keys and the timed chords', async (t) => {
  const s = setup(t)
  const worker = await s.start(60)
  assert.equal(worker.input.frames, 4000)
  worker.send({ result: { key: [0, 0, 0.8], runnerUp: [9, 1, 0.6], chords: [[0, 0.5, 0, 0]] } })
  await s.done()
  assert.deepEqual(s.replies.at(-1), [7, 1, 0, 0, 0.8, 9, 1, 0.6, 0, 0.5, 0, 0])
  assert.deepEqual(s.saved, [])
})

test('a split keeps the entire source and stores all recordings only after placement', async (t) => {
  const s = setup(t)
  const worker = await s.start(61)
  assert.equal(worker.input.frames, 8000)
  worker.send({ result: [s.audio, s.audio, s.audio] })
  await s.done()
  assert.deepEqual(s.replies.at(-1), [7, 1, 10, 11, 12])
  assert.deepEqual(s.saved, [10, 11, 12])
  assert.deepEqual(s.errors, [])
})

test('stopping halfway releases the worker and creates no files', async (t) => {
  const s = setup(t)
  const worker = await s.start(63)
  worker.send({ progress: 0.5 })
  s.stop()
  await s.done()
  assert.ok(worker.stopped)
  assert.deepEqual(s.saved, [])
  assert.deepEqual(s.errors, [])
})

test('stopping while importing cancels an incomplete sample before its last chunk', async (t) => {
  const s = setup(t, { frames: CHUNK + 1 })
  const worker = await s.start(62)
  worker.send({ result: [s.audio, s.audio] })
  await s.firstBlock
  s.stop()
  await s.done()
  assert.deepEqual(s.feeds, [[10, CHUNK]])
  assert.deepEqual(s.cancelled, [10])
  assert.deepEqual(s.saved, [])
})

test('refusing stale parts drops every import and never writes to storage', async (t) => {
  const s = setup(t, { refuse: true })
  const worker = await s.start(62)
  worker.send({ result: [s.audio, s.audio] })
  await s.done()
  assert.deepEqual(s.cancelled, [10, 11])
  assert.deepEqual(s.saved, [])
  assert.equal(s.errors.length, 1)
})

test('centre separation explains a mono source', async (t) => {
  const s = setup(t, { mono: true })
  await s.start(62)
  await s.done()
  assert.match(s.errors[0], /stereo/)
  assert.deepEqual(s.saved, [])
})

test('four estimates preview only the trimmed region and wait for acceptance before importing', async (t) => {
  const s = setup(t)
  for (const accept of [false, true]) {
    const worker = await s.start(64)
    assert.equal(worker.input.method, 3)
    worker.send({ result: Array.from({ length: 4 }, (_, i) => ({
      rate: 8000, channels: [Float32Array.from({ length: 8000 }, (_, j) => i + j / 8000)],
    })) })
    await s.done()
    assert.deepEqual(s.replies.at(-1), [7, 0.9, 4])
    for (let part = 1; part <= 4; part++) {
      s.dispatch(64, -part)
      const heard = s.played.at(-1).channels[0]
      assert.equal(heard[0], part - 1 + 0.25)
      assert.equal(heard.length, 4000)
    }
    s.dispatch(64, -5)
    assert.deepEqual(s.saved, [])
    if (!accept) s.stop()
    s.dispatch(64, -6)
    await s.done()
    assert.deepEqual(s.saved, accept ? [10, 11, 12, 13] : [])
  }
  assert.deepEqual(s.errors, [])
})

test('desktop split waits for a yes and keeps audio temporary until Use four tracks', async t => {
  const calls = []
  const unmix = {
    async fetch() { calls.push('fetch') },
    stop() { calls.push('stop') },
    async run(sample, { progress }) {
      calls.push('run')
      progress(0.5)
      return Array(4).fill(sample)
    },
  }
  const s = setup(t, { unmix })
  await s.dispatch(472, 7)
  assert.deepEqual(calls, ['fetch', 'run'])
  assert.deepEqual(s.replies.at(-1), [7, 0.9, 4])
  s.dispatch(64, -3)
  assert.equal(s.played[0].channels[0].length, 4000)
  assert.deepEqual(s.saved, [])
  s.dispatch(64, -6)
  await s.done()
  assert.deepEqual(s.saved, [10, 11, 12, 13])
  await s.dispatch(471, 8)
  s.stop()
  s.dispatch(64, -6)
  assert.deepEqual(calls, ['fetch', 'run', 'run'])
  assert.equal(s.saved.length, 4)
  assert.deepEqual(s.errors, [])
})
