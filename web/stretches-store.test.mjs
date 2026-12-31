import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { openRenders } from './render-store.js'
import { openStore } from './store.js'
import { createStretches } from './stretches.js'

const PIECE = 1 << 19
const asKey = (key) => (Array.isArray(key) ? JSON.stringify(key) : key)
const fromKey = (key) => (String(key).startsWith('[') ? JSON.parse(key) : key)

/** Minimal multi-database IndexedDB mock matching what both `store.js` and `render-store.js` use. */
function makeMockIndexedDB() {
  const dbs = new Map()
  const stats = {
    getCalls: 0,
    samplePieceGets: 0,
    sampleHeadGets: 0,
    samplePuts: 0,
    chunkPuts: 0,
    maxPutBytes: 0,
  }

  const measureBytes = (value) => {
    if (!value) return 0
    if (Array.isArray(value)) return value.reduce((s, ch) => s + (ch?.byteLength ?? 0), 0)
    if (Array.isArray(value.channels)) return value.channels.reduce((s, ch) => s + (ch?.byteLength ?? 0), 0)
    return 0
  }

  function getOrCreateDb(name) {
    let entry = dbs.get(name)
    if (!entry) {
      entry = { stores: new Map(), initialized: false }
      dbs.set(name, entry)
    }
    const db = {
      objectStoreNames: { contains: (s) => entry.stores.has(s) },
      createObjectStore(s) {
        if (!entry.stores.has(s)) entry.stores.set(s, new Map())
        return entry.stores.get(s)
      },
      transaction(names) {
        const list = Array.isArray(names) ? names : [names]
        const queue = []
        const req = (work) => {
          const r = { result: undefined, error: null, onsuccess: null, onerror: null }
          queue.push(() => {
            try {
              r.result = work()
              if (!tx.error) r.onsuccess?.({ target: r })
            } catch (err) {
              tx.error = err
              r.error = err
              r.onerror?.({ target: r })
            }
          })
          return r
        }
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          onerror: null,
          abort() {
            tx.error = new DOMException('Aborted', 'AbortError')
          },
          objectStore(storeName) {
            assert.ok(list.includes(storeName), `store ${storeName} not in tx ${list.join(',')}`)
            const map = entry.stores.get(storeName)
            return {
              get: (key) => req(() => {
                stats.getCalls++
                if (name === 'bloodline' && storeName === 'samples') {
                  if (Array.isArray(key)) stats.samplePieceGets++
                  else stats.sampleHeadGets++
                }
                return map.get(asKey(key))
              }),
              getAllKeys: () => req(() => [...map.keys()].map(fromKey)),
              getAll: () => req(() => [...map.values()]),
              delete: (key) => req(() => map.delete(asKey(key))),
              clear: () => req(() => map.clear()),
              put: (value, key) => req(() => {
                const bytes = measureBytes(value)
                if (name === 'bloodline' && storeName === 'samples') {
                  stats.samplePuts++
                  if (bytes > stats.maxPutBytes) stats.maxPutBytes = bytes
                }
                if (name === 'bloodline-processed' && storeName === 'chunks') {
                  stats.chunkPuts++
                }
                map.set(asKey(key), value)
                return key
              }),
            }
          },
        }
        queueMicrotask(() => {
          for (const run of queue) {
            run()
            if (tx.error) {
              tx.onabort?.({ target: tx })
              return
            }
          }
          tx.oncomplete?.({ target: tx })
        })
        return tx
      },
    }
    return { entry, db }
  }

  return {
    dbs,
    stats,
    resetStats() {
      stats.getCalls = 0
      stats.samplePieceGets = 0
      stats.sampleHeadGets = 0
      stats.samplePuts = 0
      stats.chunkPuts = 0
      stats.maxPutBytes = 0
    },
    indexedDB: {
      open(name) {
        const { entry, db } = getOrCreateDb(name)
        const openReq = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null }
        queueMicrotask(() => {
          if (!entry.initialized) {
            entry.initialized = true
            openReq.transaction = { oncomplete: null }
            openReq.onupgradeneeded?.({ oldVersion: 0, target: openReq })
          }
          openReq.onsuccess?.({ target: openReq })
        })
        return openReq
      },
    },
  }
}

