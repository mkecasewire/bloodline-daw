// Run after `node tools/build.mjs`: node --test web/flac-storage.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  compressAndVerify,
  createFlacStorage,
  createInProcessFlacStorage,
  decodeFlacSample,
  detectFlacFormat,
  encodeFlacSample,
  sameFloatBits,
} from './flac-storage.js'
import { Engine } from './engine.js'
import { openStore } from './store.js'
import { createUploads } from './uploads.js'
import { alloc, instantiate, lend } from './wasm.js'

const engineModule = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const engineX = instantiate(engineModule)

const asKey = (key) => (Array.isArray(key) ? JSON.stringify(key) : key)
const fromKey = (key) => (String(key).startsWith('[') ? JSON.parse(key) : key)

/** Musical 16-bit or 24-bit exact PCM signal as Float32Arrays. */
function musicalPcm(frames, { channels = 2, bits = 16, scale = 'pow2', rate = 48000, freq = 220 } = {}) {
  const max = bits === 16 ? 32767 : 8388607
  const div = bits === 16 ? 32768 : 8388608
  const invPos = Math.fround(1 / 32767)
  const out = Array.from({ length: channels }, (_, ch) => {
    const data = new Float32Array(frames)
    for (let i = 0; i < frames; i++) {
      const t = i / rate
      const wave = 0.55 * Math.sin(2 * Math.PI * (freq * (1 + ch * 0.25)) * t)
        + 0.22 * Math.sin(2 * Math.PI * (freq * 2.5) * t + ch)
        + 0.1 * Math.cos(2 * Math.PI * 55 * t)
      const q = Math.max(-div, Math.min(max, Math.round(wave * max))) || 0
      data[i] = scale === 'asym' && bits === 16 && q >= 0 ? Math.fround(q * invPos) : q / div
    }
    return data
  })
  return { rate, channels: out }
}

/** Processed float32 audio (like demo loops or gain-scaled audio) that 16/24-bit PCM cannot hold bit-for-bit. */
function processedFloat(frames, { channels = 2, rate = 48000 } = {}) {
  return {
    rate,
    channels: Array.from({ length: channels }, (_, ch) =>
      Float32Array.from({ length: frames }, (_, i) => Math.sin((i + 1) * 0.0314159 * (ch + 1)) * 0.355),
    ),
  }
}

function song(name, samples = []) {
  const project = { name, bpm: 120, tracks: [{ id: 1 }], clips: [{ start: 0, dur: 4 }] }
  return new TextEncoder().encode(JSON.stringify({ version: 1, project, samples }))
}

function totalStoredBytes(samplesMap) {
  let bytes = 0
  for (const val of samplesMap.values()) {
    if (val instanceof Uint8Array) bytes += val.byteLength
    else if (Array.isArray(val)) for (const ch of val) bytes += ch.byteLength
    else if (val?.data instanceof Uint8Array) bytes += val.data.byteLength
    else if (Array.isArray(val?.channels)) for (const ch of val.channels) bytes += ch.byteLength
  }
  return bytes
}

/**
 * Fake IndexedDB with fault injection on reads, writes, quotas and crash points.
 * Models atomic readwrite transactions: an abort rolls back all writes in that transaction.
 */
function fakeBrowser(stores = {}) {
  const idleQueue = []
  const env = {
    now: 1700000000000,
    messages: [],
    owner: true,
    quota: 0,
    crashWrite: Infinity,
    crashRead: Infinity,
    failReadKeys: new Set(),
    readCount: 0,
    stores,
    idleQueue,
    manualIdle: false,
    runIdle() {
      const next = idleQueue.shift()
      if (next) next()
    },
    async flushIdle(store) {
      let done = false
      const wait = store.settled().then(() => { done = true })
      while (!done) {
        while (idleQueue.length) idleQueue.shift()()
        await new Promise((r) => setTimeout(r, 0))
      }
      await wait
    },
    flac(overrides = {}) {
      const base = createInProcessFlacStorage(engineModule)
      return {
        ...base,
        idle(run) {
          if (env.manualIdle) {
            idleQueue.push(run)
            return () => {
              const idx = idleQueue.indexOf(run)
              if (idx >= 0) idleQueue.splice(idx, 1)
            }
          }
          const id = setTimeout(run, 0)
          return () => clearTimeout(id)
        },
        ...overrides,
      }
    },
    open(flacOverride) {
      const flac = flacOverride === null ? undefined : (flacOverride ?? env.flac())
      return openStore((message) => env.messages.push(message), () => env.now, undefined, flac ? { flac } : {})
    },
  }

  let updated = false
  const db = {
    createObjectStore() {},
    transaction(names, mode) {
      const queue = []
      function request(work, isRead = false) {
        const req = {}
        queue.push(() => {
          req.result = work()
          if (isRead) env.readCount++
          if (!tx.error) req.onsuccess?.({ target: req })
        })
        return req
      }
      let draft
      const tx = {
        abort() { tx.error = new DOMException('Aborted', 'AbortError') },
        objectStore(name) {
          assert.ok(names.includes(name))
          return {
            get: (key) => request(() => {
              if (name === 'samples' && env.failReadKeys.has(asKey(key))) {
                tx.error = new DOMException('Read failed', 'UnknownError')
                return undefined
              }
              return structuredClone(draft[name].get(asKey(key)))
            }, name === 'samples'),
            getAllKeys: () => request(() => [...draft[name].keys()].map(fromKey)),
            delete: (key) => request(() => draft[name].delete(asKey(key))),
            put: (value, key) => request(() => {
              if (env.quota > 0) {
                env.quota--
                tx.error = new DOMException('Full', 'QuotaExceededError')
              }
              draft[name].set(asKey(key), structuredClone(value))
              return key
            }),
          }
        },
      }
      queueMicrotask(() => {
        draft = mode === 'readwrite' ? structuredClone(stores) : stores
        for (const run of queue) {
          run()
          if (mode === 'readwrite' && --env.crashWrite <= 0) tx.abort()
          if (mode === 'readonly' && --env.crashRead <= 0) tx.abort()
          if (tx.error) return tx.onabort({ target: tx })
        }
        if (mode === 'readwrite') {
          for (const k of Object.keys(draft)) stores[k] = draft[k]
        }
        tx.oncomplete?.()
      })
      return tx
    },
  }

  globalThis.indexedDB = {
    open() {
      const req = { result: db }
      queueMicrotask(() => {
        if (updated) return req.onsuccess()
        const oldVersion = stores.versions ? 2 : stores.project ? 1 : 0
        for (const name of ['project', 'samples', 'versions']) stores[name] ??= new Map()
        updated = true
        req.transaction = db.transaction(['project', 'samples', 'versions'], 'readwrite')
        req.transaction.oncomplete = () => req.onsuccess()
        req.onupgradeneeded({ oldVersion, target: req })
      })
      return req
    },
  }
  const locks = {
    async request(name, options, take) {
      if (!env.owner) throw new Error('Another tab holds the lock')
      return take()
    },
  }
  Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true })
  return env
}

