import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEMO_ORDER, demoWorkerCount, renderDemoMessage, startDemoPool } from './demo-worker.js'

function fakeEngine() {
  const memory = new WebAssembly.Memory({ initial: 1 })
  let next = 64
  return {
    memory,
    blood_alloc(bytes) {
      const ptr = next
      next += bytes
      return ptr
    },
    blood_free() {},
    bl_demo_sample(index, bpm, rate, lp, ln, rp, rn) {
      if (index < 0 || index >= 4) return 0
      const frames = 8
      if (!lp) return frames
      const left = new Float32Array(memory.buffer, lp, ln)
      const right = new Float32Array(memory.buffer, rp, rn)
      for (let i = 0; i < frames; i++) {
        left[i] = index + i * 0.01 + bpm * 0.0001
        right[i] = -(index + i * 0.02) + rate * 0.000001
      }
      return frames
    },
  }
}

function makeFakeWorkerFactory() {
  const created = []
  const factory = () => {
    const record = {
      messages: [],
      terminated: 0,
      detached: 0,
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      postMessage(data) {
        record.messages.push(data)
      },
      terminate() {
        record.terminated++
      },
      reply(data) {
        record.onmessage?.({ data })
      },
      fail(message) {
        record.onerror?.({ message })
      },
    }
    created.push(record)
    return { worker: record, detach: () => { record.detached++ } }
  }
  return { created, factory }
}

test('demoWorkerCount bounds concurrency to [1, 4] and stem count', () => {
  assert.deepEqual(DEMO_ORDER, [2, 0, 1, 3])
  assert.equal(demoWorkerCount(0, 4), 4)
  assert.equal(demoWorkerCount(undefined, 4), 4)
  assert.equal(demoWorkerCount(1, 4), 1)
  assert.equal(demoWorkerCount(2, 4), 2)
  assert.equal(demoWorkerCount(8, 4), 4)
  assert.equal(demoWorkerCount(8, 2), 2)
  assert.equal(demoWorkerCount(4, 0), 0)
})

test('startDemoPool dispatches in priority order [2, 0, 1, 3] with bounded concurrency and cleans up workers', async () => {
  const { created, factory } = makeFakeWorkerFactory()
  const finished = []
  const wasm = new ArrayBuffer(8)

  const pool = startDemoPool({
    createWorker: factory,
    wasm,
    count: 4,
    bpm: 112,
    rate: 48000,
    concurrency: 16,
    onStem: (index) => finished.push(index),
  })

  assert.equal(created.length, 4)
  assert.deepEqual(created.map((w) => w.messages[0].index), [2, 0, 1, 3])
  assert.ok(created.every((w) => w.messages[0].wasm === wasm))

  // Finish out of order: Chords (2) first, Lead (3) next, Drums (0), Bass (1).
  for (const index of [2, 3, 0, 1]) {
    const worker = created.find((w) => w.messages[0].index === index)
    worker.reply({ index, channels: [new Float32Array([index]), new Float32Array([index === 0 ? 0 : -index])] })
  }

  const results = await pool.promise
  assert.deepEqual(finished, [2, 3, 0, 1])
  assert.deepEqual(results.map((pair) => pair[0][0]), [0, 1, 2, 3])
  assert.deepEqual(results.map((pair) => pair[1][0]), [0, -1, -2, -3])
  assert.ok(created.every((w) => w.terminated === 1 && w.detached === 1))
})