function installEnv(mock) {
  globalThis.indexedDB = mock.indexedDB
  Object.defineProperty(globalThis, 'navigator', {
    value: { locks: { async request(_n, _o, take) { return take() } } },
    configurable: true,
  })
}

test('openStore sampleInfo, sampleRange, and putSampleChunks handle single-piece, multi-piece, boundary, missing, and bad bounds', async () => {
  const mock = makeMockIndexedDB()
  installEnv(mock)
  const messages = []
  const store = await openStore((m) => messages.push(m))

  // Missing sample
  assert.equal(await store.sampleInfo(99), undefined)
  assert.equal(await store.sampleRange(99, 0, 16), undefined)

  // Single-piece sample
  const small = {
    rate: 48000,
    channels: [Float32Array.from({ length: 100 }, (_, i) => i), Float32Array.from({ length: 100 }, (_, i) => -i)],
  }
  await store.putSample(1, small)
  assert.deepEqual(await store.sampleInfo(1), { rate: 48000, channels: 2, frames: 100, key: 'audio:1:1' })
  const smallSlice = await store.sampleRange(1, 10, 5)
  assert.deepEqual(Array.from(smallSlice.channels[0]), [10, 11, 12, 13, 14])
  assert.deepEqual(Array.from(smallSlice.channels[1]), [-10, -11, -12, -13, -14])
  // Out-of-bounds / NaN / zero bounds do not throw
  assert.equal((await store.sampleRange(1, 95, 50)).channels[0].length, 5)
  assert.equal((await store.sampleRange(1, 10, 0)).channels[0].length, 0)
  assert.equal((await store.sampleRange(1, Number.NaN, 4)).channels[0].length, 4)

  // Multi-piece sample crossing PIECE boundary
  const frames = PIECE + 1000
  const l = new Float32Array(frames)
  const r = new Float32Array(frames)
  for (let i = PIECE - 10; i < PIECE + 10; i++) {
    l[i] = i * 0.001
    r[i] = -i * 0.001
  }
  await store.putSample(2, { rate: 48000, channels: [l, r] })
  assert.deepEqual(await store.sampleInfo(2), { rate: 48000, channels: 2, frames, key: 'audio:2:2' })

  mock.resetStats()
  const cross = await store.sampleRange(2, PIECE - 5, 10)
  assert.equal(mock.stats.samplePieceGets, 2, 'reading across one boundary fetches only 2 pieces')
  for (let i = 0; i < 10; i++) {
    assert.equal(cross.channels[0][i], l[PIECE - 5 + i])
    assert.equal(cross.channels[1][i], r[PIECE - 5 + i])
  }

  // putSampleChunks writes multi-piece output and is readable via sampleRange/sample
  const chunkFrames = 1 << 16
  mock.resetStats()
  await store.putSampleChunks(3, {
    rate: 48000,
    sides: 2,
    frames,
    chunkFrames,
    readChunk: async (idx) => {
      const start = idx * chunkFrames
      const len = Math.min(chunkFrames, frames - start)
      return [
        Float32Array.from({ length: len }, (_, i) => (start + i) * 0.0001),
        Float32Array.from({ length: len }, (_, i) => -(start + i) * 0.0001),
      ]
    },
  })
  assert.equal(store.has(3), true)
  assert.ok(mock.stats.maxPutBytes <= PIECE * 2 * 4, `putSampleChunks put max ${mock.stats.maxPutBytes} bytes`)
  assert.deepEqual(await store.sampleInfo(3), { rate: 48000, channels: 2, frames, key: 'audio:3:3' })
  const check = await store.sampleRange(3, PIECE - 3, 6)
  assert.equal(check.channels[0][0], Math.fround((PIECE - 3) * 0.0001))
  assert.equal(check.channels[0][5], Math.fround((PIECE + 2) * 0.0001))
  assert.deepEqual(messages, [])
})