test('bl_flac_dec_* exports refuse invalid handles, state errors and damaged streams without trapping', () => {
  const x = engineX
  const engineHandle = x.bl_open(48000)
  const encHandle = x.bl_flac_open(48000, 2, 16)
  try {
    // Bad handles, zero handles, and wrong-type handles never trap.
    for (const bad of [0n, 1n, 999999n, engineHandle, encHandle]) {
      assert.equal(x.bl_flac_dec_push(bad, 0, 0), 0)
      assert.equal(x.bl_flac_dec_finish(bad), 0)
      assert.equal(x.bl_flac_dec_step(bad), 3)
      assert.equal(x.bl_flac_dec_info(bad, 0, 0), 0)
      assert.equal(x.bl_flac_dec_take(bad, 0, 0), 0)
      assert.equal(x.bl_flac_dec_close(bad), 0)
    }

    // Empty finished stream fails cleanly.
    const empty = x.bl_flac_dec_open()
    assert.notEqual(empty, 0n)
    assert.equal(x.bl_flac_dec_info(empty, 0, 0), 0)
    assert.equal(x.bl_flac_dec_step(empty), 0) // MORE
    assert.equal(x.bl_flac_dec_finish(empty), 1)
    assert.equal(x.bl_flac_dec_finish(empty), 0) // cannot finish twice
    assert.equal(x.bl_flac_dec_push(empty, 0, 0), 0) // cannot push after finish
    assert.equal(x.bl_flac_dec_step(empty), 3) // ERROR (truncated)
    assert.equal(x.bl_flac_dec_step(empty), 3) // sticky error
    assert.equal(x.bl_flac_dec_close(empty), 1)
    assert.equal(x.bl_flac_dec_close(empty), 0) // double close

    // Valid FLAC stream: test byte-by-byte streaming, info sizing, take sizing, and damage at every region.
    const sample = musicalPcm(8192, { channels: 2, bits: 16 })
    const encoded = encodeFlacSample(x, sample, { bits: 16, scale: 'pow2' })
    assert.ok(encoded)

    // Byte-by-byte streaming decode.
    const h = x.bl_flac_dec_open()
    let gotInfo = null
    let decodedSamples = 0
    for (let i = 0; i < encoded.data.length; i++) {
      const b = encoded.data.subarray(i, i + 1)
      assert.equal(lend(x, [b], (p, n) => x.bl_flac_dec_push(h, p, n)), 1)
      for (;;) {
        const s = x.bl_flac_dec_step(h)
        if (s === 0) break
        assert.equal(s, 1)
        // Pushing while AUDIO is unread must be refused.
        assert.equal(lend(x, [b], (p, n) => x.bl_flac_dec_push(h, p, n)), 0)
        if (!gotInfo) {
          assert.equal(x.bl_flac_dec_info(h, 0, 0), 5)
          const ptr = alloc(x, 20)
          assert.equal(x.bl_flac_dec_info(h, ptr, 4), 5) // too small writes nothing
          assert.equal(x.bl_flac_dec_info(h, ptr, 5), 5)
          gotInfo = Array.from(new Uint32Array(x.memory.buffer, ptr, 5))
          x.blood_free(ptr, 20)
        }
        const need = x.bl_flac_dec_take(h, 0, 0)
        assert.ok(need > 0)
        const outPtr = alloc(x, need * 4)
        assert.equal(x.bl_flac_dec_take(h, outPtr, need - 1), need) // too small does not clear
        assert.equal(x.bl_flac_dec_take(h, outPtr, need), need)
        assert.equal(x.bl_flac_dec_take(h, outPtr, need), 0) // cleared
        x.blood_free(outPtr, need * 4)
        decodedSamples += need
      }
    }
    assert.equal(x.bl_flac_dec_finish(h), 1)
    for (;;) {
      const s = x.bl_flac_dec_step(h)
      if (s === 2) break
      assert.equal(s, 1)
      const need = x.bl_flac_dec_take(h, 0, 0)
      assert.ok(need > 0)
      const outPtr = alloc(x, need * 4)
      assert.equal(x.bl_flac_dec_take(h, outPtr, need), need)
      x.blood_free(outPtr, need * 4)
      decodedSamples += need
    }
    assert.equal(x.bl_flac_dec_step(h), 2) // stays END
    assert.deepEqual(gotInfo, [48000, 2, 16, 8192, 0])
    assert.equal(decodedSamples, 8192 * 2)
    assert.equal(x.bl_flac_dec_close(h), 1)

    // Corrupted bytes (magic, streaminfo, MD5, frame header, frame body, CRC) and truncations never trap.
    const damagedCases = [
      new Uint8Array([0, 1, 2, 3, 4, 5]),
      encoded.data.slice(0, 4),
      encoded.data.slice(0, 41),
      encoded.data.slice(0, 42),
      encoded.data.slice(0, encoded.data.length - 1),
      encoded.data.slice(0, Math.floor(encoded.data.length / 2)),
    ]
    for (const pos of [0, 5, 25, 42, 43, 60, encoded.data.length - 3, encoded.data.length - 1]) {
      const flipped = encoded.data.slice()
      flipped[pos] ^= 0x55
      damagedCases.push(flipped)
    }
    for (const badBytes of damagedCases) {
      assert.throws(() => decodeFlacSample(x, { ...encoded, data: badBytes }))
    }
  } finally {
    x.bl_close(engineHandle)
    x.bl_flac_close(encHandle)
  }
})

test('exact 16-bit (pow2 and Chrome asym) and 24-bit mono and stereo round-trip bit-for-bit in half the space', () => {
  const cases = [
    { name: '16-bit pow2 stereo', opts: { channels: 2, bits: 16, scale: 'pow2', rate: 48000 }, maxRatio: 0.5 },
    { name: '16-bit pow2 mono', opts: { channels: 1, bits: 16, scale: 'pow2', rate: 44100 }, maxRatio: 0.5 },
    { name: '16-bit asym stereo (Chrome)', opts: { channels: 2, bits: 16, scale: 'asym', rate: 48000 }, maxRatio: 0.5 },
    { name: '24-bit pow2 stereo', opts: { channels: 2, bits: 24, scale: 'pow2', rate: 48000 }, maxRatio: 0.65 },
    { name: '24-bit pow2 mono', opts: { channels: 1, bits: 24, scale: 'pow2', rate: 96000 }, maxRatio: 0.65 },
  ]
  for (const { name, opts, maxRatio } of cases) {
    const sample = musicalPcm(48000, opts)
    const fmt = detectFlacFormat(sample)
    assert.deepEqual(fmt, { bits: opts.bits, scale: opts.scale }, name)
    const encoded = compressAndVerify(engineX, sample)
    assert.ok(encoded, `${name} should compress`)
    const rawBytes = sample.channels.length * sample.channels[0].length * 4
    const ratio = encoded.data.byteLength / rawBytes
    assert.ok(ratio < maxRatio, `${name}: expected ratio < ${maxRatio}, got ${(ratio * 100).toFixed(1)}%`)
    const decoded = decodeFlacSample(engineX, encoded)
    assert.ok(sameFloatBits(sample, decoded), `${name} must match bit-for-bit`)
  }

  // Exhaustive check of all 65,536 Chrome int16 asym values (including -1.0 and +1.0).
  const invPos = Math.fround(1 / 32767)
  const all16 = Float32Array.from({ length: 65536 }, (_, i) => {
    const s = i - 32768
    return s < 0 ? s / 32768 : Math.fround(s * invPos)
  })
  const fullAsym = { rate: 48000, channels: [all16] }
  assert.deepEqual(detectFlacFormat(fullAsym), { bits: 16, scale: 'asym' })
  const encAsym = compressAndVerify(engineX, fullAsym)
  assert.ok(encAsym)
  assert.ok(sameFloatBits(fullAsym, decodeFlacSample(engineX, encAsym)))
})

