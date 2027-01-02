// Run after `node tools/build.mjs`: node --test web/master.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { active } from './thread-worker.mjs'
import { bassDb, createFinish, fairGains, finishedFile, finishMix, longest, realGains } from './master.js'
import { readTags } from './tags.js'
import { alloc, chunks, instantiate, lend, pull } from './wasm.js'
import { encodeWav } from './wav.js'

afterEach(() => {
  const count = active.size
  for (const worker of active) worker.terminate()
  assert.equal(count, 0, 'The worker must be released after each job')
})

// Node 20 has no navigator.
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })

const RATE = 48000
const SECONDS = 3
const STREAMING = 0
const KEEP = 3

/** One track with one clip of sample 1, as `app_plan` writes it. */
function plan() {
  const words = new Float64Array(20 + 6 + 9 + 1)
  words.set([2, 120, 4, 0, 0, 0, 4, 1, 1, 0, 0, 0, 0, 1, 1, 1])
  words.set([1, 1, 0, 1, 0, 1], 20)
  words.set([0, 1, 0, 0, SECONDS, 1, 0, 0, 1], 26)
  return words
}

/** Two tones that swell twice a second, a little different on each side. */
function song(gain) {
  const side = (hz) => Float32Array.from({ length: SECONDS * RATE }, (_, i) => {
    const t = (2 * Math.PI * i) / RATE
    return gain * (0.6 + 0.4 * Math.sin(2 * t)) * (0.5 * Math.sin(90 * t) + 0.4 * Math.sin(hz * t))
  })
  return { rate: RATE, channels: [side(700), side(900)] }
}

const job = (gain, target = STREAMING) => ({ plan: plan(), rate: RATE, target, amount: 1, sample: async () => song(gain) })

globalThis.fetch = async (url) => new Response(readFileSync(new URL('../dist/' + url.href.split('/').pop(), import.meta.url)))
const master = await WebAssembly.compile(readFileSync(new URL('../dist/master.wasm', import.meta.url)))
const engine = await WebAssembly.compile(readFileSync(new URL('../dist/engine.wasm', import.meta.url)))

/** The file without what follows its audio, such as the details. */
const bare = (file) => file.subarray(0, 44 + file.readUInt32LE(40))

/** Loudness and true peak of a WAV file's samples, by the meter of the engine. */
function measure(bytes) {
  const x = instantiate(engine)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const handle = x.bl_open(view.getUint32(24, true))
  x.bl_measure(handle, 1)
  const sample = (at) => (view.getUint16(at, true) | (view.getInt8(at + 2) << 16)) / 0x800000
  const frames = (bytes.length - 44) / 6
  for (let from = 0; from < frames; from += 4096) {
    const sides = [0, 3].map((side) => Float32Array.from({ length: Math.min(4096, frames - from) }, (_, i) => sample(44 + (from + i) * 6 + side)))
    assert.ok(lend(x, sides, (...slices) => x.bl_measure_audio(handle, ...slices)))
  }
  const values = pull(x, Float32Array, (ptr, length) => x.bl_measured(handle, ptr, length))
  return { frames, lufs: values[4], dbtp: values[8] }
}

test('a quiet song reaches the streaming goal, and the file has the loudness that is shown', async () => {
  const steps = []
  const { before, after, report, missing } = await finishMix(job(0.1), { onProgress: (step, part) => steps.push(step - 1 + part) })
  assert.equal(missing, 0)
  assert.ok(steps[0] < 0.2 && steps.includes(1) && steps.every((x, i) => x >= (steps[i - 1] ?? 0) && x <= 2))
  // The song itself comes back unchanged.
  assert.ok(song(0.1).channels.every((side, i) => side.every((x, k) => Math.abs(x - before[i][k]) < 0.002)))
  assert.ok(report[0] < -24)
  assert.equal(report[9], 1)
  const file = bare(Buffer.concat((await finishedFile(engine, after, RATE, { format: 'wav', title: 'Song' })).parts))
  // Its audio is what it was before there were other formats.
  const blocks = Array.from(chunks(after), ({ parts }) => parts)
  const old = Buffer.concat(await encodeWav({ blocks, frames: after[0].length, peak: 1 }, RATE))
  assert.ok(file.subarray(44).equals(old.subarray(44)))
  const { frames, lufs, dbtp } = measure(file)
  assert.equal(frames, before[0].length)
  assert.ok(Math.abs(lufs + 14) < 0.5 && Math.abs(lufs - report[3]) < 0.05)
  assert.ok(dbtp <= -0.95 && Math.abs(dbtp - report[4]) < 0.05)
})

test('the finished song can have 16 bits, with dither', async () => {
  const quiet = [0, 1].map(() => new Float32Array(4800).fill(0.3 / 32767))
  const file = bare(Buffer.concat((await finishedFile(engine, quiet, RATE, { format: 'wav', bits: 16 })).parts))
  assert.deepEqual([file.readUInt16LE(34), file.length], [16, 44 + 4800 * 4])
  // Without dither all of it would be silence.
  assert.ok(new Set(new Int16Array(file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length))).size > 1)
})