test('fallback: store without sampleRange reads store.sample() once per job, not per step', async () => {
  const rate = 48000
  const frames = (1 << 16) * 20 // 20 steps
  const sample = {
    rate,
    channels: [new Float32Array(frames).fill(0.25), new Float32Array(frames).fill(-0.25)],
  }
  let sampleReads = 0
  const rows = [{
    id: 77, sample: 1, speed: 1.0, semitones: 0,
    from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
  }]
  const kept = new Map()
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
      sample: async () => { sampleReads++; return sample },
      putSample: async (id, s) => { kept.set(id, s) },
    },
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => null,
    report: assert.fail,
    later: () => {},
    work: () => ({ step: async (ch) => ch.map((c) => c.slice()), stop() {} }),
  })
  await stretches.settled()
  assert.equal(sampleReads, 1, 'store.sample() must be read once per job')
  assert.equal(kept.get(77).channels[0].length, frames)
})

test('FLAC-packed recording with sampleInfo format=flac unpacks store.sample() once per job', async () => {
  const rate = 48000
  const frames = (1 << 16) * 10 // 10 steps
  const sample = {
    rate,
    channels: [new Float32Array(frames).fill(0.5)],
  }
  let sampleReads = 0
  let rangeReads = 0
  const rows = [{
    id: 88, sample: 1, speed: 1.0, semitones: 0,
    from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
  }]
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
      sampleInfo: async () => ({ rate, channels: 1, frames, format: 'flac' }),
      sampleRange: async () => { rangeReads++; throw Error('should not call sampleRange repeatedly on FLAC') },
      sample: async () => { sampleReads++; return sample },
      putSample: async () => {},
    },
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    wasm: async () => null,
    report: assert.fail,
    later: () => {},
    work: () => ({ step: async (ch) => ch.map((c) => c.slice()), stop() {} }),
  })
  await stretches.settled()
  assert.equal(sampleReads, 1, 'FLAC recording must be unpacked once per job')
  assert.equal(rangeReads, 0)
})

