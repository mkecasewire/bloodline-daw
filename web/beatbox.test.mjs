// Run after `node tools/build.mjs listen`: node --test web/beatbox.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createBeatbox, hearBeatbox, hitSound } from './beatbox.js'
import { instantiate } from './wasm.js'

const x = await instantiate(new WebAssembly.Module(await readFile(new URL('../dist/listen.wasm', import.meta.url))))
const RATE = 44100

// "Boom ts boom ts": a low tone and a short hiss every quarter of a second.
// The hiss is the same in every run.
function take() {
  const out = new Float32Array(3 * RATE)
  let seed = 1
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  for (let k = 0; k < 10; k++) {
    const from = Math.round((0.1 + k / 4) * RATE)
    for (let i = 0; i < RATE / 5; i++) {
      const t = i / RATE
      out[from + i] = k % 2 ? 0.3 * noise() * Math.exp(-60 * t) : 0.6 * Math.sin(2 * Math.PI * 80 * t) * Math.exp(-20 * t)
    }
  }
  return { rate: RATE, channels: [out] }
}

test('the sounds of the mouth come apart, and silence has none', () => {
  const words = hearBeatbox(x, take())
  assert.ok(Math.abs(words[0] - 120) < 1 && words[2] === 2)
  assert.deepEqual([...words.subarray(3, 5)], [0, 3])
  const rows = words.subarray(5)
  assert.equal(rows.length, 40)
  for (let k = 0; k < 10; k++) {
    assert.ok(Math.abs(rows[4 * k] - 0.1 - k / 4) < 0.005)
    assert.equal(rows[4 * k + 3], k % 2)
  }
  assert.deepEqual([...hearBeatbox(x, { rate: RATE, channels: [new Float32Array(RATE)] })], [0, 0, 0])
  assert.equal(hearBeatbox(x, { rate: 100, channels: [new Float32Array(10)] }).length, 0)
})

test('a group plays only its own hits', () => {
  const audio = take()
  const { channels: [kicks] } = hitSound(audio, hearBeatbox(x, audio), (_, group) => group === 0)
  // Five booms of about 0.24 seconds and their pauses.
  assert.ok(Math.abs(kicks.length / RATE - 5 * 0.36) < 0.05)
  assert.equal(hitSound(audio, hearBeatbox(x, audio), () => false).channels[0].length, 0)
})

test('the page answers once, plays groups while the panel is open and is silent afterwards', async () => {
  const calls = []
  let groupOf = (hit) => hit % 2
  const app = {
    app_beatbox_group: (h, hit) => groupOf(hit),
    memory: x.memory, blood_alloc: x.blood_alloc, blood_free: x.blood_free,
    app_clip_source: (h, clip, ptr, room) => { if (room >= 3) new Float64Array(x.memory.buffer, ptr, 3).set([5, 0, 3]); return 3 },
    app_beatbox_hits: (h, clip, ptr, n) => calls.push([clip, n]),
  }
  let worker
  const start = () => worker = {
    postMessage(data) { this.data = data },
    terminate() { calls.push('ended') },
  }
  const beatbox = createBeatbox({
    ui: () => ({ exports: app, handle: 1n, wake() {} }), read: async (id) => id === 5 ? take() : undefined, report: (text) => calls.push(text),
    preview: () => ({ play: () => calls.push('play') }), select: () => calls.push('select'), start,
  })
  beatbox.hear(1)
  await beatbox.listen(9)
  worker.onmessage({ data: { words: hearBeatbox(x, worker.data) } })
  assert.deepEqual(calls.splice(0), ['ended', [9, 45]])
  beatbox.hear(2)
  assert.deepEqual(calls.splice(0), ['select', 'play'])
  const length = () => beatbox.sample(beatbox.playing()).channels[0].length
  const group = length()
  assert.ok(group > 0)
  // The fourth hit alone, and then the group without the hits that a person moved away.
  const before = beatbox.playing()
  beatbox.hear(-4)
  assert.ok(beatbox.playing() !== before && length() > 0 && length() < group / 3)
  groupOf = (hit) => hit === 3 ? 1 : 0
  beatbox.hear(2)
  assert.ok(length() > 0 && length() < group / 3)
  calls.length = 0
  beatbox.listen(0)
  assert.deepEqual(calls.splice(0), ['select'])
  assert.equal(beatbox.playing(), 0)
  await beatbox.listen(9)
  worker.onmessage({ data: { error: 'broken' } })
  assert.deepEqual(calls.splice(0), ['ended', [9, 0], 'broken'])
})
