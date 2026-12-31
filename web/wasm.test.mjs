// Run after `node tools/build.mjs engine`: node --test web/ tools/
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { convert, needsConversion, planSender } from './audio.js'
import { Engine } from './engine.js'
import { savedSampleIds } from './store.js'
import { breathe, CHUNK, chunks, demoLoop, drainEffects, instantiate, lend, mixPlan, planActiveAt, planLanesEnd, planSamples, planSeconds, pull, rest, samplesSoon, warp } from './wasm.js'
import { encodeWav, monoFiles, renderMix } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))

const track = (id) => [id, 1, 0, 1, 0, 1]
const clip = (sample, start, seconds, gain = 1) => [0, sample, start, 0, seconds, gain, 0, 0, 1]
/** One track, with the metronome and a one-second loop on. */
const plan = (...clips) =>
  Float64Array.from([2, 120, 4, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, clips.length, 0, 0, 0, 0, ...track(1), ...clips.flat(), 0])

test('work rests for as long as it took while something plays', async () => {
  // Initialise Node’s MessageChannel before measuring the delay added by rest.
  await breathe()
  const work = () => { for (const end = performance.now() + 40; performance.now() < end;); }
  const pause = async () => {
    work()
    const from = performance.now()
    await breathe()
    return performance.now() - from
  }
  try {
    rest(true)
    assert.ok((await pause()) >= 35)
    assert.ok((await pause()) >= 35)
  } finally {
    rest(false)
  }
  assert.ok((await pause()) < 35)
})

test('chunks cover every frame once, in order', () => {
  for (const [frames, sizes] of [
    [1, [1]],
    [CHUNK, [CHUNK]],
    [CHUNK + 1, [CHUNK, 1]],
    [CHUNK * 2 + 5, [CHUNK, CHUNK, 5]],
  ]) {
    const left = Float32Array.from({ length: frames }, (_, i) => i)
    const all = [...chunks([left, left])]
    assert.deepEqual(all.map(({ parts }) => parts[1].length), sizes)
    assert.deepEqual(all.map(({ at }) => at), sizes.map((_, i) => i * CHUNK))
    assert.equal(all.at(-1).parts[0].at(-1), frames - 1)
  }
})

test('a plan tells which samples it uses and where it ends', () => {
  const words = plan(clip(7, 2, 1.5), clip(3, 0, 1), clip(7, 0, 1))
  assert.deepEqual(planSamples(words), [7, 3])
  assert.equal(planSeconds(words), 3.5)
  assert.deepEqual([0, 1, 2, 3.5].map((at) => planActiveAt(words, at)), [true, false, true, false])
  assert.deepEqual([planSamples(plan()), planSeconds(plan())], [[], 0])
})

/** `plan` with device rows of `[id, owner, role, kind]`, their settings and their samples. */
function withDevices(words, rows, settings, samples = []) {
  const at = 20 + 6 * words[8]
  const each = rows.map((row, i) => [...row, settings[i].length, samples[i]?.length ?? 0])
  const all = [...words.slice(0, at), ...each.flat(), ...settings.flat(), ...samples.flat(), ...words.slice(at)]
  all[9] = rows.length
  all[10] = settings.flat().length
  all[11] = samples.flat().length
  return Float64Array.from(all)
}

test('devices and sends do not hide the clips, and the samples of devices count', () => {
  const words = withDevices(plan(clip(7, 2, 1.5)), [[5, 0, 1, 102], [6, 0, 0, 3]], [[1, 2, 3], [4]], [[9, 0], []])
  assert.deepEqual(planSamples(words), [9, 7])
  assert.equal(planSeconds(words), 3.5)
  const sends = Float64Array.from([...words.slice(0, 44), 8, 0, 0, 1, ...words.slice(44)])
  sends[12] = 1
  assert.deepEqual([planSamples(sends), planSeconds(sends)], [[9, 7], 3.5])
})

test('the last note counts for the length, but not in a plan without material', () => {
  const words = [...plan(clip(7, 2, 1.5)), 1, 9.25, 60, 0.8, 2, 4, 62, 0.8]
  words[16] = 2
  words[words.length - 9] = 2
  assert.equal(planSeconds(Float64Array.from(words)), 9.25)
  assert.equal(planActiveAt(Float64Array.from(words), 9), true)
  const small = words.slice(0, 26)
  small[14] = small[15] = small[16] = 0
  assert.equal(planSeconds(Float64Array.from(small)), 0)
})

