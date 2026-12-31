// Run after `node tools/build.mjs process`: node --test web/swell-before.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createStrays } from './strays.js'
import { createSwells, makeSwell } from './swell-before.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/process.wasm', import.meta.url))))
const rate = 48000
const word = Float32Array.from({ length: rate / 2 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 330 * (i + 0.5) / rate))
const loud = (data) => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)

test('a swell grows towards its end, as loud there as the clip, and is no longer than asked', () => {
  const given = word.slice()
  const swell = makeSwell(x, { rate, channels: [given], seconds: 2, room: 11, high: 5000 })
  assert.deepEqual(given, word)
  const n = swell[0].length
  assert.ok(n <= 2 * rate && n > 1.99 * rate)
  for (const data of swell) {
    const quarters = [0, 1, 2, 3].map((i) => loud(data.subarray(i * n / 4, (i + 1) * n / 4)))
    for (const i of [1, 2, 3]) assert.ok(quarters[i] > 1.5 * quarters[i - 1], quarters.join())
  }
  const most = Math.max(...swell.map((data) => data.reduce((high, v) => Math.max(high, Math.abs(v)), 0)))
  assert.ok(Math.abs(most - 0.5) < 0.001)
})

test('silence is refused in words', () => {
  assert.throws(() => makeSwell(x, { rate, channels: [new Float32Array(100)], seconds: 1, room: 8, high: 0 }), /is silent/)
})

/** The page with an open panel for one clip. `made()` ends once the app has the recording. */
function page(t) {
  const request = new TextEncoder().encode(JSON.stringify({ room: 11, high: 0, clips: [{ id: 1, name: 'Swell before word', take: 1, seconds: 1 }] }))
  const app = { shown: new Set(), used: new Set(), stored: [], held: new Set() }
  let next = 10
  let arrived
  const exports = {
    ...x,
    app_swell_request: (_, ptr, n) => {
      if (n >= request.length) new Uint8Array(x.memory.buffer, ptr, request.length).set(request)
      return request.length
    },
    app_clip_source: (_, id, ptr, n) => {
      if (n >= 2) new Float64Array(x.memory.buffer, ptr, 2).set([5, 0])
      return 2
    },
    app_swell: (_, progress) => {
      if (progress === 1) arrived()
      return progress >= 0
    },
  }
  const store = {
    sample: async () => ({ rate, channels: [word] }),
    hold: (id) => app.held.add(id),
    letGo: (id) => app.held.delete(id),
    putSample: (id) => app.stored.push(id),
  }
  const strays = createStrays({
    store, changed() {},
    cancel: (id) => !app.used.has(id) && app.shown.delete(id),
    async importSample(name, sample, begun) {
      begun(next)
      app.shown.add(next)
      return next++
    },
  })
  globalThis.Worker = class {
    postMessage(parts) { queueMicrotask(() => this.onmessage({ data: { made: parts.map((part) => ({ rate, channels: part.channels })) } })) }
    terminate() {}
  }
  t.after(() => { delete globalThis.Worker })
  const swells = createSwells({ ui: () => ({ exports, handle: 1, wake() {} }), store, strays, report: assert.fail })
  const made = () => new Promise((resolve) => { arrived = resolve; swells.start() })
  return { ...app, strays, swells, made }
}

test('a swell that is only heard is no part of the song, and one that was added is', async (t) => {
  const { shown, used, stored, held, strays, swells, made } = page(t)
  await made()
  assert.deepEqual([[...shown], [...strays.ids], [...held], stored], [[10], [10], [10], []])
  await made()
  assert.deepEqual([[...shown], [...strays.ids], stored], [[11], [11], []])
  used.add(11)
  swells.stop()
  assert.deepEqual([[...shown], [...strays.ids], [...held], stored], [[11], [], [], [11]])
  await made()
  swells.stop()
  assert.deepEqual([[...shown], [...strays.ids], [...held], stored], [[11], [], [], [11]])
})