test('processed, out-of-range, -0.0, NaN and non-exact float32 audio stays raw untouched and bit-for-bit identical', async () => {
  const cases = [
    ['processed float32', processedFloat(4096)],
    ['clipped > 1.0', { rate: 48000, channels: [Float32Array.of(0, 0.5, 1.0001, -0.5)] }],
    ['clipped < -1.0', { rate: 48000, channels: [Float32Array.of(0, -1.0001, 0.25)] }],
    ['negative zero', { rate: 48000, channels: [Float32Array.of(0, -0, 0.5, -0.5)] }],
    ['subnormal', { rate: 48000, channels: [new Float32Array(new Uint32Array([0, 0x00000001, 0]).buffer)] }],
    ['NaN payload', { rate: 48000, channels: [new Float32Array(new Uint32Array([0, 0x7fc54321, 0]).buffer)] }],
    ['Infinity', { rate: 48000, channels: [Float32Array.of(0, Infinity, -Infinity)] }],
    ['non-integer rate', { rate: 44100.5, channels: [Float32Array.of(0, 0.5, -0.5)] }],
    ['too short to shrink', { rate: 48000, channels: [Float32Array.of(0, 0.5)] }],
  ]
  for (const [label, sample] of cases) {
    assert.equal(compressAndVerify(engineX, sample), null, `${label} must not be stored as FLAC`)
  }

  // In IndexedDB: processed audio stays raw, comes back bit-for-bit, and is marked checked so reload skips re-reading it.
  const env = fakeBrowser()
  const proc = processedFloat(8192)
  const negZero = { rate: 48000, channels: [new Float32Array(new Uint32Array([0, 0x80000000, 0x7fc54321, 0x3f000000]).buffer)] }
  let s = await env.open()
  await s.putSample(1, proc)
  await s.putSample(2, negZero)
  await s.saveProject(song('processed', [{ id: 1 }, { id: 2 }]))
  await s.settled()

  for (const val of env.stores.samples.values()) assert.notEqual(val?.format, 'flac')
  assert.ok(sameFloatBits(await s.sample(1), proc))
  assert.ok(sameFloatBits(await s.sample(2), negZero))

  // Reopen: checked non-exact keys are not re-read in the background.
  s.close()
  env.readCount = 0
  s = await env.open()
  await s.settled()
  assert.equal(env.readCount, 0, 'already-checked raw samples should not be re-read on reopen')
  assert.ok(sameFloatBits(await s.sample(1), proc))
  assert.ok(sameFloatBits(await s.sample(2), negZero))
  s.close()
})

test('saving writes raw immediately and never waits for background FLAC conversion', async () => {
  const env = fakeBrowser()
  env.manualIdle = true
  let releaseCompress
  const compressStarted = new Promise((r) => { releaseCompress = r })
  let gateResolve
  const gate = new Promise((r) => { gateResolve = r })
  const base = createInProcessFlacStorage(engineModule)
  const sample = musicalPcm(24000, { bits: 16 })

  const s = await env.open(env.flac({
    async compress(raw) {
      releaseCompress()
      await gate
      return base.compress(raw)
    },
  }))

  await s.putSample(1, sample)
  await s.saveProject(song('fast', [{ id: 1 }]))
  // Stored immediately as raw before idle even ran.
  const [storedBefore] = [...env.stores.samples.values()]
  assert.equal(storedBefore.format, undefined)
  assert.ok(sameFloatBits(await s.sample(1), sample))

  // Kick idle: compression starts and pauses at gate, yet another save still completes immediately!
  env.runIdle()
  await compressStarted
  const sample2 = musicalPcm(12000, { bits: 24 })
  await s.putSample(2, sample2)
  assert.equal(await s.saveProject(song('fast2', [{ id: 1 }, { id: 2 }])), true)

  // Release compression and flush remaining idle work.
  gateResolve()
  await env.flushIdle(s)

  const values = [...env.stores.samples.values()]
  assert.equal(values.length, 2)
  assert.ok(values.every((v) => v.format === 'flac'))
  assert.ok(sameFloatBits(await s.sample(1), sample))
  assert.ok(sameFloatBits(await s.sample(2), sample2))
  s.close()
})

test('mixture of old raw entries (legacy numeric and v2) and new FLAC entries (single and multi-piece) stays readable and converts when idle', async () => {
  const oldExact = musicalPcm(24000, { bits: 16, scale: 'pow2' })
  const oldProcessed = processedFloat(8192)
  const existingSingleSrc = musicalPcm(16000, { bits: 24, scale: 'pow2' })
  const existingSingleFlac = compressAndVerify(engineX, existingSingleSrc)
  const existingMultiSrc = musicalPcm(20000, { bits: 16, scale: 'asym' })
  const existingMultiFlac = compressAndVerify(engineX, existingMultiSrc)

  // Split existingMultiFlac into small pieces to exercise multi-piece FLAC reading & GC.
  const pieceSize = 1024
  const { data: multiBytes, ...multiHead } = existingMultiFlac
  const samplesMap = new Map([
    [1, oldExact],
    [2, oldProcessed],
    [3, existingSingleFlac],
    [4, { ...multiHead, bytes: multiBytes.byteLength, piece: pieceSize }],
  ])
  for (let at = 0; at < multiBytes.byteLength; at += pieceSize) {
    samplesMap.set(asKey([4, 'flac', at]), multiBytes.slice(at, at + pieceSize))
  }

  const projectBytes = song('mixed', [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }])
  const env = fakeBrowser({ project: new Map([['current', projectBytes]]), samples: samplesMap })
  env.manualIdle = true

  const s = await env.open()
  // All four (raw + FLAC single + FLAC multi-piece) are readable before background conversion runs.
  assert.ok(sameFloatBits(await s.sample(1), oldExact))
  assert.ok(sameFloatBits(await s.sample(2), oldProcessed))
  assert.ok(sameFloatBits(await s.sample(3), existingSingleSrc))
  assert.ok(sameFloatBits(await s.sample(4), existingMultiSrc))

  const beforeBytes = totalStoredBytes(env.stores.samples)
  await env.flushIdle(s)
  const afterBytes = totalStoredBytes(env.stores.samples)

  assert.equal(env.stores.samples.get(1).format, 'flac', 'old exact entry should convert to FLAC')
  assert.equal(env.stores.samples.get(2).format, undefined, 'old processed entry must stay raw')
  assert.equal(env.stores.samples.get(3).format, 'flac')
  assert.ok(afterBytes < beforeBytes, 'conversion should shrink stored bytes')

  // Everything still reads back bit-for-bit after conversion and reload.
  s.close()
  const reopened = await env.open()
  assert.ok(sameFloatBits(await reopened.sample(1), oldExact))
  assert.ok(sameFloatBits(await reopened.sample(2), oldProcessed))
  assert.ok(sameFloatBits(await reopened.sample(3), existingSingleSrc))
  assert.ok(sameFloatBits(await reopened.sample(4), existingMultiSrc))

  // Deleting the project and versions cleans up both single and multi-piece FLAC keys completely.
  await reopened.saveProject(song('empty'))
  for (const { id } of await reopened.versions()) await reopened.deleteVersion(id)
  assert.equal(env.stores.samples.size, 0)
  reopened.close()
})

test('multi-piece raw sample swaps atomically to FLAC and removes all raw piece keys', async () => {
  const env = fakeBrowser()
  const frames = (1 << 19) + 4096 // 2 raw pieces
  const longSample = musicalPcm(frames, { channels: 2, bits: 16 })

  const s = await env.open()
  await s.putSample(1, longSample)
  await s.saveProject(song('long', [{ id: 1 }]))
  await s.settled()

  // Should now be a single FLAC entry, with all raw `[key, frameOffset]` pieces removed.
  assert.equal(env.stores.samples.size, 1)
  const [entry] = [...env.stores.samples.values()]
  assert.equal(entry.format, 'flac')
  assert.ok(entry.data.byteLength < frames * 8 * 0.5)
  assert.ok(sameFloatBits(await s.sample(1), longSample))
  s.close()
})