test('end-to-end with real openStore and openRenders on a 5-min stereo recording', async () => {
  const script = `
    import assert from 'node:assert/strict'
    import { openStore } from ${JSON.stringify(new URL('./store.js', import.meta.url).href)}
    import { openRenders } from ${JSON.stringify(new URL('./render-store.js', import.meta.url).href)}
    import { createStretches } from ${JSON.stringify(new URL('./stretches.js', import.meta.url).href)}

    const PIECE = 1 << 19
    const rate = 48000
    const frames = rate * 60 * 5 // 5 minutes stereo (~115 MB raw float32)
    const asKey = (k) => (Array.isArray(k) ? JSON.stringify(k) : k)
    const fromKey = (k) => (String(k).startsWith('[') ? JSON.parse(k) : k)

    const dbs = new Map()
    const stats = { samplePieceGets: 0, sampleHeadGets: 0, samplePuts: 0, chunkPuts: 0, maxPutBytes: 0 }
    const measureBytes = (v) => Array.isArray(v) ? v.reduce((s, c) => s + (c?.byteLength ?? 0), 0) : 0

    // Back the mock IndexedDB with sparse zero-copy-friendly piece sharing for the 5-min source
    // so we measure createStretches/store/cache behavior rather than storing 230 MB in a JS Map.
    globalThis.indexedDB = {
      open(name) {
        let entry = dbs.get(name)
        if (!entry) { entry = { stores: new Map(), init: false }; dbs.set(name, entry) }
        const db = {
          objectStoreNames: { contains: (s) => entry.stores.has(s) },
          createObjectStore(s) { if (!entry.stores.has(s)) entry.stores.set(s, new Map()) },
          transaction(names) {
            const queue = []
            const req = (work) => {
              const r = { result: undefined, error: null, onsuccess: null, onerror: null }
              queue.push(() => { r.result = work(); if (!tx.error) r.onsuccess?.({ target: r }) })
              return r
            }
            const tx = {
              error: null, oncomplete: null, onabort: null, onerror: null,
              abort() { tx.error = new DOMException('Aborted', 'AbortError') },
              objectStore(s) {
                const map = entry.stores.get(s)
                return {
                  get: (k) => req(() => {
                    if (name === 'bloodline' && s === 'samples') {
                      if (Array.isArray(k)) stats.samplePieceGets++
                      else stats.sampleHeadGets++
                    }
                    return map.get(asKey(k))
                  }),
                  getAllKeys: () => req(() => [...map.keys()].map(fromKey)),
                  getAll: () => req(() => [...map.values()]),
                  delete: (k) => req(() => map.delete(asKey(k))),
                  clear: () => req(() => map.clear()),
                  put: (v, k) => req(() => {
                    if (name === 'bloodline' && s === 'samples') {
                      stats.samplePuts++
                      const b = measureBytes(v)
                      if (b > stats.maxPutBytes) stats.maxPutBytes = b
                    }
                    if (name === 'bloodline-processed' && s === 'chunks') stats.chunkPuts++
                    // For the stretched output pieces, retain metadata without keeping 115MB of dead output in mock IDB
                    if (name === 'bloodline' && s === 'samples' && Array.isArray(k) && String(k[0]).endsWith(':100')) {
                      map.set(asKey(k), { stub: true, bytes: measureBytes(v) })
                    } else {
                      map.set(asKey(k), v)
                    }
                    return k
                  }),
                }
              },
            }
            queueMicrotask(() => {
              for (const run of queue) { run(); if (tx.error) return tx.onabort?.({ target: tx }) }
              tx.oncomplete?.({ target: tx })
            })
            return tx
          },
        }
        const openReq = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null }
        queueMicrotask(() => {
          if (!entry.init) {
            entry.init = true
            openReq.transaction = { oncomplete: null }
            openReq.onupgradeneeded?.({ oldVersion: 0, target: openReq })
          }
          openReq.onsuccess?.({ target: openReq })
        })
        return openReq
      },
    }
    Object.defineProperty(globalThis, 'navigator', {
      value: { locks: { async request(_n, _o, take) { return take() } } },
      configurable: true,
    })

    const messages = []
    const store = await openStore((m) => messages.push(m))
    const renders = openRenders()

    // Seed a 5-min stereo recording in pieces (exact layout putSample writes)
    const sampleData = dbs.get('bloodline').stores.get('samples')
    const headKey = 'audio:1:1'
    const reusablePiece = [new Float32Array(PIECE).fill(0.1), new Float32Array(PIECE).fill(-0.1)]
    sampleData.set(headKey, { rate, frames, count: 2 })
    for (let at = 0; at < frames; at += PIECE) sampleData.set(asKey([headKey, at]), reusablePiece)
    const projData = dbs.get('bloodline').stores.get('project')
    projData.set('history', { revision: 1, links: new Map([[1, headKey]]), staged: new Map(), versions: [] })

    // Re-open store so it loads history cleanly (matching app startup)
    const liveStore = await openStore((m) => messages.push(m))
    const origSample = liveStore.sample
    let storeSampleCalls = 0
    let storeSampleInfoCalls = 0
    let storeSampleRangeCalls = 0
    let putSampleChunksCalls = 0
    let putSampleCalls = 0
    const trackedStore = {
      ...liveStore,
      sample: (...args) => { storeSampleCalls++; return origSample(...args) },
      sampleInfo: (...args) => { storeSampleInfoCalls++; return liveStore.sampleInfo(...args) },
      sampleRange: (...args) => { storeSampleRangeCalls++; return liveStore.sampleRange(...args) },
      putSampleChunks: (...args) => { putSampleChunksCalls++; return liveStore.putSampleChunks(...args) },
      putSample: (...args) => { putSampleCalls++; return liveStore.putSample(...args) },
    }

    const rows = [{
      id: 100, sample: 1, speed: 1.0, semitones: 0,
      from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
    }]
    const ready = []
    let peakRss = 0
    let peakHeap = 0
    let peakArrayBuffers = 0
    const sampleMem = () => {
      const m = process.memoryUsage()
      if (m.rss > peakRss) peakRss = m.rss
      if (m.heapUsed > peakHeap) peakHeap = m.heapUsed
      if (m.arrayBuffers > peakArrayBuffers) peakArrayBuffers = m.arrayBuffers
    }

    // Exact arguments web/main.js passes: { app, store, audio, cache: renders, report, room, wasm }
    const stretches = createStretches({
      app: {
        map: () => [],
        ready: () => ready,
        next: () => rows,
        started() {},
        done: (id) => { rows.length = 0; ready.push(id); return true },
        drop() {},
      },
      store: trackedStore,
      audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
      cache: renders,
      report: (m) => messages.push(m),
      later: () => {},
      room: () => 1,
      wasm: async () => null,
      work: () => ({ step: async (ch) => { sampleMem(); return ch.map((c) => c.slice()) }, stop() {} }),
    })

    await stretches.settled()
    for (let i = 0; i < 3; i++) { global.gc(); await new Promise((r) => setTimeout(r, 10)) }
    const afterMem = process.memoryUsage()

    assert.equal(storeSampleCalls, 0, 'store.sample() must never be called on raw chunked recording')
    assert.equal(storeSampleInfoCalls, 1)
    assert.ok(storeSampleRangeCalls > 200, 'should step through 5-min recording with sampleRange')
    assert.equal(putSampleChunksCalls, 1, 'should write output via putSampleChunks')
    assert.equal(putSampleCalls, 0, 'should not assemble full recording for putSample')
    assert.ok(stats.chunkPuts > 0, 'openRenders cache should receive output chunks')
    assert.ok(stats.maxPutBytes <= PIECE * 2 * 4, 'each IDB put must be <= 1 PIECE stereo')
    assert.ok(stats.samplePieceGets < storeSampleRangeCalls * 2, 'each sampleRange reads only 1-2 pieces')
    assert.deepEqual(messages, [])

    console.log(JSON.stringify({
      storeSampleCalls,
      storeSampleInfoCalls,
      storeSampleRangeCalls,
      samplePieceGets: stats.samplePieceGets,
      avgPiecesPerRange: +(stats.samplePieceGets / storeSampleRangeCalls).toFixed(2),
      putSampleChunksCalls,
      putSampleCalls,
      chunkPuts: stats.chunkPuts,
      maxPutBytesMB: +(stats.maxPutBytes / 1048576).toFixed(2),
      peakHeapMB: +(peakHeap / 1048576).toFixed(2),
      peakArrayBuffersMB: +(peakArrayBuffers / 1048576).toFixed(2),
      afterGcArrayBuffersMB: +(afterMem.arrayBuffers / 1048576).toFixed(2),
    }))
  `
  const out = execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', script], { encoding: 'utf8' })
  const report = JSON.parse(out.trim().split('\n').at(-1))
  assert.equal(report.storeSampleCalls, 0)
  assert.ok(report.avgPiecesPerRange < 1.2, `expected ~1 piece per range, got ${report.avgPiecesPerRange}`)
  assert.ok(report.maxPutBytesMB <= 4.0, `expected <= 4 MB per put, got ${report.maxPutBytesMB} MB`)
  console.log('E2E 5-min stereo stats:', report)
})

