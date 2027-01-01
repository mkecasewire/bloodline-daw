import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudio, planSender } from './audio.js'

function wholePlanWords(material = 7, sampleIds = []) {
  const words = new Float64Array(20 + sampleIds.length)
  words[0] = 2
  words[1] = 120
  words[11] = sampleIds.length
  words[13] = material
  words[14] = 1
  sampleIds.forEach((id, i) => { words[20 + i] = id })
  return words
}

test('planSender reads material, whole, and length before post can detach the buffer', () => {
  let now = 0
  let wake
  const reads = []
  const sent = []
  const sender = planSender(
    (material) => {
      reads.push(material)
      if (!material) return wholePlanWords(7, Array.from({ length: 4000 }, (_, i) => i + 1))
      const small = new Float64Array(26)
      small[13] = 7
      return small
    },
    (words, serial) => {
      // Detach the buffer just like postMessage(..., [words.buffer]) does.
      const copy = structuredClone(words, { transfer: [words.buffer] })
      assert.equal(words.buffer.byteLength, 0)
      sent.push({ serial, length: copy.length })
    },
    () => now,
    (callback, ms) => { wake = { callback, ms } },
  )

  sender.update()
  assert.deepEqual(reads, [0])
  assert.equal(sent.length, 1)
  assert.equal(sender.recover(1), false, 'whole plan serial must be recorded before post detaches buffer')

  now = 1
  sender.update()
  assert.equal(wake?.ms, 2, 'whole plan pacing must use length read before post detached buffer')
  assert.deepEqual(reads, [0])

  now = 3
  wake.callback()
  assert.deepEqual(reads, [0, 7], 'material must be read before post detached buffer')
  assert.equal(sent.length, 2)
})

