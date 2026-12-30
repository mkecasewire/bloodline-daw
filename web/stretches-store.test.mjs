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
  assert.deepEqual(await store.sampleInfo(1), { rate: 48000, channels: 2, frames: 100 })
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
  assert.deepEqual(await store.sampleInfo(2), { rate: 48000, channels: 2, frames })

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
  assert.deepEqual(await store.sampleInfo(3), { rate: 48000, channels: 2, frames })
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