test('autosave during putSampleChunks preserves the finished audio', async () => {
  const savedIDB = globalThis.indexedDB
  const savedNav = globalThis.navigator
  const { indexedDB, dbs } = makeMockIndexedDB()
  globalThis.indexedDB = indexedDB
  Object.defineProperty(globalThis, 'navigator', {
    value: { locks: { async request(_n, _o, take) { return take() } } },
    configurable: true,
  })
  try {
    const rate = 48000
    const frames = PIECE + 4096
    const src = new Float32Array(frames).fill(0.25)
    const messages = []
    const store = await openStore((m) => messages.push(m))
    const projectJson = (renders) => new TextEncoder().encode(JSON.stringify({ samples: [{ id: 1 }], renders }))
    await store.putSample(1, { rate, channels: [src] })
    await store.saveProject(projectJson([]))

    let renderIds = []
    const ready = []
    const rows = [{
      id: 100, sample: 1, speed: 1.0, semitones: 0,
      from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
    }]
    let savePromise
    const origPutSampleChunks = store.putSampleChunks
    const wrappedStore = {
      ...store,
      putSampleChunks(id, opts) {
        const p = origPutSampleChunks.call(store, id, opts)
        // Simulate an autosave firing immediately while putSampleChunks is in flight.
        savePromise = store.saveProject(projectJson(renderIds.map((r) => ({ id: r }))))
        return p
      },
    }
    const provided = []
    const stretches = createStretches({
      app: {
        map: () => [],
        ready: () => ready,
        next: () => rows,
        started() {},
        done: (id) => {
          rows.length = 0
          ready.push(id)
          renderIds = [id]
          return true
        },
        drop() {},
      },
      store: wrappedStore,
      audio: { sampleRate: () => rate, provide: async (id) => { provided.push(id) }, dropSample() {}, patch() {} },
      report: (m) => messages.push(m),
      later: () => {},
      room: () => 1,
      wasm: async () => null,
      work: () => ({ step: async (ch) => ch.map((c) => c.slice()), stop() {} }),
    })

    await stretches.settled()
    await savePromise
    assert.equal(store.has(100), true, 'finished audio must stay registered in store after autosave')
    const kept = await store.sample(100)
    assert.ok(kept, 'finished audio must still be readable from store after autosave')
    assert.equal(kept.channels[0].length, frames)
    assert.ok(Math.abs(kept.channels[0][0] - 0.25) < 1e-6)
    assert.ok(Math.abs(kept.channels[0][frames - 1] - 0.25) < 1e-6)
    assert.ok(provided.includes(100))
    assert.ok(dbs.get('bloodline').stores.get('samples').size > 0)
    assert.deepEqual(messages, [])
  } finally {
    globalThis.indexedDB = savedIDB
    Object.defineProperty(globalThis, 'navigator', { value: savedNav, configurable: true })
  }
})