test('failing or stopping IndexedDB at every single write step loses nothing and corrupts nothing', async () => {
  const sample1 = musicalPcm(16384, { channels: 2, bits: 16 })
  const sample2 = musicalPcm((1 << 19) + 2048, { channels: 1, bits: 16 }) // multi-piece raw (3 entries)
  const proc = processedFloat(4096)

  // Pre-verify real FLAC bytes once so iterating every crash point stays fast while exercising real engine.wasm decode on recovery.
  const flac1 = compressAndVerify(engineX, sample1)
  const flac2 = compressAndVerify(engineX, sample2)
  assert.ok(flac1 && flac2)
  const cachedCompress = async (raw) => {
    if (sameFloatBits(raw, sample1)) return { ...flac1, data: flac1.data.slice() }
    if (sameFloatBits(raw, sample2)) return { ...flac2, data: flac2.data.slice() }
    return compressAndVerify(engineX, raw)
  }

  // A. Crash at every write request during background FLAC swap & checked-cache writes.
  for (let step = 1; step <= 40; step++) {
    const env = fakeBrowser()
    let s = await env.open(null)
    await s.putSample(1, sample1)
    await s.putSample(2, sample2)
    await s.putSample(3, proc)
    await s.saveProject(song('crash-test', [{ id: 1 }, { id: 2 }, { id: 3 }]))
    s.close()

    env.crashWrite = step
    s = await env.open(env.flac({ compress: cachedCompress }))
    await s.settled()
    const crashed = env.crashWrite <= 0
    s.close()

    env.crashWrite = Infinity
    const recovered = await env.open(env.flac({ compress: cachedCompress }))
    assert.ok(sameFloatBits(await recovered.sample(1), sample1), `swap step ${step} sample 1`)
    assert.ok(sameFloatBits(await recovered.sample(2), sample2), `swap step ${step} sample 2`)
    assert.ok(sameFloatBits(await recovered.sample(3), proc), `swap step ${step} sample 3`)
    await recovered.settled()
    assert.ok(sameFloatBits(await recovered.sample(1), sample1), `swap step ${step} post-settle sample 1`)
    assert.ok(sameFloatBits(await recovered.sample(2), sample2), `swap step ${step} post-settle sample 2`)
    assert.ok(sameFloatBits(await recovered.sample(3), proc), `swap step ${step} post-settle sample 3`)
    assert.equal(env.stores.samples.size, 3, `swap step ${step} no orphan pieces`)
    recovered.close()
    if (!crashed) break
    assert.ok(step < 40, 'Background conversion never ran to completion within 40 write steps')
  }

  // B. Crash at every write request from initial putSample + saveProject + openProject through background conversion.
  for (let step = 1; step <= 40; step++) {
    const env = fakeBrowser()
    const base = song('base', [{ id: 1 }])
    const opened = song('opened', [{ id: 1 }, { id: 2 }])
    let s = await env.open(null)
    await s.putSample(1, sample1)
    await s.saveProject(base)
    s.close()

    env.crashWrite = step
    s = await env.open(env.flac({ compress: cachedCompress }))
    const ok = await s.openProject(opened, new Map([[1, sample1], [2, sample2]]))
    await s.settled()
    const crashed = env.crashWrite <= 0
    s.close()

    env.crashWrite = Infinity
    const recovered = await env.open(env.flac({ compress: cachedCompress }))
    const proj = await recovered.project()
    if (ok) {
      assert.deepEqual(proj, opened, `openProject step ${step}`)
      assert.ok(sameFloatBits(await recovered.sample(1), sample1), `openProject step ${step} s1`)
      assert.ok(sameFloatBits(await recovered.sample(2), sample2), `openProject step ${step} s2`)
    } else {
      assert.deepEqual(proj, base, `openProject rollback step ${step}`)
      assert.ok(sameFloatBits(await recovered.sample(1), sample1), `openProject rollback step ${step} s1`)
    }
    recovered.close()
    if (!crashed) break
    assert.ok(step < 40, 'openProject + conversion never ran to completion within 40 write steps')
  }
})

test('verification rejects FLAC if decoded bits differ by even one bit, and close() mid-conversion loses nothing', async () => {
  const sample = musicalPcm(8192, { bits: 16 })
  const badX = {
    ...engineX,
    bl_flac_dec_take(h, ptr, len) {
      const n = engineX.bl_flac_dec_take(h, ptr, len)
      if (n > 0 && len >= n) {
        const view = new Int32Array(engineX.memory.buffer, ptr, n)
        view[0] ^= 1 // Flip a single LSB in decoded PCM.
      }
      return n
    },
  }
  assert.equal(compressAndVerify(badX, sample), null, '1-bit mismatch must reject FLAC')

  // Closing store while a compression is in flight cleanly settles and preserves raw audio.
  const env = fakeBrowser()
  env.manualIdle = true
  let startedResolve
  const started = new Promise((r) => { startedResolve = r })
  let rejectCompress
  const s = await env.open(env.flac({
    compress() {
      startedResolve()
      return new Promise((_, reject) => { rejectCompress = reject })
    },
    close() {
      rejectCompress?.(Error('closed'))
    },
  }))
  await s.putSample(1, sample)
  await s.saveProject(song('closing', [{ id: 1 }]))
  env.runIdle()
  await started
  s.close()
  await s.settled()

  const reopened = await env.open(null)
  assert.equal([...env.stores.samples.values()][0].format, undefined)
  assert.ok(sameFloatBits(await reopened.sample(1), sample))
  reopened.close()
})

test('read failure, worker failure and quota error during background conversion leave raw audio intact without alarming the user', async () => {
  const sample = musicalPcm(16384, { bits: 16 })

  // 1. IndexedDB read failure during background read.
  {
    const env = fakeBrowser()
    env.manualIdle = true
    const s = await env.open()
    await s.putSample(1, sample)
    await s.saveProject(song('read-fail', [{ id: 1 }]))
    const [key] = [...env.stores.samples.keys()]
    env.failReadKeys.add(key)
    await env.flushIdle(s)
    env.failReadKeys.clear()
    assert.equal(env.stores.samples.get(key).format, undefined)
    assert.ok(sameFloatBits(await s.sample(1), sample))
    assert.deepEqual(env.messages, [])
    s.close()
  }

  // 2. Worker exception during compress.
  {
    const env = fakeBrowser()
    const s = await env.open(env.flac({
      async compress() { throw Error('Simulated worker crash') },
    }))
    await s.putSample(1, sample)
    await s.saveProject(song('worker-fail', [{ id: 1 }]))
    await s.settled()
    const [entry] = [...env.stores.samples.values()]
    assert.equal(entry.format, undefined)
    assert.ok(sameFloatBits(await s.sample(1), sample))
    assert.deepEqual(env.messages, [])
    s.close()
  }

  // 3. QuotaExceededError during background FLAC swap.
  {
    const env = fakeBrowser()
    env.manualIdle = true
    const s = await env.open()
    await s.putSample(1, sample)
    await s.saveProject(song('quota-fail', [{ id: 1 }]))
    env.quota = Infinity
    await env.flushIdle(s)
    env.quota = 0
    const [entry] = [...env.stores.samples.values()]
    assert.equal(entry.format, undefined)
    assert.ok(sameFloatBits(await s.sample(1), sample))
    assert.deepEqual(env.messages, [])
    s.close()
  }
})

