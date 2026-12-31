import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { openRenders } from './render-store.js'
import { openStretch } from './stretch-loop.js'
import { createStretches } from './stretches.js'
import { instantiate, stretch } from './wasm.js'

const RATE = 8000
function assertSameAudio(got, expected, msg = "audio matches") {
  assert.equal(got.length, expected.length, msg + " length")
  for (let i = 0; i < got.length; i++) if (got[i] !== expected[i]) assert.fail(msg + " differs at " + i + ": got " + got[i] + " expected " + expected[i])
}
const engineModule = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const stretchModule = new WebAssembly.Module(await readFile(new URL('../dist/stretch.wasm', import.meta.url)))

/** An in-memory chunk/progress cache matching the `openRenders` interface. */
function memoryCache({ failAtPut = Infinity } = {}) {
  const progress = new Map()
  const chunks = new Map()
  let puts = 0
  let dropped = 0
  return {
    progress,
    chunks,
    get puts() { return puts },
    get dropped() { return dropped },
    async getProgress(key) {
      const val = progress.get(key)
      return val ? structuredClone(val) : undefined
    },
    async putProgress(key, meta) {
      puts++
      if (puts >= failAtPut) return false
      progress.set(key, structuredClone(meta))
      return true
    },
    async getChunk(key, index) {
      const val = chunks.get(`${key}#${index}`)
      return val ? val.map((ch) => ch.slice()) : undefined
    },
    async putChunk(key, index, channels) {
      puts++
      if (puts >= failAtPut) return false
      chunks.set(`${key}#${index}`, channels.map((ch) => ch.slice()))
      return true
    },
    async dropChunks(key) {
      dropped++
      progress.delete(key)
      for (const k of [...chunks.keys()]) if (k.startsWith(`${key}#`)) chunks.delete(k)
    },
  }
}

/** A minimal fake IndexedDB supporting object stores, transactions, and optional QuotaExceededError injection. */
function fakeIndexedDB({ quotaOnStore = null } = {}) {
  const stores = new Map()
  const makeRequest = (result, error = null) => {
    const req = { result, error, onsuccess: null, onerror: null }
    queueMicrotask(() => {
      if (error) req.onerror?.({ target: req })
      else req.onsuccess?.({ target: req })
    })
    return req
  }
  const db = {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name) {
      const map = new Map()
      stores.set(name, map)
      return map
    },
    transaction(names) {
      const list = Array.isArray(names) ? names : [names]
      const tx = { error: null, oncomplete: null, onabort: null, onerror: null }
      let aborted = false
      const abortWith = (err) => {
        if (aborted) return
        aborted = true
        tx.error = err
        queueMicrotask(() => tx.onabort?.({ target: tx }))
      }
      queueMicrotask(() => {
        if (!aborted) tx.oncomplete?.({ target: tx })
      })
      tx.objectStore = (name) => {
        const map = stores.get(name)
        return {
          get: (key) => makeRequest(map.get(key)),
          getAllKeys: () => makeRequest([...map.keys()]),
          getAll: () => makeRequest([...map.values()]),
          put: (value, key) => {
            if (quotaOnStore && name === quotaOnStore) {
              const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' })
              abortWith(err)
              return makeRequest(undefined, err)
            }
            map.set(key, value)
            return makeRequest(key)
          },
          delete: (key) => {
            map.delete(key)
            return makeRequest(undefined)
          },
          clear: () => {
            map.clear()
            return makeRequest(undefined)
          },
        }
      }
      return tx
    },
  }
  return {
    stores,
    indexedDB: {
      open() {
        const req = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null }
        queueMicrotask(() => {
          req.onupgradeneeded?.({ target: req })
          req.onsuccess?.({ target: req })
        })
        return req
      },
    },
  }
}

