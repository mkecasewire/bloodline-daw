import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { connectBeats, withClicks } from './beats.js'
import { findBeats, hearBeats, hearPart, likelyBeats, straightenClip } from './beats-worker.js'
import { instantiate } from './wasm.js'

const load = async (name) => instantiate(await WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const x = await load('beats')
const engine = await load('engine')
const rate = 44100

function search(audio, ...hints) {
  const job = hearBeats(x, audio)
  try {
    return hints.map((words) => findBeats(x, job, words)).at(-1)
  } finally {
    x.beats_close(job)
  }
}

// Clicks at these seconds, the first of every four an octave higher and louder.
function clicks(times, seconds) {
  const out = new Float32Array(Math.round(seconds * rate))
  times.forEach((time, k) => {
    const from = Math.round(time * rate)
    for (let i = 0; i < 0.03 * rate && from + i < out.length; i++) {
      out[from + i] += (k % 4 ? 0.5 : 0.9) * Math.exp(-i / (0.004 * rate)) * Math.sin(2 * Math.PI * (k % 4 ? 1000 : 2000) * i / rate)
    }
  })
  return out
}

// Where each click begins: the first sample over a tenth of the peak after 0.1 s of less.
function starts(data) {
  const found = []
  let last = -rate
  data.forEach((v, i) => {
    if (Math.abs(v) < 0.1) return
    if (i - last > 0.1 * rate) found.push(i / rate)
    last = i
  })
  return found
}

// 120 to 127.2 beats a minute over a minute: 6% faster at the end.
function faster() {
  const times = []
  for (let t = 0.7; t < 59.5; t += 60 / (120 * (1 + 0.06 * t / 60))) times.push(t)
  return times
}

test('a click track that speeds up by 6% is straight to within 5 ms afterwards', () => {
  const times = faster()
  // The clip plays from 1 s into a longer recording.
  const data = new Float32Array(61.5 * rate)
  data.set(clicks(times, 60), rate)
  const clip = { rate, channels: [data], offset: 1, dur: 60 }
  const words = search({ rate, channels: [data.subarray(rate, 61 * rate)] }, [4, 0])
  assert.equal(words[0], 4)
  // One more before the first click and one after the last go on in the silence.
  assert.ok(Math.abs(words[1] - times.length) <= 2, `${words[1]} of ${times.length} beats`)
  for (const bpm of [123, 100]) {
    const result = straightenClip(x, engine, { ...clip, settings: { bpm, beats: Array.from(words) } })
    assert.equal(result.channels.length, 1)
    const made = starts(result.channels[0])
    assert.equal(made.length, times.length)
    // Against the grid that fits best, over all of the clicks.
    const late = made.map((t, i) => t - i * 60 / bpm)
    const middle = (Math.max(...late) + Math.min(...late)) / 2
    const worst = Math.max(...late.map((t) => Math.abs(t - middle)))
    assert.ok(worst < 0.005, `${(worst * 1000).toFixed(2)} ms at ${bpm}`)
  }
})

test('music without a beat has none, and the map refuses nonsense', () => {
  const chord = Float32Array.from({ length: 12 * rate }, (_, i) =>
    0.2 * (Math.sin(2 * Math.PI * 220 * i / rate) + Math.sin(2 * Math.PI * 277.2 * i / rate)) * Math.min(1, i / rate))
  const words = search({ rate, channels: [chord, chord] }, [0, 0])
  assert.equal(words[1], 0)
  const clip = { rate, channels: [chord], offset: 0, dur: 12 }
  for (const beats of [Array.from(words), [4, 2, 1], [4, 2, 1, 2, 0, 1, 2, NaN]]) {
    assert.throws(() => straightenClip(x, engine, { ...clip, settings: { bpm: 120, beats } }), /cannot be made even/)
  }
  assert.throws(() => hearBeats(x, { rate: 100, channels: [chord] }), /cannot be searched/)
})

test('a second search takes the beats that a person set, and nonsense is refused', () => {
  // Every other click is louder, so both 75 and 150 beats a minute fit.
  const times = Array.from({ length: 50 }, (_, k) => 0.5 + 0.4 * k)
  const audio = { rate, channels: [clicks(times, 21)] }
  const slow = search(audio, [0, 0], [0, 0.8, 0.9, 1.7])
  assert.ok(Math.abs((slow[3] - slow[2]) - 0.8) < 0.02, `${slow[3] - slow[2]} s`)
  const fast = search(audio, [0, 0.8, 0.9, 1.7], [0, 0.4])
  assert.ok(Math.abs((fast[3] - fast[2]) - 0.4) < 0.02, `${fast[3] - fast[2]} s`)
  assert.throws(() => search(audio, [0]), /do not fit/)
  assert.throws(() => search(audio, [0, 0, 3, 2]), /could not be found/)
})

test('clicks lie on the beats, louder than nothing and never above the recording', () => {
  const quiet = new Float32Array(4 * rate).fill(0.2)
  const heard = withClicks({ rate, channels: [quiet, quiet] }, [0.5, 1, 1.5, 0, 2, 1], 1)
  assert.equal(heard.channels.length, 2)
  assert.equal(heard.channels[1].length, 3 * rate)
  const without = heard.channels[0].map((v) => v - 0.1)
  const at = [...without.keys()].filter((i) => Math.abs(without[i]) > 0.005)
  assert.ok(Math.abs(at[0] / rate - 0.5) < 0.002)
  assert.ok(at.some((i) => Math.abs(i / rate - 1) < 0.002) && !at.some((i) => i / rate > 0.6 && i / rate < 0.99))
  assert.ok(heard.channels[0].every((v) => Math.abs(v) <= 0.2 + 1e-6))
  assert.equal(quiet[0], Math.fround(0.2))
})

test('clicks go on to the end of a long recording', () => {
  const long = withClicks({ rate: 8000, channels: [new Float32Array(8000 * 400)] }, [390, 1], 1)
  assert.equal(long.channels[0].length, 8000 * 399)
  assert.ok(long.channels[0].subarray(8000 * 388).some((v) => Math.abs(v) > 0.01))
})

test('one worker serves all searches of a clip, only the last answer counts, and closing ends it', async () => {
  const memory = new WebAssembly.Memory({ initial: 4 })
  let top = 1024
  const told = []
  const heard = []
  const words = (ptr, n, list) => {
    if (n >= list.length) new Float64Array(memory.buffer, ptr, list.length).set(list)
    return list.length
  }
  const app = {
    memory,
    blood_alloc: (n) => (top += Math.ceil(n / 8) * 8 + 8) - Math.ceil(n / 8) * 8 - 8,
    blood_free() {},
    app_clip_source: (h, clip, ptr, n) => words(ptr, n, [7, 0.5, 1, 0, 0, 1, 0.5, 0, 1.5, 2]),
    app_beats_hints: (h, ptr, n) => words(ptr, n, [0, 0]),
    app_beats_clicks: (h, ptr, n) => words(ptr, n, [0.2, 1]),
    app_beats: (h, clip, progress, ptr, n) => { told.push([clip, progress, ...new Float64Array(memory.buffer, ptr, n)]); return 1 },
    app_beats_heard: (h, seconds) => heard.push(seconds),
  }
  const workers = []
  const start = () => {
    const worker = { sent: [], postMessage(m) { this.sent.push(m) }, terminate() { this.ended = true } }
    workers.push(worker)
    return worker
  }
  const played = []
  const preview = { select: (id) => played.push(id), play: () => played.push('play'), stop: () => played.push('stop') }
  const beats = connectBeats({
    ui: () => ({ exports: app, handle: 1n, wake() {} }), store: { sample: async () => ({ rate: 1000, channels: [new Float32Array(2000).fill(0.1)] }) },
    jobs: { register() {} }, report: assert.fail, preview: () => preview, select: () => played.push('select'), start,
  })
  await beats.find(5)
  const [worker] = workers
  assert.equal(worker.sent[0].channels[0].length, 1000)
  assert.ok(worker.sent[0].channels[0].every((v) => v === Math.fround(0.1)), 'the search hears the recording without the level line')
  worker.onmessage({ data: { words: [4, 0], turn: worker.sent[1].turn } })
  await beats.adapt(5)
  await beats.adapt(5)
  assert.equal(workers.length, 1)
  worker.onmessage({ data: { words: [4, 1], turn: worker.sent[2].turn } })
  worker.onmessage({ data: { words: [4, 2], turn: worker.sent[3].turn } })
  assert.deepEqual(told, [[5, 1, 4, 0], [5, 1, 4, 2]])

  await beats.hear(0.1)
  const id = beats.playing()
  assert.equal(beats.sample(id).channels[0].length, 900)
  const heardAt = (k) => Math.max(...beats.sample(id).channels[0].slice(k, k + 50))
  assert.ok(heardAt(850) > 3 * heardAt(0), 'clicks are heard with the level line')
  assert.ok(beats.onPreview(id, 0.3, true) && !beats.onPreview(3, 0.3, true) && !beats.onPreview(-3, 0, true))
  assert.deepEqual(heard, [0.4])
  beats.adapt(-1)
  assert.ok(worker.ended && beats.playing() === 0)
  assert.deepEqual(played, [id, 'play', 'stop', 'select'])
  await beats.find(5)
  assert.equal(workers.length, 2)
  // Known beats need no search, but the clip can be heard with them.
  beats.adapt(-1)
  await beats.find(-5)
  assert.equal(workers.length, 2)
  await beats.hear(0)
  assert.ok(beats.playing() !== 0)
})

test('a groove moves the hits of a recording and keeps its length', () => {
  const times = Array.from({ length: 16 }, (_, k) => 0.25 * k)
  const map = [0, 0]
  // Every second eighth 20 ms late.
  for (let k = 1; k < 16; k++) map.push(times[k], times[k] + (k % 2 ? 0.02 : 0))
  map.push(4, 4)
  const audio = clicks(times, 4)
  const result = straightenClip(x, engine, { settings: { map }, rate, channels: [audio], offset: 0, dur: 4 })
  assert.equal(result.channels[0].length, audio.length)
  const [before, after] = [starts(audio), starts(result.channels[0])]
  assert.equal(after.length, before.length)
  after.forEach((time, k) => assert.ok(Math.abs(time - before[k] - (k % 2 ? 0.02 : 0)) < 0.003, `hit ${k}: ${time - before[k]}`))
})

test('the parts of a song give every likely tempo, one after the other', () => {
  const job = x.beats_parts_open(rate)
  const beat = 60 / 110
  const at = (places) => Float32Array.from(clicks(Array.from({ length: 11 }, (_, bar) => places.map((place) => 0.5 + (4 * bar + place) * beat)).flat(), 25))
  try {
    hearPart(x, job, { part: 'hits', channels: [at([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])] })
    hearPart(x, job, { part: 'snare', channels: [at([1, 3]), at([1, 3])] })
    const words = likelyBeats(x, job)
    assert.ok(Math.abs(words[3] - words[2] - beat) < 0.001)
    assert.ok(words.length > 2 + 2 * words[1] + 2)
    assert.throws(() => hearPart(x, job, { part: 'bass', channels: [at([0])] }))
  } finally {
    assert.ok(x.beats_parts_close(job))
  }
  assert.equal(x.beats_parts_open(1), 0n)
})