test('deleting or replacing a sample while background conversion is in flight never resurrects old audio', async () => {
  const env = fakeBrowser()
  env.manualIdle = true
  const sample1 = musicalPcm(16384, { bits: 16, freq: 220 })
  const sampleNew = musicalPcm(16384, { bits: 16, freq: 440 })

  let onStarted
  const started = new Promise((r) => { onStarted = r })
  let release
  const gate = new Promise((r) => { release = r })
  const base = createInProcessFlacStorage(engineModule)

  const s = await env.open(env.flac({
    async compress(raw) {
      onStarted()
      await gate
      return base.compress(raw)
    },
  }))

  await s.putSample(1, sample1)
  await s.saveProject(song('v1', [{ id: 1 }]))
  const [oldKey] = [...env.stores.samples.keys()]

  // Start background conversion of sample1 and pause inside worker.
  env.runIdle()
  await started

  // Delete sample1 completely (save without it and remove any snapshots).
  await s.saveProject(song('empty'))
  for (const { id } of await s.versions()) await s.deleteVersion(id)
  assert.equal(env.stores.samples.size, 0)

  // Release the stale compression: it must NOT resurrect oldKey!
  release()
  await env.flushIdle(s)
  assert.equal(env.stores.samples.has(oldKey), false, 'deleted key must never be resurrected')
  assert.equal(env.stores.samples.size, 0)

  // Now put a new sample with the same id 1 and verify it works cleanly.
  s.close()
  const env2 = fakeBrowser(env.stores)
  const s2 = await env2.open()
  await s2.putSample(1, sampleNew)
  await s2.saveProject(song('v2', [{ id: 1 }]))
  await s2.settled()
  assert.ok(sameFloatBits(await s2.sample(1), sampleNew))
  s2.close()
})

test('read-only tab decodes existing FLAC entries without writing, and stale tab without Web Locks aborts swap', async () => {
  const env = fakeBrowser()
  const sample = musicalPcm(16384, { bits: 16 })
  const writer = await env.open()
  await writer.putSample(1, sample)
  await writer.saveProject(song('shared', [{ id: 1 }]))
  await writer.settled()
  assert.equal([...env.stores.samples.values()][0].format, 'flac')
  writer.close()

  // Read-only second tab reads FLAC transparently.
  env.owner = false
  const reader = await env.open()
  assert.equal(reader.writable(), false)
  assert.ok(sameFloatBits(await reader.sample(1), sample))
  reader.close()

  // Stale tab without Web Locks aborts swap when another tab advances revision.
  const env2 = fakeBrowser()
  delete navigator.locks
  env2.manualIdle = true
  let onStarted, release
  const started = new Promise((r) => { onStarted = r })
  const gate = new Promise((r) => { release = r })
  const base = createInProcessFlacStorage(engineModule)

  const tabA = await env2.open(env2.flac({
    async compress(raw) {
      onStarted()
      await gate
      return base.compress(raw)
    },
  }))
  await tabA.putSample(1, sample)
  await tabA.saveProject(song('a', [{ id: 1 }]))
  const tabB = await env2.open(null)

  env2.runIdle()
  await started
  // Tab B advances the revision while Tab A is compressing.
  assert.equal(await tabB.saveProject(song('b', [{ id: 1 }])), true)
  release()
  await env2.flushIdle(tabA)
  assert.equal(tabA.writable(), false, 'stale tab must mark itself non-writable when swap detects revision change')
  assert.deepEqual(await tabB.project(), song('b', [{ id: 1 }]))
  assert.ok(sameFloatBits(await tabB.sample(1), sample))
  tabA.close()
})

test('createFlacStorage uses separate decode and compress workers so playback decode never waits on encoding', async () => {
  const sample = musicalPcm(16384, { bits: 16 })
  const encoded = compressAndVerify(engineX, sample)
  const wasmBytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))

  let releaseCompress
  const compressGate = new Promise((r) => { releaseCompress = r })
  const workers = []
  const OriginalWorker = globalThis.Worker

  // Fake Web Worker running the same message protocol as web/flac-storage-worker.js.
  globalThis.Worker = class FakeWorker {
    constructor() {
      this.x = null
      this.terminated = false
      workers.push(this)
    }
    postMessage(data) {
      queueMicrotask(async () => {
        if (this.terminated) return
        if (data.wasm) this.x = instantiate(new WebAssembly.Module(data.wasm))
        if (data.type === 'compress') {
          await compressGate
          if (this.terminated) return
          const result = compressAndVerify(this.x, data.sample)
          this.onmessage?.({ data: { seq: data.seq, ok: true, result } })
        } else if (data.type === 'decode') {
          const result = decodeFlacSample(this.x, data.record)
          this.onmessage?.({ data: { seq: data.seq, ok: true, result } })
        }
      })
    }
    terminate() { this.terminated = true }
  }

  try {
    const flac = createFlacStorage(async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength))
    const compressPromise = flac.compress({ rate: sample.rate, channels: sample.channels.map((c) => c.slice()) })
    // Decode must finish immediately even while compress is blocked at compressGate!
    const decoded = await flac.decode({ ...encoded, data: encoded.data.slice() })
    assert.ok(sameFloatBits(sample, decoded))
    assert.equal(workers.length, 2, 'compress and decode should use separate workers')

    releaseCompress()
    const compressed = await compressPromise
    assert.ok(compressed && compressed.format === 'flac')
    assert.ok(sameFloatBits(sample, await flac.decode({ ...compressed, data: compressed.data.slice() })))
    flac.close()
    assert.ok(workers.every((w) => w.terminated))
  } finally {
    globalThis.Worker = OriginalWorker
  }
})

test('alloc OOM during buffer resize in encodeFlacSample and decodeFlacSample never double-frees or leaks', () => {
  function trackedX(failOnAlloc, overrides = {}) {
    const x = instantiate(engineModule)
    const live = new Map()
    let allocCalls = 0
    let freeErrors = []
    const wrapped = {
      ...x,
      get memory() { return x.memory },
      blood_alloc(bytes, align) {
        allocCalls++
        if (allocCalls === failOnAlloc) return 0
        const ptr = x.blood_alloc(bytes, align) >>> 0
        if (ptr) live.set(ptr, bytes)
        return ptr
      },
      blood_free(ptr, bytes) {
        if (!live.has(ptr)) {
          freeErrors.push(`double or unknown free of ptr=${ptr} size=${bytes}`)
          return
        }
        if (live.get(ptr) !== bytes) {
          freeErrors.push(`wrong-size free of ptr=${ptr}: freed ${bytes}, allocated ${live.get(ptr)}`)
          return
        }
        live.delete(ptr)
        x.blood_free(ptr, bytes)
      },
      ...overrides,
    }
    return { wrapped, live, freeErrors, allocCount: () => allocCalls }
  }

  // 1. encodeFlacSample takeChunk resize OOM: chunk 1 silent (small FLAC) -> chunk 2 complex (larger FLAC triggers grow).
  {
    const frames = 200000
    const l = new Float32Array(frames)
    const r = new Float32Array(frames)
    const loud = musicalPcm(frames - 131072, { channels: 2, bits: 16 })
    l.set(loud.channels[0], 131072)
    r.set(loud.channels[1], 131072)
    const sample = { rate: 48000, channels: [l, r] }
    // Alloc #1 = inPtr, #2 = first small outPtr, #3 = larger outPtr resize (triggers OOM after freeing #2).
    const t = trackedX(3)
    assert.throws(() => encodeFlacSample(t.wrapped, sample, { bits: 16, scale: 'pow2' }), /Out of memory/)
    assert.equal(t.allocCount(), 3)
    assert.deepEqual(t.freeErrors, [])
    assert.equal(t.live.size, 0)
  }

  // 2. encodeFlacSample header resize OOM: short silence yields <42-byte tail, then header alloc grows to 42 bytes.
  {
    const sample = { rate: 48000, channels: [new Float32Array(64)] }
    // Alloc #1 = inPtr, #2 = small tail outPtr (<42 bytes), #3 = 42-byte header resize (triggers OOM after freeing #2).
    const t = trackedX(3)
    assert.throws(() => encodeFlacSample(t.wrapped, sample, { bits: 16, scale: 'pow2' }), /Out of memory/)
    assert.equal(t.allocCount(), 3)
    assert.deepEqual(t.freeErrors, [])
    assert.equal(t.live.size, 0)
  }

  // 3. decodeFlacSample output resize OOM: report larger decoded block than initial outCap, fail resize alloc.
  {
    const sample = musicalPcm(8192, { channels: 2, bits: 16 })
    const encoded = compressAndVerify(engineX, sample)
    assert.ok(encoded)
    // Alloc #1 = inPtr, #2 = initial outPtr, #3 = infoPtr, #4 = resized outPtr (triggers OOM after freeing #2).
    let takeCalls = 0
    const t = trackedX(4, {
      bl_flac_dec_take(h, ptr, cap) {
        takeCalls++
        if (takeCalls === 1) return cap + 16
        return engineX.bl_flac_dec_take(h, ptr, cap)
      },
    })
    assert.throws(() => decodeFlacSample(t.wrapped, { ...encoded, frameSizes: undefined }), /Out of memory/)
    assert.equal(t.allocCount(), 4)
    assert.deepEqual(t.freeErrors, [])
    assert.equal(t.live.size, 0)
  }
})