test('startDemoPool reuses workers when hardwareConcurrency is below 4 without resending wasm', async () => {
  const { created, factory } = makeFakeWorkerFactory()
  const wasm = new ArrayBuffer(8)
  const pool = startDemoPool({
    createWorker: factory,
    wasm,
    count: 4,
    bpm: 112,
    rate: 48000,
    concurrency: 2,
  })

  assert.equal(created.length, 2)
  assert.deepEqual(created.map((w) => w.messages[0].index), [2, 0])

  // Worker 0 finishes Chords (2) -> immediately receives Bass (1) without wasm.
  created[0].reply({ index: 2, channels: [new Float32Array([2])] })
  assert.equal(created[0].messages.length, 2)
  assert.equal(created[0].messages[1].index, 1)
  assert.equal(created[0].messages[1].wasm, undefined)

  // Worker 1 finishes Drums (0) -> immediately receives Lead (3) without wasm.
  created[1].reply({ index: 0, channels: [new Float32Array([0])] })
  assert.equal(created[1].messages.length, 2)
  assert.equal(created[1].messages[1].index, 3)
  assert.equal(created[1].messages[1].wasm, undefined)

  created[1].reply({ index: 3, channels: [new Float32Array([3])] })
  // Worker 1 has no more work so it terminates right away while worker 0 is still running.
  assert.equal(created[1].terminated, 1)
  assert.equal(created[0].terminated, 0)

  created[0].reply({ index: 1, channels: [new Float32Array([1])] })
  const results = await pool.promise
  assert.deepEqual(results.map((pair) => pair[0][0]), [0, 1, 2, 3])
  assert.ok(created.every((w) => w.terminated === 1 && w.detached === 1))
})

test('cancel terminates active workers immediately and ignores late messages', async () => {
  const { created, factory } = makeFakeWorkerFactory()
  const received = []
  const pool = startDemoPool({
    createWorker: factory,
    wasm: new ArrayBuffer(8),
    count: 4,
    bpm: 112,
    rate: 48000,
    concurrency: 4,
    onStem: (index) => received.push(index),
  })

  created[0].reply({ index: 2, channels: [new Float32Array([2])] })
  assert.deepEqual(received, [2])

  assert.equal(pool.cancel(), true)
  assert.equal(pool.cancel(), false)
  assert.ok(created.every((w) => w.terminated === 1 && w.detached === 1))

  // Late replies and errors after cancel must be ignored.
  created[1].reply({ index: 0, channels: [new Float32Array([0])] })
  created[2].fail('late boom')
  assert.deepEqual(received, [2])

  await assert.rejects(() => pool.promise, { name: 'AbortError' })
})

test('pressing Demo twice cancels the first turn and keeps only the second turn results', async () => {
  const firstFactory = makeFakeWorkerFactory()
  const secondFactory = makeFakeWorkerFactory()
  const seen = []
  let active = null

  function press(factory, tag) {
    active?.cancel()
    const pool = startDemoPool({
      createWorker: factory,
      wasm: new ArrayBuffer(8),
      count: 4,
      bpm: 112,
      rate: 48000,
      concurrency: 4,
      onStem: (index) => seen.push(`${tag}:${index}`),
    })
    active = pool
    return pool
  }

  const first = press(firstFactory.factory, 'first')
  const second = press(secondFactory.factory, 'second')

  assert.ok(firstFactory.created.every((w) => w.terminated === 1))
  await assert.rejects(() => first.promise, { name: 'AbortError' })

  // Even if first turn sends a late stem, it is ignored.
  firstFactory.created[0].reply({ index: 2, channels: [new Float32Array([99])] })

  for (const worker of secondFactory.created) {
    const { index } = worker.messages[0]
    worker.reply({ index, channels: [new Float32Array([100 + index]), new Float32Array([200 + index])] })
  }

  const results = await second.promise
  assert.deepEqual(results.map((pair) => pair[0][0]), [100, 101, 102, 103])
  assert.deepEqual(results.map((pair) => pair[1][0]), [200, 201, 202, 203])
  assert.ok(seen.every((item) => item.startsWith('second:')))
  assert.ok(secondFactory.created.every((w) => w.terminated === 1))
})

test('renderDemoMessage supports both single-stem and legacy all-stems requests with identical output', () => {
  const x = fakeEngine()
  const legacy = renderDemoMessage(x, { count: 4, bpm: 112, rate: 48000 })
  assert.equal(legacy.message.length, 4)
  assert.equal(legacy.transfer.length, 8)

  for (let index = 0; index < 4; index++) {
    const single = renderDemoMessage(x, { index, bpm: 112, rate: 48000 })
    assert.equal(single.message.index, index)
    assert.equal(single.transfer.length, 2)
    assert.deepEqual(single.message.channels[0], legacy.message[index][0])
    assert.deepEqual(single.message.channels[1], legacy.message[index][1])
  }
})