test('the recordings of cells are loaded for playing, but an export leaves the cells out', () => {
  const song = plan(clip(7, 2, 1.5))
  const words = Float64Array.from([...song, 0, 10, 20, 9, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0])
  words[19] = 2
  assert.deepEqual([planSamples(words), planSeconds(words)], [[7, 9], 3.5])
  assert.deepEqual(mixPlan(words), mixPlan(song))
  // A cell with two notes, which stand before the cells. It needs no recording.
  const notes = Float64Array.from([...song, 0, 1, 60, 0.8, 1, 2, 62, 0.8, 0, 10, 20, 0, 2, 4, 1, 0, 0, 0, 1, 1, 0, 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0])
  notes[19] = 2
  assert.deepEqual([planSamples(notes), planSeconds(notes)], [[7], 3.5])
  assert.deepEqual(mixPlan(notes), mixPlan(song))
  // Two rows, one rule for the first cell, and another recording for the tempo of the second row.
  const rules = Float64Array.from([...words, 2, 1, 1, 10, 0, 0, 0, 0, 0, 0, 11, 90, 0, 0, 0, 0, 0, 0, 4, 0, 2, 0, 0, 0, 90, 12, 0, 1, 1])
  rules[14] = 1 + 3 + 14 + 6 + 6
  assert.deepEqual(planSamples(rules), [7, 9, 12])
  assert.deepEqual(mixPlan(rules), mixPlan(song))
  // Changes of the tempo behind the table stay in an export, as in a song without cells.
  const [at90, there] = [[1, 0, 8, 90, 0], (list, more) => Object.assign(Float64Array.from([...list, ...more]), { 14: 1 + more.length })]
  assert.deepEqual(mixPlan(there(words, [2, 0, 0, 10, 0, 0, 0, 0, 0, 0, 11, 0, 0, 0, 0, 0, 0, ...at90])), mixPlan(there(song, at90)))
  // The tuning after them stays, and is not taken for cells.
  const table = Array.from({ length: 128 }, (_, key) => key / 2)
  const tuned = (words) => Float64Array.from([3, ...words.slice(1), ...table])
  for (const list of [words, notes, rules]) {
    assert.deepEqual(planSamples(tuned(list)), planSamples(list))
    assert.deepEqual(mixPlan(tuned(list)), mixPlan(tuned(song)))
  }
  assert.deepEqual(mixPlan(tuned(words)).slice(-128), Float64Array.from(table))
})

test('an export leaves out what moves cells, and curves of notes do not make it longer', () => {
  const song = plan(clip(7, 2, 1.5))
  const withLanes = (lanes) => {
    const words = Float64Array.from([...song, ...lanes.flatMap(([what, at, ...points]) => [what, at, 0, points.length / 2]), ...lanes.flatMap(([, , ...points]) => points)])
    words[17] = lanes.length
    words[18] = lanes.reduce((sum, lane) => sum + (lane.length - 2) / 2, 0)
    return words
  }
  const [volume, note] = [[0, 0, 1, 0.5, 5, 0.7], [6, 0, 90, 2]]
  assert.deepEqual(mixPlan(withLanes([volume, [4, 0, 1, 0.5], note, [7, 0, 0, 1, 80, 2]])), mixPlan(withLanes([volume, note])))
  // Volume, a setting of an effect and a send, moved in the first and the second cell. Their first pair is the period and the track.
  const inCells = [[8, 0, 0, 0, 0, 0.5, 2, 1], [9, 0, 2, 0, 0, 1], [13, 0, 0, 0, 1, 0.2]]
  assert.deepEqual(mixPlan(withLanes([volume, note, ...inCells])), mixPlan(withLanes([volume, note])))
  assert.equal(planLanesEnd(withLanes([volume, note])), 5)
  // Of a lane that repeats, from second 3 on for 4 seconds, only what comes before.
  const words = withLanes([[0, 0, 3, 4, 0, 0.5, 7, 0.7]])
  words[words.length - 8] = 2 ** 32
  assert.equal(planLanesEnd(words), 3)
})

test('effects are drained in order with their arguments', () => {
  const queue = [[3, 1.5], [1, 0], [5, 0]]
  let last
  const x = { app_effect: () => (last = queue.shift())?.[0] ?? 0, app_effect_arg: () => last[1] }
  assert.deepEqual(drainEffects(x, 1n), [[3, 1.5], [1, 0], [5, 0]])
  assert.deepEqual(drainEffects(x, 1n), [])
})