test('synchronous postMessage throw on first message does not poison sentWasm or leak pending/idle teardown, and malformed inputs reject cleanly', async () => {
  const sample = musicalPcm(8192, { bits: 16 })
  const encoded = compressAndVerify(engineX, sample)
  const wasmBytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
  const OriginalWorker = globalThis.Worker
  const workers = []

  globalThis.Worker = class FaultyFirstPostWorker {
    constructor() {
      this.x = null
      this.terminated = false
      this.failedOnce = false
      workers.push(this)
    }
    postMessage(data) {
      if (!this.failedOnce) {
        this.failedOnce = true
        throw new DOMException('Simulated DataCloneError', 'DataCloneError')
      }
      queueMicrotask(() => {
        if (this.terminated) return
        try {
          if (data.wasm) this.x = instantiate(new WebAssembly.Module(data.wasm))
          if (!this.x) throw Error('FLAC worker has no audio engine')
          if (data.type === 'compress') {
            const result = compressAndVerify(this.x, data.sample)
            this.onmessage?.({ data: { seq: data.seq, ok: true, result } })
          } else if (data.type === 'decode') {
            const result = decodeFlacSample(this.x, data.record)
            this.onmessage?.({ data: { seq: data.seq, ok: true, result } })
          }
        } catch (error) {
          this.onmessage?.({ data: { seq: data.seq, ok: false, message: error.message } })
        }
      })
    }
    terminate() { this.terminated = true }
  }

  try {
    const flac = createFlacStorage(
      async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength),
      { idleMs: 25 },
    )

    // First compress throws synchronously in postMessage -> must NOT poison sentWasm or leak pending.
    await assert.rejects(
      flac.compress({ rate: sample.rate, channels: sample.channels.map((c) => c.slice()) }),
      /Simulated DataCloneError/,
    )
    // Idle termination fires even after a failed first postMessage (pending was cleaned up).
    const firstEncoder = workers[0]
    await new Promise((r) => setTimeout(r, 50))
    assert.equal(firstEncoder.terminated, true, 'encoder worker should idle-terminate when pending is empty')

    // First decode throws synchronously; immediate second decode on the SAME worker still receives wasm and succeeds!
    await assert.rejects(
      flac.decode({ ...encoded, data: encoded.data.slice() }),
      /Simulated DataCloneError/,
    )
    const decoded = await flac.decode({ ...encoded, data: encoded.data.slice() })
    assert.ok(sameFloatBits(sample, decoded), 'second decode on same worker must still receive wasm and succeed')

    // Malformed records reject cleanly via worker validation instead of throwing a raw TypeError on .buffer/.map.
    await assert.rejects(flac.decode({ format: 'flac' }), /Invalid FLAC|Missing stored FLAC/)
    await assert.rejects(flac.decode(null), /Not a stored FLAC record/)
    // Fresh encoder worker fails once, then malformed compress input returns null cleanly.
    await assert.rejects(flac.compress({}), /Simulated DataCloneError/)
    assert.equal(await flac.compress({}), null)

    flac.close()
  } finally {
    globalThis.Worker = OriginalWorker
  }
})

test('bl_flac_fdec_* and bl_flac_take_sizes validate handles, inputs and frame integrity without trapping', () => {
  const x = engineX
  const engineHandle = x.bl_open(48000)
  const encHandle = x.bl_flac_open(48000, 2, 16)
  const decHandle = x.bl_flac_dec_open()
  try {
    for (const bad of [0n, 1n, 999999n, engineHandle, decHandle]) {
      assert.equal(x.bl_flac_take_sizes(bad, 0, 0), 0)
      assert.equal(x.bl_flac_fdec_frame_f32(bad, 0, 0, 0, 0, 0), -1)
      assert.equal(x.bl_flac_fdec_close(bad), 0)
    }
    assert.equal(x.bl_flac_fdec_open(0, 0), 0n)
    const badHdrPtr = alloc(x, 43)
    assert.equal(x.bl_flac_fdec_open(badHdrPtr, 41), 0n)
    assert.equal(x.bl_flac_fdec_open(badHdrPtr, 43), 0n)
    x.blood_free(badHdrPtr, 43)

    const sample = musicalPcm(12000, { channels: 2, bits: 16, scale: 'pow2' })
    const encoded = compressAndVerify(x, sample)
    assert.ok(encoded)
    assert.ok(encoded.frameSizes instanceof Uint32Array)
    assert.ok(encoded.frameSizes.length >= 2)
    let sum = 42
    for (const s of encoded.frameSizes) sum += s
    assert.equal(sum, encoded.data.byteLength)

    // Bit-exact round-trip through frame-indexed decode for 16-bit pow2, 16-bit asym, 24-bit pow2, mono & 4-ch.
    for (const cfg of [
      { channels: 1, bits: 16, scale: 'pow2' },
      { channels: 2, bits: 16, scale: 'pow2' },
      { channels: 2, bits: 16, scale: 'asym' },
      { channels: 2, bits: 24, scale: 'pow2' },
      { channels: 4, bits: 24, scale: 'pow2' },
    ]) {
      const s = musicalPcm(10000, cfg)
      const e = compressAndVerify(x, s)
      assert.ok(e && e.frameSizes instanceof Uint32Array && e.frameSizes.length >= 2)
      const got = decodeFlacSample(x, e)
      assert.ok(sameFloatBits(s, got), `indexed decode bit-exact for ${JSON.stringify(cfg)}`)
      // Legacy FLAC record without frameSizes still decodes bit-identically via streaming fallback.
      const { frameSizes: _drop, ...legacy } = e
      const gotLegacy = decodeFlacSample(x, legacy)
      assert.ok(sameFloatBits(s, gotLegacy), `legacy fallback bit-exact for ${JSON.stringify(cfg)}`)
    }

    // Corrupted frameSizes table is rejected cleanly.
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: new Uint32Array(0) }), /Invalid FLAC frame size/)
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: [100] }), /Invalid FLAC frame size/)
    const zeroSize = encoded.frameSizes.slice()
    zeroSize[0] = 0
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: zeroSize }), /Invalid FLAC frame size/)
    const shortSum = encoded.frameSizes.slice()
    shortSum[0] -= 1
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: shortSum }), /do not match/)
    const longSum = encoded.frameSizes.slice()
    longSum[0] += 1
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: longSum }), /exceed/)
    const badSplit = encoded.frameSizes.slice()
    badSplit[0] += 1
    badSplit[1] -= 1
    assert.throws(() => decodeFlacSample(x, { ...encoded, frameSizes: badSplit }), /damaged/)

    // Corrupted payload byte inside a frame fails CRC validation cleanly.
    const damaged = encoded.data.slice()
    damaged[42 + Math.floor(encoded.frameSizes[0] / 2)] ^= 0xff
    assert.throws(() => decodeFlacSample(x, { ...encoded, data: damaged }), /damaged/)

    // Out-of-order frame (second frame passed first) is rejected cleanly.
    const hdrPtr = alloc(x, 42)
    new Uint8Array(x.memory.buffer, hdrPtr, 42).set(encoded.data.subarray(0, 42))
    const h = x.bl_flac_fdec_open(hdrPtr, 42)
    x.blood_free(hdrPtr, 42)
    assert.notEqual(h, 0n)
    const f1Start = 42 + encoded.frameSizes[0]
    const f1Len = encoded.frameSizes[1]
    const pktPtr = alloc(x, f1Len)
    new Uint8Array(x.memory.buffer, pktPtr, f1Len).set(encoded.data.subarray(f1Start, f1Start + f1Len))
    const outPtr = alloc(x, 8192 * 4)
    // Bad scale mode rejected.
    assert.equal(x.bl_flac_fdec_frame_f32(h, pktPtr, f1Len, 2, outPtr, 8192), -1)
    // Frame index mismatch rejected (and sticky).
    assert.equal(x.bl_flac_fdec_frame_f32(h, pktPtr, f1Len, 0, outPtr, 8192), -1)
    x.blood_free(pktPtr, f1Len)
    x.blood_free(outPtr, 8192 * 4)
    assert.equal(x.bl_flac_fdec_close(h), 1)
    assert.equal(x.bl_flac_fdec_close(h), 0)
  } finally {
    x.bl_close(engineHandle)
    x.bl_flac_close(encHandle)
    x.bl_flac_dec_close(decHandle)
  }
})