test('silence and missing audio come through as silence and say so', async () => {
  const quiet = await finishMix(job(0))
  assert.ok(quiet.after.every((side) => side.every((x) => x === 0)))
  assert.deepEqual([quiet.report[1], quiet.report[9]], [-120, 0])
  const gone = await finishMix({ ...job(1), sample: async () => undefined })
  assert.equal(gone.missing, 1)
  assert.equal(gone.report[1], -120)
})

test('stopping ends the worker at once, while mixing and while working', async () => {
  for (const step of [1, 2]) {
    const stop = new AbortController()
    const work = finishMix(job(0.5), { signal: stop.signal, onProgress: (now) => now === step && stop.abort() })
    await assert.rejects(work, { name: 'AbortError' })
    assert.equal(active.size, 0)
  }
})

/** The page's side of the panel, without a page. */
function panel(gain, settings = { format: 'wav' }, more = {}) {
  const sent = []
  const saved = []
  let done
  const finish = createFinish({
    context: () => ({ sampleRate: RATE }),
    sample: async () => song(gain),
    readPlan: plan,
    send(state, values, text) {
      sent.push([state, [...values], text])
      if (state === 0 || state === 3) done()
    },
    position: () => 0,
    name: () => 'Song',
    settings: () => settings,
    picture: () => null,
    loadEngine: async () => readFileSync(new URL('../dist/engine.wasm', import.meta.url)),
    status() {},
    report: assert.fail,
    download: (blob, name) => saved.push([blob, name]),
    ...more,
  })
  return { finish, sent, saved, ended: () => new Promise((resolve) => (done = resolve)) }
}

test('a second start replaces the first, only its result arrives, and it can be saved until it is given up', async () => {
  const { finish, sent, saved, ended } = panel(0.1)
  const end = ended()
  finish.perform(148, 100)
  finish.perform(148, KEEP * 1000 + 100)
  await end
  const results = sent.filter(([state]) => state === 3)
  assert.equal(results.length, 1)
  const [before, after] = [results[0][1][0], results[0][1][3]]
  assert.ok(Math.abs(after - before) < 0.5, 'the second start asked to keep the level')
  await finish.perform(150, 1)
  assert.deepEqual(saved.map(([, name]) => name), ['Song (finished).wav'])
  assert.ok(Math.abs(measure(bare(Buffer.from(await saved[0][0].arrayBuffer()))).lufs - after) < 0.05)
  finish.perform(150, 0)
  await finish.perform(150, 1)
  assert.equal(saved.length, 1)
})

test('an MP3 of the finished song has the loudness that was chosen, and the details', async (t) => {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return t.skip('ffmpeg is not installed')
  let heard
  const decode = async (blob) => {
    const input = Buffer.from(await blob.arrayBuffer())
    const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'f32le', '-'], { input, maxBuffer: 1 << 26 })
    const both = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length))
    return (heard = [0, 1].map((side) => both.filter((_, i) => i % 2 === side)))
  }
  const { finish, sent, saved, ended } = panel(0.1, { format: 'mp3', bitrate: 192000, title: 'Night', artist: 'Ada' }, { decode })
  const end = ended()
  finish.perform(148, 100)
  await end
  await finish.perform(150, 1)
  const [[blob, name]] = saved
  assert.equal(name, 'Song (finished).mp3')
  const blocks = Array.from(chunks(heard), ({ parts }) => parts)
  const { frames, lufs } = measure(Buffer.concat(await encodeWav({ blocks, frames: heard[0].length, peak: 1 }, RATE)))
  assert.equal(frames, SECONDS * RATE)
  assert.ok(Math.abs(lufs + 14) < 0.5, `${lufs} LUFS`)
  const { title, artist } = await readTags(blob)
  assert.deepEqual([title, artist], ['Night', 'Ada'])
  const [state, , text] = sent.at(-1)
  assert.equal(state, 4)
  assert.match(text, /^Saved as MP3: −1[34]\.\d LUFS, peaks up to −\d\.\d dBTP\./)
})

test('a compressed file with peaks over the limit says so, and one that cannot be read back too', async () => {
  // As if the encoder had made it three times as loud.
  const loud = song(1.5).channels
  for (const [decode, over, words] of [[async () => loud, 1, /peaks over 0 dBTP\.\nThat is over the limit of −1\.0 dBTP/], [async () => { throw Error('no') }, 0, /cannot read it back/]]) {
    const { finish, sent, saved, ended } = panel(0.1, { format: 'mp3', bitrate: 128000 }, { decode })
    const end = ended()
    finish.perform(148, 100)
    await end
    await finish.perform(150, 1)
    assert.equal(saved.length, 1)
    assert.deepEqual(sent.at(-1).slice(0, 2), [4, [over]])
    assert.match(sent.at(-1)[2], words)
  }
})

test('a song that does not fit in memory is refused before anything starts', async () => {
  assert.equal(Math.floor(longest(48000, 8) / 60), 31)
  assert.ok(longest(48000, 2) < longest(48000, 4) && longest(8000, 64) <= 130_000_000 / 8000)
  const { finish, sent, ended } = panel(1)
  navigator.deviceMemory = 1e-6
  try {
    const end = ended()
    finish.perform(148, 100)
    await end
  } finally {
    delete navigator.deviceMemory
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0][0], 0)
  assert.match(sent[0][2], /more memory/)
})