test('lend and pull copy through wasm memory', () => {
  const x = instantiate(module)
  const seen = lend(x, [Float32Array.of(1, 2), new Uint8Array(0), Float64Array.of(3)], (a, n, b, m, c, k) => [
    [...new Float32Array(x.memory.buffer, a, n)],
    [b, m],
    [...new Float64Array(x.memory.buffer, c, k)],
  ])
  assert.deepEqual(seen, [[1, 2], [0, 0], [3]])
  const read = (ptr, length) => {
    if (length >= 3) new Float64Array(x.memory.buffer, ptr, 3).set([4, 5, 6])
    return 3
  }
  assert.deepEqual([...pull(x, Float64Array, read)], [4, 5, 6])
  assert.equal(pull(x, Uint8Array, () => 0).length, 0)
  // A guess that is large enough saves a call, and one that is too small does no harm.
  for (const [guess, count] of [[3, 1], [50, 1], [2, 3]]) {
    let calls = 0
    assert.deepEqual([...pull(x, Float64Array, (ptr, length) => (calls++, read(ptr, length)), guess)], [4, 5, 6])
    assert.equal(calls, count)
  }
})

test('samples are converted only for another rate or more than two channels', () => {
  const channel = new Float32Array(1)
  for (const [rate, count, expected] of [
    [RATE, 1, false],
    [RATE, 2, false],
    [44100, 2, true],
    [RATE, 6, true],
  ]) {
    assert.equal(needsConversion({ rate, channels: Array(count).fill(channel) }, RATE), expected)
  }
})

test('a sample at another rate keeps its treble when it is played or frozen', async (t) => {
  // The worker's code, run here.
  const fake = { onmessage: null, postMessage: (data) => worker.onmessage({ data }), fetch: async () => new Response(await readFile(new URL('../dist/engine.wasm', import.meta.url))) }
  let worker
  fake.Worker = class { constructor() { worker = this } postMessage(data) { globalThis.onmessage({ data }) } terminate() {} }
  for (const [name, value] of Object.entries(fake)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]))
  }
  await import('./decode-worker.js')
  const tone = (rate, hz) => Float32Array.from({ length: rate / 10 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate))
  for (const [from, to] of [[48000, 44100], [44100, 48000]]) {
    const { rate, channels } = await convert({ rate: from, channels: [tone(from, 15000), tone(from, 1000)] }, to)
    assert.equal(rate, to)
    for (const [side, hz] of [15000, 1000].entries()) {
      const wanted = tone(to, hz)
      assert.equal(channels[side].length, wanted.length)
      // The ends ring, as the tone begins at once.
      for (let i = 500; i < wanted.length - 500; i++) assert.ok(Math.abs(channels[side][i] - wanted[i]) < 1e-4, `${from} to ${to}, ${hz} Hz, frame ${i}`)
    }
  }
})

test('the sample ids of a saved project', () => {
  const ids = (value) => savedSampleIds(new TextEncoder().encode(JSON.stringify(value)))
  assert.deepEqual(ids({ samples: [{ id: 2 }, { id: 9 }] }), new Set([2, 9]))
  assert.deepEqual(ids({ samples: [] }), new Set())
  assert.equal(ids({ other: 1 }), null)
})

/** Reads a 24-bit stereo WAV back as `{ rate, left, right }`. */
async function decodeWav(parts) {
  const bytes = Buffer.from(await new Blob(parts).arrayBuffer())
  assert.equal(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 16), 'RIFFWAVEfmt ')
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
  assert.deepEqual([bytes.readUInt16LE(20), bytes.readUInt16LE(22), bytes.readUInt16LE(34)], [1, 2, 24])
  assert.equal(bytes.readUInt32LE(28), bytes.readUInt32LE(24) * 6)
  assert.equal(bytes.toString('latin1', 36, 40), 'data')
  assert.equal(bytes.readUInt32LE(40), bytes.length - 44)
  const left = []
  const right = []
  for (let at = 44; at < bytes.length; at += 6) {
    left.push(bytes.readIntLE(at, 3) / 0x7fffff)
    right.push(bytes.readIntLE(at + 3, 3) / 0x7fffff)
  }
  return { rate: bytes.readUInt32LE(24), left, right }
}

test('an export is the clips alone, from 0 to the end of the last one', async () => {
  const engine = new Engine(module, RATE)
  const wave = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i / 20))
  assert.equal(engine.begin(1, 1, RATE), true)
  for (const { at, parts } of chunks([wave])) assert.equal(engine.write(1, at, parts), true)
  // Longer than the loop, which is on in the plan, as is the metronome.
  const mix = await renderMix(engine, plan(clip(1, 0.5, 1)), RATE)
  const { rate, left, right } = await decodeWav(await encodeWav(mix, RATE))
  assert.equal(rate, RATE)
  assert.equal(left.length, RATE * 1.5)
  const wrong = left.findIndex((value, i) => {
    const expected = i < RATE / 2 ? 0 : wave[i - RATE / 2]
    return Math.abs(value - expected) > 1e-6 || Math.abs(right[i] - expected) > 1e-6
  })
  assert.equal(wrong, -1)
})