test('createAudio transfers full plan buffers and keeps metadata when postMessage detaches them', async () => {
  const saved = {
    document: globalThis.document,
    AudioContext: globalThis.AudioContext,
    AudioWorkletNode: globalThis.AudioWorkletNode,
    fetch: globalThis.fetch,
  }
  const calls = []
  const cellUpdates = []
  const loading = []
  const requested = []
  const reports = []
  let lost = []
  const wasmBytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])

  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(0) })
  globalThis.AudioContext = class {
    createGain = () => ({ connect() {}, disconnect() {}, gain: {} })
    constructor() {
      this.sampleRate = 48000
      this.state = 'running'
      this.destination = {}
      this.audioWorklet = { addModule: async () => {} }
    }
    addEventListener() {}
    resume() { return Promise.resolve() }
  }
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (msg, transfer) => {
          calls.push({ type: msg.type, transferLength: transfer?.length ?? 0, transferredBuffer: transfer?.[0] })
          if (msg.type === 'plan' && transfer?.length) {
            structuredClone(msg, { transfer })
            assert.equal(msg.words.buffer.byteLength, 0)
          }
          if (msg.type === 'begin' || msg.type === 'write') {
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'answer', ok: true } }))
          }
        },
      }
    }
    connect() {}
    disconnect() {}
  }

  let nextPlan = () => {
    const words = wholePlanWords(1, [42])
    words[19] = 1
    return words
  }

  try {
    const audio = createAudio({
      store: {
        sample: async (id) => {
          requested.push(id)
          if (lost.includes(id)) return
          return { rate: 48000, channels: [new Float32Array(128)] }
        },
      },
      readPlan: () => nextPlan(),
      onState() {},
      onSound() {},
      report: (text) => { if (lost.length) reports.push(text); else throw Error(text) },
      onEngineError: (err) => { throw err },
      onCells: (any) => cellUpdates.push(any),
      onLoading: () => loading.push(audio.loading(0).map(({ key }) => key).join()),
    })

    audio.gesture()
    audio.planChanged()
    await new Promise((r) => setTimeout(r, 20))

    const planCalls = calls.filter((c) => c.type === 'plan')
    assert.equal(planCalls.length, 1)
    assert.equal(planCalls[0].transferLength, 1, 'owned plan buffer should be transferred')
    assert.deepEqual(cellUpdates, [true], 'onCells should still fire after transfer')
    assert.deepEqual(requested, [42], 'planSamples should still be read before transfer')
    assert.deepEqual([loading[0], loading.includes('sample 42'), loading.at(-1)], ['engine', true, ''], 'the engine and the sample load until they are there')

    // Subarray view must NOT transfer its backing buffer.
    const backing = new Float64Array(40)
    const view = backing.subarray(4, 24)
    view[0] = 2
    view[1] = 120
    view[13] = 2
    view[14] = 0
    nextPlan = () => view
    audio.planChanged()
    await new Promise((r) => setTimeout(r, 10))

    const viewCall = calls.filter((c) => c.type === 'plan')[1]
    assert.equal(viewCall.transferLength, 0, 'subarray view must not transfer its backing buffer')
    assert.equal(backing.buffer.byteLength, 40 * 8, 'backing buffer must remain attached')

    lost = [43, 2 ** 30 + 3]
    nextPlan = () => wholePlanWords(3, lost)
    audio.planChanged()
    await new Promise((r) => setTimeout(r, 10))
    assert(lost.every((id) => requested.includes(id)))
    assert.equal(reports.length, 1, 'only a recording can be missing, not the replaced sound of a plugin track')
    assert.match(reports[0], /missing from storage/)
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('createAudio keeps at most two chunk writes in flight at once', async () => {
  const saved = {
    document: globalThis.document,
    AudioContext: globalThis.AudioContext,
    AudioWorkletNode: globalThis.AudioWorkletNode,
    fetch: globalThis.fetch,
  }
  const wasmBytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])
  const pendingWrites = []
  let maxInFlight = 0
  let totalWrites = 0

  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(0) })
  globalThis.AudioContext = class {
    createGain = () => ({ connect() {}, disconnect() {}, gain: {} })
    constructor() {
      this.sampleRate = 48000
      this.state = 'running'
      this.destination = {}
      this.audioWorklet = { addModule: async () => {} }
    }
    addEventListener() {}
    resume() { return Promise.resolve() }
  }
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = {
        onmessage: null,
        postMessage: (msg) => {
          if (msg.type === 'begin') {
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'answer', ok: true } }))
          } else if (msg.type === 'write') {
            totalWrites++
            pendingWrites.push(() => this.port.onmessage?.({ data: { type: 'answer', ok: true } }))
            maxInFlight = Math.max(maxInFlight, pendingWrites.length)
          }
        },
      }
    }
    connect() {}
    disconnect() {}
  }

  try {
    const audio = createAudio({
      store: {
        sample: async () => ({ rate: 48000, channels: [new Float32Array(16384 * 6)] }),
      },
      readPlan: () => wholePlanWords(1, [7]),
      onState() {},
      onSound() {},
      report: (text) => { throw Error(text) },
      onEngineError: (err) => { throw err },
    })

    audio.gesture()
    audio.planChanged()
    await new Promise((r) => setTimeout(r, 15))
    assert.equal(pendingWrites.length, 2, 'must pause after two unacknowledged writes')
    assert.equal(maxInFlight, 2)

    while (pendingWrites.length) {
      pendingWrites.shift()()
      await new Promise((r) => setTimeout(r, 5))
    }
    assert.equal(totalWrites, 6, 'all six chunks must be sent once acknowledged')
    assert.equal(maxInFlight, 2)
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('one worker decodes file after file, and by a new one after a failure', async () => {
  const saved = { Worker: globalThis.Worker, fetch: globalThis.fetch }
  const [made, ended] = [[], []]
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  globalThis.Worker = class {
    constructor() { made.push(this) }
    postMessage({ wasm, file }) {
      if (wasm) this.wasm = wasm
      const ok = !!this.wasm && file !== 'broken'
      queueMicrotask(() => this.onmessage({ data: { ok, sample: file } }))
    }
    terminate() { ended.push(this) }
  }
  try {
    const audio = createAudio({ store: {}, readPlan: () => new Float64Array(), report() {}, onState() {} })
    assert.equal(await audio.decodeAt('a', 48000), 'a')
    assert.equal(await audio.decodeAt('b', 48000), 'b')
    assert.equal(made.length, 1)
    assert.equal(ended.length, 0, 'ending a worker while a song plays makes a gap')
    await assert.rejects(audio.decodeAt('broken', 48000))
    assert.deepEqual(ended, made)
    assert.equal(await audio.decodeAt('c', 48000), 'c')
    assert.equal(made.length, 2)
    // Leaves no worker for the next test.
    await assert.rejects(audio.decodeAt('broken', 48000))
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('after a crash the streams of plugins wait for the new engine, and none starts one by itself', async () => {
  const saved = { document: globalThis.document, AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, fetch: globalThis.fetch }
  const nodes = []
  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  globalThis.AudioContext = class {
    createGain = () => ({ connect() {}, disconnect() {}, gain: {} })
    sampleRate = 48000
    state = 'running'
    destination = {}
    audioWorklet = { addModule: async () => {} }
    addEventListener() {}
    async resume() {}
  }
  globalThis.AudioWorkletNode = class {
    sent = []
    port = { postMessage: ({ type }) => this.sent.push(type) }
    // Previews have a guard of their own.
    constructor(context, name) { if (name !== 'bloodline-preview-guard') nodes.push(this) }
    connect() {}
    disconnect() {}
  }
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20))
  try {
    const ended = []
    const audio = createAudio({ store: {}, readPlan: () => new Float64Array(20), report: (text) => { throw Error(text) }, onState() {}, onSound() {}, onEngineError() {}, onPlayed: (track) => ended.push(track) })
    const stream = () => {
      audio.playStream({ track: 1, port: {} })
      audio.openBus({ device: 9, port: {} })
    }
    audio.gesture()
    await wait()
    nodes[0].port.onmessage({ data: { type: 'failed', message: 'broken' } })
    stream()
    await wait()
    assert.deepEqual([nodes.length, ended], [1, [1]])
    // The next gesture starts a new engine, and a key is played before it is there.
    audio.gesture()
    stream()
    await wait()
    assert.deepEqual([nodes.length, ended, nodes[1].sent.filter((type) => type === 'played' || type === 'openBus')], [2, [1], ['played', 'openBus']])
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('one live plan streams long PCM through advancing reports and seek, but launcher audio stays whole', async t => {
  const saved = { AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, fetch: globalThis.fetch }
  t.after(() => Object.assign(globalThis, saved))
  const ready = [], loaded = [], errors = []
  let port, plans = 0
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0).buffer })
  globalThis.AudioContext = class {
    createGain = () => ({ connect() {}, disconnect() {}, gain: {} })
    sampleRate = 48000
    state = 'running'
    audioWorklet = { addModule: async () => {} }
    addEventListener() {}
  }
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = port = {
        postMessage(msg) {
          if (msg.type === 'plan') plans++
          if (msg.type === 'readyPiece') ready.push([msg.id, msg.piece])
          if (['begin', 'write', 'beginPaged', 'writePiece', 'readyPiece'].includes(msg.type)) {
            queueMicrotask(() => port.onmessage({ data: { type: 'answer', ok: true } }))
          }
        },
      }
    }
    connect() {}
  }
  const rate = 48000
  const clip = id => [0, id, 0, 0, 3600, 1, 0, 0, 1]
  const audio = createAudio({
    store: {
      sampleInfo: async id => ({ rate, channels: 1, frames: 3600 * rate, format: id === 3 ? 'flac' : undefined }),
      sampleRange: async (id, from, count) => {
        assert.equal(id, 1)
        return { rate, channels: [new Float32Array(count)] }
      },
      sample: async id => { loaded.push(id); return { rate, channels: [new Float32Array(128)] } },
    },
    readPlan: () => Float64Array.from([
      2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 3, 0, 0, 0, 1,
      1, 1, 0, 1, 0, 1, ...clip(1), ...clip(2), ...clip(3), 0,
      0, 1, 1, 2, 0, 4, 1, 0, 0, 0, 1, 0, 0,
    ]),
    onSound() {}, onState() {}, report: text => errors.push(text),
  })
  audio.planChanged()
  for (let i = 0; i < 50 && ready.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.deepEqual(ready, [[1, 0], [1, 1]])
  assert.deepEqual(loaded.sort(), [2, 3])
  for (const position of [6, 12, 18]) {
    port.onmessage({ data: { type: 'state', seq: 0, playing: true, position, made: position, time: position } })
    await new Promise(resolve => setImmediate(resolve))
  }
  audio.seek(120)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(ready.slice(2), [[1, 2], [1, 3], [1, 4], [1, 21], [1, 22]])
  assert.equal(plans, 1)
  assert.deepEqual(errors, [])
})

test('packed recordings and those at another rate are read in pieces', async t => {
  const saved = { AudioContext: globalThis.AudioContext, AudioWorkletNode: globalThis.AudioWorkletNode, Worker: globalThis.Worker, fetch: globalThis.fetch }
  t.after(() => Object.assign(globalThis, saved))
  const ready = [], begun = [], errors = [], asked = [], parts = []
  let port
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0).buffer })
  globalThis.AudioContext = class {
    createGain = () => ({ connect() {}, disconnect() {}, gain: {} })
    sampleRate = 48000
    state = 'running'
    audioWorklet = { addModule: async () => {} }
    addEventListener() {}
  }
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = port = {
        postMessage(msg) {
          if (msg.type === 'beginPaged') begun.push([msg.id, msg.frames])
          if (msg.type === 'readyPiece') ready.push([msg.id, msg.piece])
          if (['begin', 'write', 'beginPaged', 'writePiece', 'readyPiece'].includes(msg.type)) {
            queueMicrotask(() => port.onmessage({ data: { type: 'answer', ok: true } }))
          }
        },
      }
    }
    connect() {}
  }
  globalThis.Worker = class {
    postMessage({ part, rate }) {
      parts.push(part)
      queueMicrotask(() => this.onmessage({ data: { ok: true, sample: { rate, channels: [new Float32Array(part.count)] } } }))
    }
    terminate() {}
  }
  const rates = { 1: 48000, 2: 44100 }
  const clip = id => [0, id, 0, 0, 3600, 1, 0, 0, 1]
  const audio = createAudio({
    store: {
      sampleInfo: async id => ({ rate: rates[id], channels: 1, frames: 3600 * rates[id], format: 'flac', ranged: true }),
      sampleRange: async (id, from, count) => {
        asked.push([id, from, count])
        return { rate: rates[id], channels: [new Float32Array(count)] }
      },
      sample: async () => assert.fail('read whole'),
    },
    readPlan: () => Float64Array.from([
      2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 2, 0, 0, 0, 0,
      1, 1, 0, 1, 0, 1, ...clip(1), ...clip(2), 0,
    ]),
    onSound() {}, onState() {}, report: text => errors.push(text),
  })
  audio.planChanged()
  for (let i = 0; i < 100 && ready.length < 4; i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.deepEqual(errors, [])
  assert.deepEqual(begun.sort(), [[1, 3600 * 48000], [2, 3600 * 48000]])
  assert.deepEqual(ready.sort(), [[1, 0], [1, 1], [2, 0], [2, 1]])
  assert.ok(asked.every(([, , count]) => count <= 262144))
  assert.deepEqual(parts.map(({ count }) => count), [262144, 262144])
})