test('full disk during putSampleChunks keeps finished audio playable in unsaved', async () => {
  const savedIDB = globalThis.indexedDB
  const savedNav = globalThis.navigator
  Object.defineProperty(globalThis, 'navigator', {
    value: { locks: { async request(_n, _o, take) { return take() } } },
    configurable: true,
  })
  try {
    const rate = 48000
    // Directly verify openStore on a DB where samples.put throws QuotaExceededError.
    const quota = makeMockIndexedDB()
    const origOpen = quota.indexedDB.open.bind(quota.indexedDB)
    let blockSamplePut = false
    quota.indexedDB.open = (...args) => {
      const req = origOpen(...args)
      const origSuccess = () => req.onsuccess
      Object.defineProperty(req, 'onsuccess', {
        set(fn) {
          this._on = (ev) => {
            const dbRef = req.result
            const baseTx = dbRef.transaction.bind(dbRef)
            dbRef.transaction = (names, mode) => {
              const tx = baseTx(names, mode)
              const baseStore = tx.objectStore.bind(tx)
              tx.objectStore = (n) => {
                const s = baseStore(n)
                if (!blockSamplePut || mode !== 'readwrite' || n !== 'samples') return s
                return {
                  ...s,
                  put: () => {
                    const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' })
                    tx.error = err
                    const r = { result: undefined, error: err, onsuccess: null, onerror: null }
                    queueMicrotask(() => { r.onerror?.({ target: r }); tx.onabort?.({ target: tx }) })
                    return r
                  },
                }
              }
              return tx
            }
            fn(ev)
          }
        },
        get() { return this._on ?? origSuccess() },
      })
      return req
    }
    globalThis.indexedDB = quota.indexedDB
    const qMessages = []
    const qStore = await openStore((m) => qMessages.push(m))
    blockSamplePut = true
    for (const [id, frames, value] of [[301, 4096, 0.35], [302, PIECE + 4096, 0.7]]) {
      const ok = await qStore.putSampleChunks(id, {
        rate,
        sides: 1,
        frames,
        chunkFrames: 1 << 16,
        readChunk: async (idx) => {
          const start = idx * (1 << 16)
          const len = Math.min(1 << 16, frames - start)
          return [new Float32Array(len).fill(value)]
        },
      })
      assert.equal(ok, true, `sample ${id} should remain available in unsaved`)
      assert.equal(qStore.has(id), true, `store.has(${id}) should be true after quota failure`)
      const playable = await qStore.sample(id)
      assert.ok(playable, `store.sample(${id}) should return playable audio after quota failure`)
      assert.equal(playable.channels[0].length, frames)
      assert.ok(Math.abs(playable.channels[0][0] - value) < 1e-6)
      assert.ok(Math.abs(playable.channels[0][frames - 1] - value) < 1e-6)
    }
    assert.ok(qMessages.length >= 2, 'quota failures should be reported')
  } finally {
    globalThis.indexedDB = savedIDB
    Object.defineProperty(globalThis, 'navigator', { value: savedNav, configurable: true })
  }
})

