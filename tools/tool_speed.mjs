// Measures the tools for a clip on made-up music: finding the tempo and beats, pitch, notes and chords, splitting and cleaning.
// node tools/tool_speed.mjs [--dist folder] [--seconds 10,240,3600] [--only name,name] [--rounds n] [--save results.json]
// "Pause" is the longest time without a sign of progress. The page stops a tool by ending its worker, whatever that is doing.
import { readFile, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const RATE = 44100
// A tool that takes longer than this many seconds is stopped.
const PATIENCE = 900

const listen = (kind, method) => (it) => it.ask({ kind, method, rate: RATE, channels: it.music.length, frames: it.music[0].length })
/** What each tool does with the music. `sing` gives it one voice in place of a band. */
const TOOLS = {
  tempo: { wasm: 'engine', run: async (it) => (await it.load('wasm.js')).recogniseTempo(it.x, it.music, RATE) },
  beats: { wasm: 'beats', async run(it) {
    const { hearBeats, findBeats } = await it.load('beats-worker.js')
    return findBeats(it.x, hearBeats(it.x, { rate: RATE, channels: it.music }, it.progress), [0, 0])
  } },
  hits: { wasm: 'stretch', run: async (it) => (await it.load('slice-worker.js')).findHits(it.x, RATE, it.music) },
  chords: { run: listen(0) },
  melody: { sing: true, run: listen(1) },
  drums: { run: listen(2) },
  'split hits': { run: listen(3, 0) },
  'split centre': { run: listen(3, 1) },
  'split repeat': { run: listen(3, 2) },
  tune: { wasm: 'tune', sing: true, async run(it) {
    const settings = { root: 0, steps: 0b101010110101, own: [], strength: 1, glide: 0.1, vibrato: 0 }
    const { rate, channels, dur } = it.clip
    const out = channels.map((c) => new Float32Array(c.length))
    const result = await (await it.load('tune-worker.js')).tuneClip(it.x, { settings, rate, frames: channels[0].length, dur }, {
      read: (from, to) => channels.map((c) => c.subarray(from, to)),
      write: (at, piece) => piece.forEach((part, i) => out[i].set(part, at)),
      progress: it.progress,
    })
    return { channels: out, ...result }
  } },
  ...Object.fromEntries(['noise', 'hum', 'clicks', 'pauses'].map((kind) => [`clean ${kind}`, { wasm: 'repair', async run(it) {
    const settings = { kind, amount: 0.8, from: 0, to: 0 }
    return (await it.load('repair-worker.js')).cleanClip(it.x, { settings, ...it.clip }, it.progress)
  } }])),
  'remove a sound': { wasm: 'repair', async run(it) {
    const steps = [{ points: [2, 1000, 3, 1000, 3, 2000, 2, 2000], partials: 0, gain: 0 }]
    return (await it.load('paint-worker.js')).paintClip(it.x, { settings: { steps }, ...it.clip }, it.progress)
  } },
}

/** A minute of drums, bass and chords, or of a voice, with noise, hum and clicks, over and over. */
function music(seconds, sing) {
  const frames = Math.round(seconds * RATE), loop = Math.min(frames, 60 * RATE)
  let state = 1
  const noise = () => ((state = Math.imul(state, 1103515245) + 12345 | 0) / 2 ** 31)
  const tone = (at, midi) => Math.sin(at / RATE * 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12))
  const roots = [57, 53, 60, 55], tune = [69, 72, 74, 76, 74, 72, 71, 67]
  const beat = RATE / 2
  const pieces = [new Float32Array(loop), new Float32Array(loop)]
  let phase = 0
  for (let i = 0; i < loop; i++) {
    const n = Math.floor(i / beat), since = i % beat, bar = Math.floor(n / 4)
    let left = 0.002 * noise() + 0.004 * Math.sin(i / RATE * 2 * Math.PI * 50), right = left
    if (sing) {
      // A little off the note, with vibrato.
      const midi = tune[n % 8] + 0.3 * Math.sin(n) + 0.2 * Math.sin(i / RATE * 2 * Math.PI * 5.5)
      phase += 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / RATE
      const level = Math.min(1, since / 2000, (beat - since) / 2000)
      if (n % 8 !== 7) for (let k = 1; k <= 8; k++) left += 0.2 / k * level * Math.sin(k * phase)
      right = left
    } else {
      const kick = n % 2 === 0 ? 0.5 * Math.exp(-since / 4000) * Math.sin(60 * (1 - Math.exp(-since / 1500))) : 0
      const snare = n % 2 ? 0.25 * Math.exp(-since / 3000) * noise() : 0
      const hat = 0.1 * Math.exp(-(i % (beat / 2)) / 600) * noise()
      const root = roots[bar % 4], minor = root === 57 ? 3 : 4
      const chord = 0.05 * (tone(i, root) + tone(i, root + minor) + tone(i, root + 7))
      left += kick + snare + hat + 1.2 * chord + 0.15 * tone(i, root - 24)
      right += kick + snare + 0.6 * hat + 0.6 * chord + 0.15 * tone(i, root - 24)
    }
    // A rest of two seconds in every ten, with only the noise.
    if (i % (10 * RATE) > 8 * RATE) left = right = 0.002 * noise()
    if (i % 100003 === 50000) left += 0.7
    pieces[0][i] = left
    pieces[1][i] = right
  }
  return pieces.map((piece) => {
    const all = new Float32Array(frames)
    for (let at = 0; at < frames; at += loop) all.set(piece.subarray(0, Math.min(loop, frames - at)), at)
    return all
  })
}