test('an export holds the echoes after the last clip, cuts the silence and equals playback', async () => {
  const load = () => {
    const engine = new Engine(module, RATE)
    engine.begin(1, 1, 4800)
    engine.write(1, 0, [new Float32Array(4800).fill(0.5)])
    return engine
  }
  // One echo after half a second and none after it: time, feedback, low cut, high cut, ping-pong, mix.
  const words = withDevices(plan(clip(1, 0, 0.1)), [[5, 0, 0, 3]], [[0.5, 0, 20, 20000, 0, 50]])
  const mix = await renderMix(load(), words, RATE)
  assert.equal(mix.frames, RATE * 0.6)
  assert.equal(mix.blocks.reduce((sum, [left]) => sum + left.length, 0), mix.frames)
  const heard = mix.blocks.flatMap(([left]) => [...left])
  assert.ok(Math.abs(heard.at(-1) - 0.25) < 1e-6)

  words[3] = words[4] = 0
  const live = load()
  assert.equal(live.plan(words), 0)
  live.x.bl_play(live.handle, 0)
  for (let at = 0; at < mix.frames; at += 128) {
    live.render(128)
    assert.deepEqual([...live.left], heard.slice(at, at + 128))
  }
  // Silence at the end is kept up to the end of the last clip.
  const quiet = withDevices(plan(clip(1, 0, 0.1), clip(2, 0, 1)), [[5, 0, 0, 3]], [[0.5, 0, 20, 20000, 0, 50]])
  assert.equal((await renderMix(load(), quiet, RATE)).frames, RATE)
})

test('an export with delayed effects starts on the first frame, like one without', async () => {
  const engine = new Engine(module, RATE)
  const wave = Float32Array.from({ length: RATE / 2 }, (_, i) => Math.sin(i / 5) / 8)
  engine.begin(1, 1, wave.length)
  engine.write(1, 0, [wave])
  const words = plan(clip(1, 0, 0.5))
  const dry = await renderMix(engine, words, RATE)
  // Two limiters on the main track: ceiling and release.
  const wet = await renderMix(engine, withDevices(words, [[5, 1, 0, 5], [6, 1, 0, 5]], [[0, 100], [0, 100]]), RATE)
  assert.ok(engine.x.bl_latency(engine.handle) > 0)
  assert.equal(wet.frames, dry.frames)
  const [a, b] = [dry, wet].map(({ blocks }) => blocks.flatMap(([left]) => [...left]))
  assert.equal(b.length, wet.frames)
  assert.ok(a.every((value, i) => Math.abs(value - b[i]) < 1e-6))
})

test('a mix is scaled only when it would clip', async () => {
  for (const [level, peak, highest] of [
    [2, 2, 1],
    [0.25, 0.25, 0.25],
  ]) {
    const engine = new Engine(module, RATE)
    engine.begin(1, 2, 4800)
    engine.write(1, 0, [new Float32Array(4800).fill(level), new Float32Array(4800).fill(-level / 2)])
    const mix = await renderMix(engine, plan(clip(1, 0, 0.1)), RATE)
    assert.ok(Math.abs(mix.peak - peak) < 1e-6)
    const { left, right } = await decodeWav(await encodeWav(mix, RATE))
    assert.ok(Math.abs(Math.max(...left) - highest) < 1e-6)
    assert.ok(Math.abs(Math.min(...right) + highest / 2) < 1e-6)
  }
})

test('exports that cannot work are refused with a reason', async () => {
  const engine = new Engine(module, RATE)
  await assert.rejects(renderMix(engine, plan(), RATE), /nothing to export/)
  await assert.rejects(renderMix(engine, plan(clip(1, 900000, 1)), RATE), /too long/)
  await assert.rejects(renderMix(engine, plan(clip(1, -1, 2)), RATE), /refused/)
})