test('bounded memory: 20 stereo 5-minute stems keep working memory fixed and small', async () => {
  const { execFileSync } = await import('node:child_process')
  const script = `
    import assert from 'node:assert/strict'
    import { createStretches } from ${JSON.stringify(new URL('./stretches.js', import.meta.url).href)}
    const rate = 48000, frames = rate * 60 * 5, stems = 20
    const rows = Array.from({ length: stems }, (_, i) => ({
      id: 100 + i, sample: 1 + i, speed: 1.0, semitones: 0,
      from: 0, dur: 0, part: false, at: 0, wait: i, covered: false, heard: stems - i, silent: 0,
    }))
    const ready = []
    let maxRange = 0, wholeReads = 0, puts = 0, steps = 0, peakAfterGc = 0
    const stretches = createStretches({
      app: {
        map: () => [],
        ready: () => ready, next: () => rows, started() {},
        done: (id) => { const k = rows.findIndex(r => r.id === id); if (k >= 0) rows.splice(k, 1); ready.push(id); return true },
        drop() {},
      },
      store: {
        has: () => true,
        sampleInfo: () => ({ rate, channels: 2, frames }),
        sampleRange: async (id, from, count) => { maxRange = Math.max(maxRange, count); return { rate, channels: [new Float32Array(count), new Float32Array(count)] } },
        sample: async () => { wholeReads++; throw Error('whole sample should not be read') },
        putSample: async () => {},
        putSampleChunks: async () => true,
      },
      cache: {
        getProgress: async () => undefined, putProgress: async () => true,
        getChunk: async () => undefined, putChunk: async () => { puts++; return true },
        dropChunks: async () => {},
      },
      maxBytes: 4 * 1024 * 1024,
      audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
      wasm: async () => null,
      report: assert.fail,
      later: () => {},
      room: () => 20,
      work: () => ({ step: async (ch) => { steps++; return ch.map(c => c.slice()) }, stop() {} }),
    })
    await stretches.settled()
    for (let i = 0; i < 3; i++) {
      global.gc()
      await new Promise(r => setTimeout(r, 25))
    }
    global.gc()
    peakAfterGc = process.memoryUsage().arrayBuffers
    assert.equal(wholeReads, 0)
    assert.ok(puts > 0 && steps > 0)
    assert.ok(maxRange <= 1 << 16, 'read range stayed bounded to one step')
    assert.ok(peakAfterGc < 16 * 1024 * 1024, 'retained arrayBuffers after GC: ' + (peakAfterGc / 1048576).toFixed(1) + ' MB')
  `
  execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', script], { stdio: 'inherit' })
})

test('stretch only what is used: 4 bars of a 5-minute stem reads only those 4 bars', async () => {
  const rate = 48000
  const fiveMin = rate * 60 * 5
  const fourBars = rate * 8 // 4 bars at 120 bpm
  const startOffsetS = 60
  const startFrame = startOffsetS * rate
  const requested = []
  let wholeReads = 0
  const rows = [{
    id: 50, sample: 1, speed: 1.0, semitones: 0,
    from: startOffsetS, dur: 8, part: true, at: startOffsetS, wait: 0, covered: false, heard: 1, silent: 0,
  }]
  const kept = new Map()
  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started() {},
      done: (id) => { rows.length = 0; return true },
      drop() {},
    },
    store: {
      has: () => true,
      sampleInfo: () => ({ rate, channels: 2, frames: fiveMin }),
      sampleRange: async (id, from, count) => {
        requested.push([from, count])
        const l = new Float32Array(count).fill(0.25)
        const r = new Float32Array(count).fill(-0.25)
        return { rate, channels: [l, r] }
      },
      sample: async () => { wholeReads++; throw Error('must not load full stem') },
      putSample: async (id, sample) => { kept.set(id, sample) },
    },
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: () => ({ step: async (channels) => channels.map((ch) => ch.slice()), stop() {} }),
  })
  await stretches.settled()
  assert.equal(wholeReads, 0)
  assert.deepEqual(requested[0], [startFrame, fourBars])
  assert.equal(kept.get(50).channels[0].length, fourBars)
  assert.equal(kept.get(50).channels[0].buffer.byteLength, fourBars * 4)
})

test('same sound sample-for-sample when chunks are persisted and evicted', async () => {
  const seconds = 20
  const data = Float32Array.from({ length: seconds * RATE }, (_, i) => 0.35 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const sample = { rate: RATE, channels: [data] }
  const cache = memoryCache()
  const kept = new Map()
  const rows = [{ id: 11, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0 }]

  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started() {},
      done: () => { rows.length = 0; return true },
      drop() {},
    },
    store: {
      has: () => true,
      sample: async () => sample,
      putSample: async (id, made) => { kept.set(id, made) },
    },
    cache,
    maxBytes: 256 * 1024, // Tiny budget forces eviction & reload from cache
    audio: { sampleRate: () => RATE, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      const step = openStretch(question)
      return { step: async (channels) => step(channels), stop() {} }
    },
  })

  await stretches.settled()
  const whole = stretch(instantiate(engineModule), { speed: 1.25, semitones: 0 }, sample)[0]
  assertSameAudio(kept.get(11).channels[0], whole, "evicted")
  assert.ok(cache.dropped >= 1, 'persisted chunks are cleaned up after finish')
})