test('createFlacStorage decodes across a bounded parallel worker pool with error isolation and idle termination', async () => {
  const wasmBytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
  const samples = Array.from({ length: 6 }, (_, i) => musicalPcm(8192, { bits: 16, freq: 180 + i * 30 }))
  const encoded = samples.map((s) => compressAndVerify(engineX, s))
  const OriginalWorker = globalThis.Worker
  const workers = []
  const busyWorkers = new Set()
  let maxActive = 0

  globalThis.Worker = class PoolMockWorker {
    constructor() {
      this.x = null
      this.terminated = false
      workers.push(this)
    }
    postMessage(data) {
      busyWorkers.add(this)
      if (busyWorkers.size > maxActive) maxActive = busyWorkers.size
      setTimeout(() => {
        busyWorkers.delete(this)
        if (this.terminated) return
        try {
          if (data.wasm) this.x = instantiate(new WebAssembly.Module(data.wasm))
          const result = decodeFlacSample(this.x, data.record)
          this.onmessage?.({ data: { seq: data.seq, ok: true, result } })
        } catch (error) {
          this.onmessage?.({ data: { seq: data.seq, ok: false, message: error.message } })
        }
      }, 15)
    }
    terminate() { this.terminated = true }
  }

  try {
    const flac = createFlacStorage(
      async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength),
      { poolSize: 3, idleMs: 30 },
    )
    const results = await Promise.all(encoded.map((e) => flac.decode({ ...e, data: e.data.slice(), frameSizes: e.frameSizes.slice() })))
    assert.equal(workers.length, 3, 'pool must cap workers at poolSize')
    assert.equal(maxActive, 3, 'all 3 workers must run concurrently')
    for (let i = 0; i < samples.length; i++) assert.ok(sameFloatBits(samples[i], results[i]))

    // A failing decode rejects only its own promise and does not break the pool.
    await assert.rejects(flac.decode({ ...encoded[0], frameSizes: new Uint32Array([1]) }), /do not match/)
    const recovered = await flac.decode({ ...encoded[0], data: encoded[0].data.slice(), frameSizes: encoded[0].frameSizes.slice() })
    assert.ok(sameFloatBits(samples[0], recovered))

    // Idle termination reclaims all decode workers after idleMs.
    await new Promise((r) => setTimeout(r, 60))
    assert.ok(workers.every((w) => w.terminated), 'idle decode workers must terminate after idleMs')

    flac.close()
  } finally {
    globalThis.Worker = OriginalWorker
  }
})

test('createAudio reads upcoming samples in parallel, and one that is ready does not wait for a slower one', async () => {
  const { createAudio } = await import('./audio.js')
  const OriginalAudioContext = globalThis.AudioContext
  const OriginalAudioWorkletNode = globalThis.AudioWorkletNode
  const OriginalFetch = globalThis.fetch
  const OriginalDocument = globalThis.document
  const wasmBytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))

  let nodeInstance = null
  const startedOrder = []
  const beganOrder = []
  const resolvers = new Map()
  let inFlightLoads = 0
  let maxInFlightLoads = 0

  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength) })
  globalThis.AudioContext = class FakeContext {
    constructor() {
      this.sampleRate = 48000
      this.state = 'running'
      this.destination = {}
      this.audioWorklet = { addModule: async () => {} }
    }
    addEventListener() {}
    resume() { return Promise.resolve() }
    createGain() { return { connect() {}, disconnect() {} } }
  }
  globalThis.AudioWorkletNode = class FakeWorkletNode {
    constructor(_, name) {
      // The guard of the previews is a node of its own.
      if (name === 'bloodline-engine') nodeInstance = this
      this.port = {
        onmessage: null,
        postMessage: (msg, transfer = []) => {
          // As a real port does: what is handed over is empty from here on.
          structuredClone(null, { transfer })
          if (msg.type === 'begin') {
            beganOrder.push(msg.id)
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'answer', ok: true } }))
          } else if (msg.type === 'write') {
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'answer', ok: true } }))
          }
        },
      }
    }
    connect() {}
    disconnect() {}
  }

  try {
    const sampleIds = [1, 2, 3, 4, 5, 6]
    const plan = new Float64Array(20 + sampleIds.length)
    plan[1] = 120
    plan[11] = sampleIds.length
    plan[14] = 1 // whole plan
    sampleIds.forEach((id, i) => { plan[20 + i] = id })
    const reports = []
    const audio = createAudio({
      store: {
        sample: (id) => {
          startedOrder.push(id)
          inFlightLoads++
          if (inFlightLoads > maxInFlightLoads) maxInFlightLoads = inFlightLoads
          return new Promise((resolve) => {
            resolvers.set(id, (val) => {
              inFlightLoads--
              resolve(val)
            })
          })
        },
      },
      readPlan: () => plan,
      onState: () => {},
      onSound: () => {},
      report: (msg) => reports.push(msg),
      onPreview: () => {},
      onEngineError: (err) => { throw err },
    })

    audio.gesture()
    audio.planChanged()
    await new Promise((r) => setTimeout(r, 20))

    // First sample started immediately alongside bounded parallel prefetches (up to 4).
    assert.equal(startedOrder[0], 1, 'first sample must start immediately')
    assert.ok(startedOrder.length >= 2 && startedOrder.length <= 4, `expected bounded prefetch (got ${startedOrder.length})`)
    assert.ok(maxInFlightLoads <= 4, 'prefetch window must stay bounded')

    // Finish sample 2 before sample 1, both needed now: what is there goes first.
    const mk = () => ({ rate: 48000, channels: [new Float32Array(128), new Float32Array(128)] })
    if (resolvers.has(2)) resolvers.get(2)(mk())
    await new Promise((r) => setTimeout(r, 10))
    assert.deepEqual(beganOrder, [2], 'sample 2 must not wait for sample 1')

    // The remaining samples are read in order.
    for (let i = 1; i <= 6; i++) {
      while (!resolvers.has(i)) await new Promise((r) => setTimeout(r, 5))
      if (i !== 2) resolvers.get(i)(mk())
      await new Promise((r) => setTimeout(r, 10))
    }
    assert.deepEqual(beganOrder, [2, 1, 3, 4, 5, 6], 'the rest must upload in order')
    assert.deepEqual(reports, [])
    assert.ok(nodeInstance)
  } finally {
    globalThis.AudioContext = OriginalAudioContext
    globalThis.AudioWorkletNode = OriginalAudioWorkletNode
    globalThis.fetch = OriginalFetch
    globalThis.document = OriginalDocument
  }
})