test('both versions are compared at the same loudness and stay under full level', () => {
  const report = (peakBefore, before, peakAfter, after) => [before, peakBefore, before, after, peakAfter, after, 0, 0, 0, 1]
  for (const values of [report(-20, -34, -1, -14), report(3, -8, -1, -14), report(3, -20, -1, -14)]) {
    const [a, b] = fairGains(values).map((gain) => 20 * Math.log10(gain))
    assert.ok(Math.abs(values[2] + a - (values[5] + b)) < 0.2)
    assert.ok(a <= 0 && b <= 0 && values[1] + a <= 1e-9 && values[4] + b <= 1e-9)
  }
})

test('real loudness and bass use the file gain of each mix independently', () => {
  const report = [-8, 6, -8, -14, -1, -14, -14, -1, 0, 1]
  const [before, after] = realGains(report).map((gain) => 20 * Math.log10(gain))
  assert.ok(Math.abs(report[2] + before - (report[5] + after)) < 1e-9)
  assert.equal(after, 0)
  const signal = [Float32Array.of(1, 1), Float32Array.of(1, 1)]
  assert.ok(Math.abs(bassDb(signal, 48000, 10 ** (6 / 20)) - bassDb(signal, 48000) + 6) < 1e-9)
  assert.equal(bassDb([new Float32Array(2)], 48000, 2), -70)
})

test('real loudness keeps the files as they are, and switching does not start the sound again', () => {
  const report = [-24, -8, -24, -14, -1.2, -14, -14, -1, 0, 1]
  const fair = fairGains(report)
  const real = realGains(report)
  assert.ok(Math.abs(20 * Math.log10(fair[0]) - 20 * Math.log10(fair[1]) - (report[5] - report[2])) < 0.2)
  assert.deepEqual(real, [1, 1])
  const starts = []
  const gains = []
  class FakeGain {
    constructor() {
      this.gain = { value: 0, setTargetAtTime: (value) => { this.gain.value = value; gains.push(value) } }
    }
    connect() { return this }
    disconnect() {}
  }
  class FakeSource {
    connect() { return this }
    start() { starts.push(1) }
    stop() {}
  }
  const context = {
    currentTime: 0,
    sampleRate: RATE,
    destination: {},
    createBuffer: (channels, frames, rate) => ({
      duration: frames / rate,
      copyToChannel() {},
      numberOfChannels: channels,
    }),
  }
  globalThis.AudioBufferSourceNode = FakeSource
  globalThis.GainNode = FakeGain
  const { finish, sent, ended } = panel(0.1, { format: 'wav' }, { context: () => context })
  const end = ended()
  finish.perform(148, 100)
  return end.then(() => {
    assert.equal(sent.find(([state]) => state === 3)[1].length, 12)
    finish.perform(149, 1)
    finish.perform(149, 2)
    finish.perform(149, 4)
    assert.equal(starts.length, 2)
    finish.perform(149, 0)
  })
})

test('master.wasm refuses bad numbers and goes on working', () => {
  const x = instantiate(master)
  for (const [rate, frames] of [[NaN, 100], [0, 100], [1e9, 100], [48000, 0], [48000, 2 ** 32 - 1]]) assert.equal(x.master_open(rate, frames), 0n)
  for (const bad of [0n, 1n, 2n ** 53n]) {
    assert.equal(x.master_run(bad, 0, 1), 0)
    assert.equal(x.master_report(bad, 0, 0), 0)
    assert.equal(x.master_read(bad, 0, 0, 0, 0, 0), 0)
    assert.equal(x.master_close(bad), 0)
  }
  const handle = x.master_open(48000, 4)
  const feed = (left, right) => lend(x, [Float32Array.from(left), Float32Array.from(right)], (...slices) => x.master_feed(handle, ...slices))
  assert.equal(feed([0, NaN], [0, 0]), 0)
  assert.equal(feed([0], [0, 0]), 0)
  assert.equal(feed([0, 0, 0, 0, 0], [0, 0, 0, 0, 0]), 0)
  assert.equal(x.master_run(handle, 0, 1), 0, 'not complete')
  assert.equal(feed([0.1, 0.2, 0.3, 0.4], [0, 0, 0, 0]), 1)
  for (const [target, amount] of [[4, 1], [0, NaN], [0, -1], [0, 2]]) assert.equal(x.master_run(handle, target, amount), 0)
  assert.equal(x.master_run(handle, 0, 1), 1)
  assert.equal(x.master_run(handle, 0, 1), 0, 'only once')
  const ptr = alloc(x, 64)
  assert.equal(x.master_read(handle, 4, ptr, 4, ptr + 16, 4), 0)
  assert.equal(x.master_read(handle, 2, ptr, 4, ptr + 16, 4), 2)
  assert.equal(x.master_close(handle), 1)
  assert.equal(x.master_close(handle), 0)
})