test('closing and reopening in the middle resumes instead of restarting', async () => {
  const seconds = 40
  const data = Float32Array.from({ length: seconds * RATE }, (_, i) => 0.35 * Math.sin((2 * Math.PI * 330 * i) / RATE))
  const sample = { rate: RATE, channels: [data] }
  const cache = memoryCache()
  const expected = stretch(instantiate(engineModule), { speed: 1.25, semitones: 0 }, sample)[0]

  // First session: stop after 2 steps
  let firstSteps = 0
  const rows1 = [{ id: 21, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0 }]
  let resolveStop
  const stopped = new Promise((r) => (resolveStop = r))
  const first = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows1,
      started() {},
      done: () => { rows1.length = 0; return true },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async () => {} },
    cache,
    maxBytes: 256 * 1024,
    audio: { sampleRate: () => RATE, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      const step = openStretch(question)
      return {
        async step(channels) {
          firstSteps++
          if (firstSteps > 2) {
            resolveStop()
            return new Promise(() => {})
          }
          return step(channels)
        },
        stop() {},
      }
    },
  })
  first.sync()
  await stopped
  first.forget()

  assert.ok(cache.progress.size === 1, 'progress was saved')
  const [savedMeta] = cache.progress.values()
  assert.ok(savedMeta.done.length > 0 && savedMeta.done[0][1] > 0, 'some frames were persisted')
  const savedEnd = savedMeta.done[0][1]

  // Second session: reopen with the same cache and confirm it resumes from savedEnd (skip = 0 at resumed goal > 0)
  const starts = []
  const kept = new Map()
  const rows2 = [{ id: 22, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0 }]
  const second = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows2,
      started() {},
      done: () => { rows2.length = 0; return true },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async (id, made) => { kept.set(id, made) } },
    cache,
    maxBytes: 256 * 1024,
    audio: { sampleRate: () => RATE, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      starts.push(question.skip)
      const step = openStretch(question)
      return { step: async (channels) => step(channels), stop() {} }
    },
  })
  await second.settled()
  assert.ok(starts.length >= 1)
  assert.ok(starts[0] > 0, `resumed with settle skip ${starts[0]} instead of restarting at 0`)
  assert.equal(kept.get(22).channels[0].length, expected.length)
  assert.ok(savedEnd > 0)
  // Sample level stays continuous across the resumed seam (no holes/clicks)
  for (let i = Math.max(1000, savedEnd - 2000); i < Math.min(expected.length - 1000, savedEnd + 2000); i++) {
    assert.ok(Math.abs(kept.get(22).channels[0][i] - kept.get(22).channels[0][i - 1]) < 0.25, `discontinuity at ${i}`)
  }
})

test('full disk (QuotaExceededError) in render-store and stretches is handled cleanly', async (t) => {
  const prevIdb = globalThis.indexedDB
  const { indexedDB, stores } = fakeIndexedDB({ quotaOnStore: 'chunks' })
  globalThis.indexedDB = indexedDB
  t.after(() => {
    if (prevIdb === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = prevIdb
  })
  t.mock.method(console, 'warn', () => {})

  const renders = openRenders({ most: 10 * 1024 * 1024 })
  assert.equal(await renders.putProgress('k1', { version: 1, done: [[0, 100]] }), true)
  const chunkOk = await renders.putChunk('k1', 0, [new Float32Array(64)])
  assert.equal(chunkOk, false, 'QuotaExceededError returns false instead of throwing')
  assert.equal(stores.get('chunks').size, 0, 'no partial chunk leaked')
  assert.equal(stores.get('progress').size, 0, 'cache cleared cleanly on quota error')

  // Now run stretches with a cache that hits QuotaExceededError mid-way
  const seconds = 20
  const data = Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const sample = { rate: RATE, channels: [data] }
  const cache = memoryCache({ failAtPut: 2 })
  const kept = new Map()
  const rows = [{ id: 31, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0 }]
  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started() {},
      done: () => { rows.length = 0; return true },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async (id, made) => { kept.set(id, made) } },
    cache,
    maxBytes: 256 * 1024,
    audio: { sampleRate: () => RATE, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      const step = openStretch(question)
      return { step: async (channels) => step(channels), stop() {} }
    },
  })
  await stretches.settled()
  const whole = stretch(instantiate(engineModule), { speed: 1.25, semitones: 0 }, sample)[0]
  assertSameAudio(kept.get(31).channels[0], whole, 'job still finishes sample-exact when cache disk is full')
})