test('an unavailable instrument does not block a plain export after switching songs', async (t) => {
  // Give this offline page a fresh module cache.
  const { needed, loadEngine } = await import('./audio.js?offline-song')
  const files = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const file = url.pathname.split('/').pop()
    files.push(file)
    return file === 'engine.wasm' ? new Response(new Uint8Array(8)) : new Response(null, { status: 503 })
  })
  const plain = wholePlanWords()
  const organ = Float64Array.from([...plain, 10, 0, 1, 148, 2, 0, 0, 0.5])
  organ[9] = 1
  organ[10] = 2
  needed(plain)
  const core = await loadEngine()
  needed(organ)
  needed(new Float64Array(20)) // A partial update keeps the organ.
  await assert.rejects(loadEngine(), /503/)
  assert.equal(await loadEngine(plain), core)
  needed(plain)
  await assert.rejects(loadEngine(organ), /503/) // A job from the earlier song still needs it.
  assert.equal(await loadEngine(), core)
  assert.deepEqual(files, ['engine.wasm', 'families.wasm', 'families.wasm'])
})

test('note imports fall back offline, retry and share the downloaded instruments', async (t) => {
  const files = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    files.push(url.pathname.split('/').pop())
    if (files.length === 1) throw TypeError('offline')
    if (files.length === 2) return new Response(null, { status: 503 })
    return new Response(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0))
  })
  const { familiesForNotes } = await import('./audio.js?note-import')
  assert.deepEqual(files, [])
  assert.equal(await familiesForNotes(), false)
  assert.equal(await familiesForNotes(), false)
  assert.equal(await familiesForNotes(), true)
  assert.equal(await familiesForNotes(), true)
  assert.deepEqual(files, ['families.wasm', 'families.wasm', 'families.wasm'])
})