test('a WAV file with many channels comes apart into mono files, and others stay as they are', async () => {
  const apart = async (bytes) => {
    const files = []
    for await (const file of monoFiles(bytes)) files.push(file)
    return files
  }
  /** 24-bit, in the long header, after a chunk of odd length. Channel 1 holds 1, 2, 3...; channel 2 holds 101... */
  const file = (channels, frames) => {
    const bytes = Buffer.alloc(82 + frames * channels * 3)
    bytes.write('RIFF')
    bytes.write('WAVEjunk', 8)
    bytes.writeUInt32LE(5, 16)
    bytes.write('fmt ', 26)
    bytes.writeUInt32LE(40, 30)
    for (const [at, value] of [[34, 0xfffe], [36, channels], [46, channels * 3], [48, 24], [58, 1]]) bytes.writeUInt16LE(value, at)
    bytes.writeUInt32LE(RATE, 38)
    bytes.write('data', 74)
    bytes.writeUInt32LE(frames * channels * 3, 78)
    for (let i = 0; i < frames * channels; i++) {
      bytes.writeIntLE((i % channels) * 100 + Math.floor(i / channels) + 1, 82 + i * 3, 3)
    }
    return new Uint8Array(bytes).buffer
  }
  const mono = (await apart(file(5, 4))).map((bytes) => Buffer.from(bytes))
  assert.equal(mono.length, 5)
  for (const [channel, bytes] of mono.entries()) {
    assert.deepEqual([bytes.length, bytes.readUInt32LE(4), bytes.readUInt32LE(40)], [56, 48, 12])
    assert.deepEqual([20, 22, 32, 34].map((at) => bytes.readUInt16LE(at)), [1, 1, 3, 24])
    assert.deepEqual([24, 28].map((at) => bytes.readUInt32LE(at)), [RATE, RATE * 3])
    assert.deepEqual([0, 1, 2, 3].map((i) => bytes.readIntLE(44 + i * 3, 3)), [1, 2, 3, 4].map((n) => channel * 100 + n))
  }
  // Cut in the middle of the third frame.
  assert.equal((await apart(file(5, 4).slice(0, 82 + 40)))[4].byteLength, 44 + 2 * 3)

  const packed = file(3, 2)
  new DataView(packed).setUint16(58, 7, true)
  for (const other of [file(2, 4), new ArrayBuffer(0), new ArrayBuffer(3), file(5, 4).slice(0, 60), packed]) {
    assert.deepEqual(await apart(other), [other])
  }
})

test('a demo loop is stereo and audible', () => {
  const x = instantiate(module)
  const [left, right] = demoLoop(x, 0, 112, RATE)
  assert.deepEqual([left.length, right.length], [205714, 205714])
  assert.ok(left.some((value) => Math.abs(value) > 0.05))
  assert.throws(() => demoLoop(x, 9, 112, RATE), /no demo loop/)
})

test('audio is stretched and transposed to its map', () => {
  const x = instantiate(module)
  const tone = Float32Array.from({ length: RATE }, (_, i) => Math.sin((i * 2 * Math.PI * 440) / RATE) / 2)
  const [left, right] = warp(x, { map: [0, 0, 1, 0.8], semitones: 0 }, { rate: RATE, channels: [tone] })
  assert.deepEqual([left.length, right.length], [38400, 38400])
  let crossings = 0
  for (let i = 9600; i < 28800; i++) if (left[i] < 0 && left[i + 1] >= 0) crossings++
  assert(Math.abs(crossings - 440 * 0.4) <= 1)
  assert.throws(() => warp(x, { map: [0, 0, 1, 90], semitones: 0 }, { rate: RATE, channels: [tone] }), /beyond/)
})

test('a whole plan paces the next read, keeping only the newest edit', () => {
  let now = 0
  let wake
  let gain = 1
  const reads = []
  const sent = []
  const sender = planSender(
    (material) => {
      reads.push(material)
      const words = plan(...Array(8885).fill(clip(1, 0, 1)))
      words[21] = gain
      if (!material) return words
      words[14] = words[15] = 0
      return words.slice(0, 26)
    },
    (words) => sent.push(words),
    () => now,
    (callback, ms) => {
      assert.equal(wake, undefined)
      wake = { callback, ms }
    },
  )
  sender.update()
  assert.deepEqual(reads, [0])
  assert.equal(sent[0].length, 79992)
  now = 10
  sender.update()
  now = 39
  gain = 0.25
  sender.update()
  assert.equal(wake.ms, 30)
  assert.deepEqual(reads, [0])
  now = 40
  wake.callback()
  assert.equal(sent[1].length, 26)
  assert.equal(sent[1][21], 0.25)
  sender.update()
  assert.deepEqual(reads, [0, 1, 1])
})

test('only the recordings that are heard soon are needed first', () => {
  const words = plan(clip(1, 0, 4), clip(2, 3, 4), clip(3, 20, 4))
  assert.deepEqual([...samplesSoon(words, 0, 10)], [1, 2])
  assert.deepEqual([...samplesSoon(words, 5, 10)], [2])
  assert.deepEqual([...samplesSoon(words, 12, 10)], [3])
})