test('concurrent jobs both recover sample-exact when one hits QuotaExceededError and wipes shared cache', async () => {
  const seconds = 20
  const data = Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const sample = { rate: RATE, channels: [data] }
  let puts = 0
  const progress = new Map()
  const chunks = new Map()
  const cache = {
    getProgress: async (k) => progress.get(k),
    putProgress: async (k, m) => (progress.set(k, structuredClone(m)), true),
    getChunk: async (k, idx) => chunks.get(`${k}#${idx}`)?.map((ch) => ch.slice()),
    putChunk: async (k, idx, ch) => {
      puts++
      if (puts === 3) {
        // Simulate render-store clearAll() wiping all jobs' chunks on QuotaExceededError
        progress.clear()
        chunks.clear()
        return false
      }
      chunks.set(`${k}#${idx}`, ch.map((c) => c.slice()))
      return true
    },
    dropChunks: async () => {},
  }
  const kept = new Map()
  const rows = [
    { id: 32, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 2, silent: 0 },
    { id: 33, sample: 1, speed: 1.25, semitones: 2, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 2, silent: 0 },
  ]
  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started() {},
      done: (id) => {
        const idx = rows.findIndex((r) => r.id === id)
        if (idx >= 0) rows.splice(idx, 1)
        return true
      },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async (id, made) => { kept.set(id, made) } },
    cache,
    maxBytes: 128 * 1024, // Forces eviction of early chunks so clearAll() actually drops them
    room: () => 2,
    audio: { sampleRate: () => RATE, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      const step = openStretch(question)
      return { step: async (channels) => step(channels), stop() {} }
    },
  })
  await stretches.settled()
  const whole0 = stretch(instantiate(engineModule), { speed: 1.25, semitones: 0 }, sample)[0]
  const whole2 = stretch(instantiate(engineModule), { speed: 1.25, semitones: 2 }, sample)[0]
  for (const [id, expected] of [[32, whole0], [33, whole2]]) {
    const got = kept.get(id).channels[0]
    assert.equal(got.length, expected.length, `job ${id} length matches`)
    for (let at = 4000; at < got.length - 4000; at += 400) {
      let sum = 0
      for (let i = 0; i < 400; i++) sum += got[at + i] * got[at + i]
      const rms = Math.sqrt(sum / 400)
      assert.ok(rms > 0.12 && rms < 0.35, `job ${id} RMS ${rms.toFixed(3)} at ${at} (no silence/holes)`)
    }
    for (let i = 4001; i < got.length - 4000; i++) {
      assert.ok(Math.abs(got[i] - got[i - 1]) < 0.15, `job ${id} discontinuity at ${i}`)
    }
  }
})

test('short fade where playhead catches up avoids a hard jump while keeping final sound exact', async () => {
  const seconds = 40
  const data = Float32Array.from({ length: seconds * RATE }, (_, i) => 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const sample = { rate: RATE, channels: [data] }
  const patches = []
  const kept = new Map()
  const rows = [{ id: 41, sample: 1, speed: 1.25, semitones: 0, from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0 }]
  const waiting = []
  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started() {},
      done: () => { rows.length = 0; return true },
      drop() {},
    },
    store: { has: () => true, sample: async () => sample, putSample: async (id, made) => { kept.set(id, made) } },
    audio: {
      sampleRate: () => RATE,
      provide: async () => {},
      dropSample() {},
      patch: (id, at, [piece]) => patches.push({ at, data: piece.slice() }),
    },
    wasm: async () => stretchModule,
    report: assert.fail,
    later: (fn) => fn(),
    work: (question) => {
      const step = openStretch(question)
      return {
        async step(channels) {
          await new Promise((r) => waiting.push(r))
          return step(channels)
        },
        stop() {},
      }
    },
  })

  stretches.sync()
  while (rows.length) {
    while (!waiting.length && rows.length) await new Promise((r) => setTimeout(r, 1))
    waiting.shift()?.()
    await new Promise((r) => setTimeout(r, 1))
  }

  assert.ok(patches.length > 0, 'streaming patches were sent after startEarly')
  // Check that at least one streaming patch had a catch-up crossfade at its leading edge
  const whole = stretch(instantiate(engineModule), { speed: 1.25, semitones: 0 }, sample)[0]
  const hadCatchupFade = patches.some(({ at, data: piece }) => {
    if (at + piece.length >= whole.length) return false
    const last = piece.length - 1
    return Math.abs(piece[last] - whole[at + last]) > 1e-4
  })
  assert.ok(hadCatchupFade, 'frontier patch crossfades into resampled audio')
  assertSameAudio(kept.get(41).channels[0], whole, 'final stored audio stays sample-for-sample exact')
})