test('progress from song A does not leak into song B with the same sample id and length', async () => {
  const rate = 48000
  const frames = 655360 // 10 chunks of 65536
  const songAData = new Float32Array(frames).fill(0.5)
  const songBData = new Float32Array(frames).fill(-0.5)

  const progress = new Map()
  const chunks = new Map()
  const cache = {
    getProgress: async (k) => progress.get(k),
    putProgress: async (k, v) => { progress.set(k, v); return true },
    getChunk: async (k, idx) => chunks.get(`${k}#${idx}`),
    putChunk: async (k, idx, ch) => { chunks.set(`${k}#${idx}`, ch.map((c) => c.slice())); return true },
    dropChunks: async (k) => {
      progress.delete(k)
      for (const ck of [...chunks.keys()]) if (ck.startsWith(`${k}#`)) chunks.delete(ck)
    },
  }

  // Start song A with sample id 1 and stop halfway (after 5 steps).
  let stepsA = 0
  let resolveStopA
  const stopA = new Promise((r) => { resolveStopA = r })
  const rowsA = [{
    id: 100, sample: 1, speed: 1.0, semitones: 0,
    from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
  }]
  const stretchesA = createStretches({
    app: { map: () => [], ready: () => [], next: () => rowsA, started() {}, done: () => true, drop() {} },
    store: {
      song: () => 1,
      has: () => true,
      sampleInfo: async () => ({ rate, channels: 1, frames, key: 'audio:1:1' }),
      sampleRange: async (_id, from, count) => ({ rate, channels: [songAData.slice(from, from + count)] }),
      sample: async () => ({ rate, channels: [songAData] }),
      putSampleChunks: async () => true,
    },
    cache,
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    report: assert.fail,
    later: () => {},
    room: () => 1,
    wasm: async () => null,
    work: () => ({
      step: async (ch) => {
        stepsA++
        if (stepsA === 5) {
          rowsA.length = 0
          resolveStopA()
        }
        return ch.map((c) => c.slice())
      },
      stop() {},
    }),
  })
  stretchesA.sync()
  await stopA
  stretchesA.forget()
  assert.ok(progress.size >= 1, 'song A saved partial progress')
  assert.ok(chunks.size >= 1, 'song A saved partial chunks')

  // Open song B with the exact same sample id (1) and exact same frame length (655360).
  const outB = new Float32Array(frames)
  const rowsB = [{
    id: 100, sample: 1, speed: 1.0, semitones: 0,
    from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
  }]
  const stretchesB = createStretches({
    app: { map: () => [], ready: () => [], next: () => rowsB, started() {}, done: () => { rowsB.length = 0; return true }, drop() {} },
    store: {
      song: () => 2,
      has: () => true,
      sampleInfo: async () => ({ rate, channels: 1, frames, key: 'audio:2:1:1' }),
      sampleRange: async (_id, from, count) => ({ rate, channels: [songBData.slice(from, from + count)] }),
      sample: async () => ({ rate, channels: [songBData] }),
      putSampleChunks: async (_id, { chunkFrames, readChunk }) => {
        for (let at = 0, idx = 0; at < frames; at += chunkFrames, idx++) {
          const ch = await readChunk(idx)
          outB.set(ch[0], at)
        }
        return true
      },
    },
    cache,
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    report: assert.fail,
    later: () => {},
    room: () => 1,
    wasm: async () => null,
    work: () => ({ step: async (ch) => ch.map((c) => c.slice()), stop() {} }),
  })
  await stretchesB.settled()

  let fromSongA = 0
  for (let i = 0; i < outB.length; i++) if (outB[i] > 0) fromSongA++
  assert.equal(fromSongA, 0, `song B must contain ZERO frames from song A, got ${fromSongA}`)
})

