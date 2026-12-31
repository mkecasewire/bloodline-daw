import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beatLevels, createTwoSongs, takeApart } from './two-songs.js'

const RATE = 8000
const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

test('the loudness of each beat counts from the first bar', () => {
  // A quarter second before the first bar, then beats of half a second, every other one silent.
  const side = Float32Array.from({ length: RATE * 2.25 }, (_, i) => (i < RATE / 4 || (i - RATE / 4) % RATE < RATE / 2 ? 0.5 : 0))
  const levels = beatLevels({ rate: RATE, channels: [side, side] }, { bpm: 120, first: 0.25 })
  assert.deepEqual(levels.map((v) => Math.round(v * 100) / 100), [0.5, 0, 0.5, 0])
})

test('the beats before the first bar are told, of which the earliest may be cut off', () => {
  const side = Float32Array.from({ length: RATE * 3 }, (_, i) => (i < RATE / 4 ? 0.5 : i < 0.75 * RATE ? 0.25 : 0))
  const levels = beatLevels({ rate: RATE, channels: [side] }, { bpm: 120, first: 0.75 }, true)
  assert.deepEqual(levels.map((v) => Math.round(v * 100) / 100), [0.5, 0.25])
})

test('a song whose clip or file says its tempo has just that tempo', async () => {
  const sound = { rate: RATE, channels: [Float32Array.from({ length: RATE * 8.5 }, (_, i) => (i % 4286 < 80 ? 0.8 : 0))] }
  const asked = []
  const { heard } = await takeApart(sound, [2], {
    tempo: 112, key: async () => ({ key: null }), split: async () => [sound, sound, sound, sound],
    // None is found at that tempo, and else eight that are half as fast and not quite even.
    beats: async (_, __, tempo) => { asked.push(tempo); return tempo ? [4, 0] : [4, 8, ...Array.from({ length: 8 }, (_, i) => i * 1.08), ...Array.from({ length: 8 }, (_, i) => i % 4)] },
  })
  assert.deepEqual([heard.bpm, asked], [112, [112, undefined]])
})

test('a song is told with its beats, its key and the parts that are wanted', async () => {
  const click = Float32Array.from({ length: RATE * 8 }, (_, i) => (i % (RATE / 2) < 80 ? 0.8 : 0))
  const part = (level) => ({ rate: RATE, channels: [new Float32Array(RATE * 8).fill(level)] })
  const { parts, heard } = await takeApart({ rate: RATE, channels: [click] }, [2], {
    // Sixteen beats of 4/4, half a second apart, from 0 on.
    beats: async () => [4, 16, ...Array.from({ length: 16 }, (_, i) => i / 2), ...Array.from({ length: 16 }, (_, i) => i % 4)], key: async () => ({ key: [9, 1, 0.9] }), split: async () => [part(0.1), part(0.2), part(0.3), part(0.4)],
  })
  assert.equal(parts.length, 1)
  assert.equal(heard.bpm, 120)
  assert.deepEqual([heard.beats, heard.tonic, heard.minor], [4, 9, true])
  assert.ok(heard.levels[0].every((v) => Math.abs(v - 0.3) < 1e-6))
})

/** The page around the panel, with a wasm app that writes down what it hears. */
function page({ apart, taken = true }) {
  const memory = new WebAssembly.Memory({ initial: 4 })
  let top = 1024
  const told = []
  const text = (ptr, n) => new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, n))
  const request = new TextEncoder().encode('{"clips":[7,0],"files":[0,1],"tempos":[112,0]}')
  const x = {
    memory,
    blood_alloc: (n) => { const at = top; top += Math.ceil(n / 16) * 16; return at },
    blood_free: () => {},
    app_two_songs_file: (_, side, number, ptr, n) => { told.push(['file', side, number, text(ptr, n)]); return 1 },
    app_two_songs_request: (_, ptr, n) => { if (n >= request.length) new Uint8Array(memory.buffer, ptr, n).set(request); return request.length },
    app_clip_source: (_, clip, ptr, n) => { if (n >= 3) new Float64Array(memory.buffer, ptr, n).set([5, 1, 2]); return 3 },
    app_two_songs: (_, progress, ids, count, ptr, n) => { told.push([progress, [...new Uint32Array(memory.buffer, ids, count)], text(ptr, n)]); return progress < 1 || taken ? 1 : 0 },
  }
  const held = new Set()
  const reports = []
  const run = createTwoSongs({
    ui: () => ({ exports: x, handle: 1n, wake() {} }), report: (message) => reports.push(message), apart,
    store: { sample: async () => ({ rate: RATE, channels: [new Float32Array(RATE * 4)] }) },
    strays: { async add(samples, name, sample) { const id = held.size + 1; held.add(id); samples.set(id, sample); return id }, drop(samples) { for (const id of samples.keys()) held.delete(id) } },
    pick: async () => ({ name: 'Chords 90 BPM.wav' }), decode: async (file) => ({ rate: RATE, channels: [new Float32Array(RATE)], file }),
  })
  return { run, told, held, reports }
}

test('a clip gives the voice and a file the music, and closing gives all recordings back', async () => {
  const asked = []
  const { run, told, held, reports } = page({ apart: async (sound, wanted, { tempo }) => {
    asked.push([sound.channels[0].length, wanted, tempo])
    return { parts: wanted.map(() => sound), heard: { bpm: 100 } }
  } })
  await run(2)
  assert.deepEqual(told.pop(), ['file', 1, 1, 'Chords 90 BPM'])
  await run(3)
  assert.deepEqual(asked, [[RATE * 2, [2], 112], [RATE, [0, 1, 3], 90]])
  assert.deepEqual(told.at(-1), [1, [1, 2, 3, 4], '{"voice":{"bpm":100},"music":{"bpm":100}}'])
  assert.equal(held.size, 4)
  await run(0)
  assert.equal(held.size, 0)
  assert.deepEqual(reports, [])
})

test('a song that cannot be used is told, and one that was stopped says nothing', async () => {
  const bad = page({ taken: false, apart: async (sound, wanted) => ({ parts: wanted.map(() => sound), heard: {} }) })
  await bad.run(2)
  await bad.run(3)
  assert.equal(bad.told.at(-1)[0], -1)
  assert.equal(bad.held.size, 0)
  assert.match(bad.reports[0], /No voice/)
  const slow = page({ apart: () => wait().then(() => ({ parts: [], heard: {} })) })
  await slow.run(2)
  const work = slow.run(3)
  await slow.run(0)
  await work
  assert.deepEqual([slow.reports, slow.told.length], [[], 1])
})