test('several songs: each compresses its own audio, and a copy, a backup and a deleted song leave it whole', async () => {
  const env = fakeBrowser()
  env.manualIdle = true
  let s = await env.open()
  const first = musicalPcm(16000)
  const second = musicalPcm(12000, { freq: 330 })
  await s.putSample(1, first)
  await s.saveProject(song('one', [{ id: 1 }]))
  await env.flushIdle(s)
  assert.equal(await s.openProject(song('two', [{ id: 1 }]), new Map([[1, second]])), true)
  await s.copySong(1)
  await env.flushIdle(s)
  assert.ok([...env.stores.samples.values()].every((entry) => entry.format === 'flac'))
  // Going back to a song does not look at its audio again.
  await s.openSong(1)
  assert.equal(env.idleQueue.length, 0)

  await s.openSong(3)
  assert.equal(await s.deleteSong(1), true)
  s = await env.open()
  for (const [id, audio] of [[3, first], [2, second]]) {
    const { samples, missing } = await s.wholeSong(id)
    assert.equal(missing, 0)
    assert.ok(sameFloatBits(samples.get(1), audio))
  }
  // One that cannot be decoded is counted, and the song still comes out.
  const broken = await env.open({ ...env.flac(), decode: async () => { throw Error('damaged') } })
  const { samples, missing } = await broken.wholeSong(3)
  assert.deepEqual([samples.size, missing], [0, 1])
})

test('a part of a packed recording is read without the rest, across blocks and stored pieces', async () => {
  const source = musicalPcm(50000, { bits: 24 })
  const { data, ...head } = compressAndVerify(engineX, source)
  const old = compressAndVerify(engineX, musicalPcm(9000))
  delete old.frameSizes
  const piece = 4000
  const samples = new Map([[1, { ...head, data }], [2, { ...head, bytes: data.length, piece }], [3, old]])
  for (let at = 0; at < data.length; at += piece) samples.set(asKey([2, 'flac', at]), data.slice(at, at + piece))
  const env = fakeBrowser({ project: new Map([['current', song('packed', [{ id: 1 }, { id: 2 }, { id: 3 }])]]), samples })
  env.manualIdle = true
  const s = await env.open()
  for (const id of [1, 2]) {
    assert.deepEqual((await s.sampleInfo(id)).ranged, true)
    for (const [from, count] of [[0, 10], [4090, 12], [20000, 9000], [49990, 100], [50000, 5], [4096, 4096]]) {
      const got = await s.sampleRange(id, from, count)
      got.channels.forEach((channel, side) => assert.deepEqual(channel, source.channels[side].slice(from, from + count)))
    }
  }
  env.readCount = 0
  await s.sampleRange(2, 30000, 100)
  assert.ok(env.readCount <= 1 + Math.ceil(data.length / 12 / piece) + 1, `${env.readCount} reads`)
  // One without a list of its blocks is unpacked whole, as before.
  assert.equal((await s.sampleInfo(3)).ranged, undefined)
  assert.equal((await s.sampleRange(3, 5, 7)).channels[0].length, 7)
  const kept = s.borrow([1])
  assert.equal((await kept.info(1)).ranged, true)
  assert.deepEqual((await kept.range(1, 9, 3)).channels[1], source.channels[1].slice(9, 12))
  kept.done()
  s.close()
})

test('a packed hour takes less than 100 MB in the engine while it plays', async () => {
  const rate = 8000
  const frames = 3600 * rate
  const sound = { rate, channels: [0, 1].map((side) => Float32Array.from({ length: frames }, (_, i) => ((i * (side + 3)) % 251) / 32768)) }
  const record = encodeFlacSample(engineX, sound, { bits: 16, scale: 'pow2' })
  const s = await fakeBrowser({ project: new Map([['current', song('hour', [{ id: 1 }])]]), samples: new Map([[1, record]]) }).open()
  const engine = new Engine(engineModule, rate)
  let now = 0
  const uploads = createUploads({
    load: () => assert.fail('read whole'),
    info: s.sampleInfo,
    readRange: s.sampleRange,
    readers: 2,
    playhead: () => now,
    makeRoom() {},
    async request({ type, id, piece, at, parts, channels, frames: length, pieceFrames }) {
      if (type === 'beginPaged') return { ok: engine.beginPaged(id, channels, length, pieceFrames) }
      if (type === 'writePiece') return { ok: engine.writePiece(id, piece, at, parts) }
      return { ok: type === 'readyPiece' ? engine.readyPiece(id, piece) : engine.dropPiece(id, piece) }
    },
  })
  const plan = Float64Array.from([2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 3600, 1, 0, 0, 1, 0])
  assert.equal(engine.plan(plan), 0)
  uploads.want(new Map([[1, [{ start: 0, offset: 0, dur: 3600, speed: 1 }]]]), (error) => { throw error })
  // Each stretch lies further on than the pieces that are kept.
  for (now = 0; now < 3600; now += 60) {
    uploads.advance(true)
    for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  now = 3000
  uploads.advance(true)
  await new Promise((resolve) => setTimeout(resolve, 100))
  engine.x.bl_play(engine.handle, now)
  engine.render(1000)
  const from = now * rate
  assert.ok(engine.left.slice(500).every((x, i) => Math.abs(x - sound.channels[0][from + 500 + i]) < 1e-6))
  assert.ok(!engine.missed())
  assert.ok(engine.x.memory.buffer.byteLength < 100e6, `${engine.x.memory.buffer.byteLength} bytes`)
  s.close()
})

test('a long recording is packed piece by piece, whatever format its later pieces need, and stays raw when there is no room', async () => {
  const PIECE = 1 << 19
  const frames = 17 * PIECE + 1000
  // Silence first, which every format can hold, and then noise of 24 bits, of which FLAC makes more than one stored piece.
  let seed = 1
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >> 8) / 8388608
  const sound = { rate: 48000, channels: [0, 1].map(() => Float32Array.from({ length: frames }, (_, i) => (i < PIECE ? 0 : noise()))) }
  for (const full of [true, false]) {
    const env = fakeBrowser()
    env.manualIdle = true
    let whole = 0
    const s = await env.open(env.flac({ async compress() { whole++ } }))
    await s.putSample(1, sound)
    await s.saveProject(song('long', [{ id: 1 }]))
    if (full) env.quota = Infinity
    await env.flushIdle(s)
    env.quota = 0
    const [head] = [...env.stores.samples.values()].filter((value) => value.rate)
    assert.equal(whole, 0)
    assert.equal(head.format, full ? undefined : 'flac')
    assert.equal(env.stores.samples.size, full ? 19 : 1 + Math.ceil(head.bytes / head.piece))
    if (!full) assert.ok(head.bytes > head.piece)
    assert.ok(sameFloatBits(await s.sample(1), sound))
    s.close()
  }
})