test('a 5-minute recording larger than maxBytes still calls started early before finishing', async () => {
  const rate = 48000
  const frames = rate * 60 * 5 // ~115 MB stereo, much larger than 16 MB maxBytes
  let startedBeforeDone = false
  let doneCalled = false
  const rows = [{
    id: 500, sample: 1, speed: 1.0, semitones: 0,
    from: 0, dur: 0, part: false, at: 0, wait: 0, covered: false, heard: 1, silent: 0,
  }]
  const stretches = createStretches({
    app: {
      map: () => [],
      ready: () => [],
      next: () => rows,
      started: (id, total) => {
        assert.equal(id, 500)
        assert.equal(total, frames)
        if (!doneCalled) startedBeforeDone = true
      },
      done: () => { doneCalled = true; rows.length = 0; return true },
      drop() {},
    },
    store: {
      has: () => true,
      sampleInfo: async () => ({ rate, channels: 2, frames, key: 'audio:1:1' }),
      sampleRange: async (_id, _from, count) => ({ rate, channels: [new Float32Array(count), new Float32Array(count)] }),
      sample: async () => { throw Error('whole sample should not be read') },
      putSampleChunks: async () => true,
    },
    cache: {
      getProgress: async () => undefined,
      putProgress: async () => true,
      getChunk: async () => undefined,
      putChunk: async () => true,
      dropChunks: async () => {},
    },
    maxBytes: 16 * 1024 * 1024,
    audio: { sampleRate: () => rate, provide: async () => {}, dropSample() {}, patch() {} },
    report: assert.fail,
    later: () => {},
    room: () => 1,
    wasm: async () => null,
    work: () => ({
      step: async (ch) => {
        await new Promise((r) => setTimeout(r, 1))
        return ch.map((c) => c.slice())
      },
      stop() {},
    }),
  })
  await stretches.settled()
  assert.equal(doneCalled, true)
  assert.equal(startedBeforeDone, true, '5-min recording must call started() before done()')
})