/** Sums up a result, so that two builds can be compared. */
function sum(value) {
  if (value == null || typeof value !== 'object') return value
  if (ArrayBuffer.isView(value) && value.length > 64) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    let hash = 0
    for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash, 31) + bytes[i] | 0
    return `${value.length}:${hash >>> 0}`
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value, sum)
  return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, sum(part)]))
}

async function measure({ name, seconds, dist }) {
  const tool = TOOLS[name], memories = []
  const { Instance } = WebAssembly
  WebAssembly.Instance = function (...args) {
    const made = new Instance(...args)
    memories.push(made.exports.memory)
    return made
  }
  const load = (file) => import(pathToFileURL(join(dist, file)))
  const bytes = (file) => readFile(join(dist, file))
  const input = music(seconds, tool.sing)
  let first = null, last, pause = 0, start
  const progress = () => {
    const now = performance.now()
    first ??= now - start
    pause = Math.max(pause, now - last)
    last = now
  }
  // Has `listen-worker.js` work as in the page: it asks for each piece.
  const ask = (job) => new Promise((done, fail) => {
    globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => { const b = await bytes('listen.wasm'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } })
    globalThis.postMessage = (data) => {
      if (data.error) return fail(Error(data.error))
      if (data.result) return done(data.result)
      if (data.progress) progress()
      if (data.length) setImmediate(() => globalThis.onmessage({ data: input.map((c) => c.slice(data.start, data.start + data.length)) }))
    }
    load('listen-worker.js').then(() => globalThis.onmessage({ data: job }), fail)
  })
  const { instantiate } = await load('wasm.js')
  const x = tool.wasm && instantiate(new WebAssembly.Module(await bytes(tool.wasm + '.wasm')))
  start = last = performance.now()
  const result = await tool.run({ x, load, ask, progress, music: input, clip: { rate: RATE, channels: input, offset: 0, dur: input[0].length / RATE } })
  const took = performance.now() - start
  pause = Math.max(pause, performance.now() - last)
  const memory = Math.max(0, ...memories.map((m) => m.buffer.byteLength)) / 2 ** 20
  return { took: took / 1000, first: (first ?? took) / 1000, pause: pause / 1000, memory, result: sum(result) }
}

/** One tool in a thread of its own, as in the page. */
function run(job) {
  return new Promise((done) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: job })
    const timer = setTimeout(() => finish({ error: `stopped after ${PATIENCE} s` }), 1000 * PATIENCE)
    const finish = (value) => { clearTimeout(timer); worker.terminate(); done(value) }
    worker.on('message', finish)
    worker.on('error', (error) => finish({ error: error.message }))
  })
}

if (!isMainThread) {
  measure(workerData).then((value) => parentPort.postMessage(value), (error) => parentPort.postMessage({ error: error.message }))
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    dist: { type: 'string', default: 'dist' }, seconds: { type: 'string', default: '10,240,3600' }, only: { type: 'string' },
    rounds: { type: 'string', default: '1' }, save: { type: 'string' },
  } })
  const names = values.only?.split(',') ?? Object.keys(TOOLS)
  const unknown = names.filter((name) => !TOOLS[name])
  if (unknown.length) throw Error(`No tool "${unknown[0]}". There are: ${Object.keys(TOOLS).join(', ')}`)
  const all = {}
  console.log('| Tool | Music (s) | Took (s) | First progress (s) | Longest pause (s) | Memory (MB) |\n|---|---:|---:|---:|---:|---:|')
  for (const name of names) for (const seconds of values.seconds.split(',').map(Number)) {
    const rounds = []
    for (let i = 0; i < Number(values.rounds); i++) rounds.push(await run({ name, seconds, dist: resolve(values.dist) }))
    const best = rounds.sort((a, b) => a.took - b.took)[rounds.length >> 1]
    all[`${name} ${seconds}`] = best
    const cells = best.error ? [best.error, '', '', ''] : [best.took.toFixed(2), best.first.toFixed(2), best.pause.toFixed(2), best.memory.toFixed(0)]
    console.log(`| ${name} | ${seconds} | ${cells.join(' | ')} |`)
  }
  if (values.save) await writeFile(values.save, JSON.stringify(all, null, 1))
}
