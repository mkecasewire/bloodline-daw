import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { afterEach, test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { checkPlugin, faustSettings, runPlugin } from './web-effects.js'

// Run the actual browser worker on a separate thread, including transfers and termination.
const bridge = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  globalThis.self = globalThis
  globalThis.postMessage = (message, transfers) => parentPort.postMessage(message, transfers)
  await import(workerData)
  parentPort.on('message', data => globalThis.onmessage({ data }))
`))

const active = new Set()
class Worker extends Thread {
  constructor(url) {
    assert.equal(url.href, new URL('./web-effects-worker.js', import.meta.url).href)
    super(bridge, { workerData: url.href })
    active.add(this)
    this.on('message', data => this.onmessage?.({ data }))
    this.on('error', error => this.onerror?.(error))
  }
  terminate() {
    active.delete(this)
    return super.terminate()
  }
}

afterEach(() => {
  const leaked = active.size
  for (const thread of active) thread.terminate()
  assert.equal(leaked, 0, 'A finished job left a worker running')
})

// Handwritten Wasm. Lengths in this fixture need at most two unsigned LEB128 bytes.
const size = n => n < 128 ? [n] : [128 | (n & 127), n >> 7]
const sized = bytes => [...size(bytes.length), ...bytes]
const text = name => sized(new TextEncoder().encode(name))
const section = (id, bytes) => [id, ...sized(bytes)]
const signature = (args, results = []) => [0x60, ...sized(args), ...sized(results)]
const body = code => sized([0, ...code, 0x0b]) // No locals. End function.
const i32 = 0x7f, f32 = 0x7d

// A tiny gain effect with a 32-bit gain at the parameter's byte offset in DSP memory.
function effect({ channels = 2, memory = [1, 1, 2], table, math, start, fault, importedMemory = false } = {}) {
  const types = [
    signature([i32], [i32]), signature([i32, i32]), signature([i32, i32, f32]),
    signature([i32, i32, i32, i32]), signature([]), signature([f32], [f32]),
  ]
  const imports = []
  if (math) imports.push([...text('env'), ...text(math), 0, 5])
  if (importedMemory) imports.push([...text('env'), ...text('memory'), 2, ...memory])
  const fn = (name, index) => [...text(name), 0, index + (math ? 1 : 0)]
  const exports = [
    fn('getNumInputs', 0), fn('getNumOutputs', 0), fn('init', 1), fn('setParamValue', 2), fn('compute', 3),
    [...text('memory'), 2, 0],
  ]
  // compute(dsp, count, inputs, outputs) walks backwards, using count as the sample index.
  const compute = [0x03, 0x40, 0x20, 1, 0x41, 1, 0x6b, 0x21, 1] // loop { count -= 1
  for (let ch = 0; ch < channels; ch++) {
    // Load the channel pointer, then add count * sizeof(float).
    const address = arg => [0x20, arg, 0x28, 2, 4 * ch, 0x20, 1, 0x41, 2, 0x74, 0x6a]
    const load = [...address(2), 0x2a, 2, 0]
    // A single 1.0 halfway through the input triggers unreachable.
    if (fault === 'trap') compute.push(...load, 0x43, 0, 0, 128, 63, 0x5b, 0x04, 0x40, 0, 0x0b)
    compute.push(...address(3))
    if (fault === 'nan') compute.push(0x43, 0, 0, 192, 127)
    else if (fault === 'loud') compute.push(0x43, 255, 255, 127, 127)
    else {
      compute.push(...load, 0x41, 4, 0x2a, 2, 0, 0x94) // input * gain
      if (math) compute.push(0x10, 0) // call the imported function
    }
    compute.push(0x38, 2, 0) // store output
  }
  compute.push(0x20, 1, 0x0d, 0, 0x0b) // } while (count)
  const functions = [
    body([0x41, channels]), body([]),
    body([0x20, 1, 0x20, 2, 0x38, 2, 0]), // setParamValue(dsp, index, value)
    body(fault === 'hang' ? [0x03, 0x40, 0x0c, 0, 0x0b] : compute),
    body([]), // Optional start function.
  ]
  const bytes = Uint8Array.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [types.length, ...types.flat()]),
    ...section(2, [imports.length, ...imports.flat()]),
    ...section(3, [functions.length, 0, 1, 2, 3, 4]),
    ...(table ? section(4, [1, 0x70, ...table]) : []),
    ...(!importedMemory ? section(5, [1, ...memory]) : []),
    ...section(7, [exports.length, ...exports.flat()]),
    ...(start ? section(8, [4]) : []),
    ...section(10, [functions.length, ...functions.flat()]),
  ])
  assert.ok(WebAssembly.validate(bytes), 'The fixture itself must be valid Wasm')
  return bytes
}

function entry(bytes, channels = 2) {
  return {
    name: 'Test gain', author: 'Bloodline', licence: 'MIT', version: '1',
    sha256: createHash('sha256').update(bytes).digest('hex'), channels, tail: 0,
    settings: [{ name: 'gain', unit: '', min: 0, max: 2, default: 0.5, index: 4 }],
  }
}

function audio(count = 2, frames = 513) {
  const left = Float32Array.from({ length: frames }, (_, i) => (i % 31 - 15) / 64)
  const channels = count === 1 ? [left] : [left, left.map(x => x * -0.5)]
  return { channels, rate: 48000, offset: 0, dur: frames / 48000, settings: {} }
}

test('checked stereo gain processes a copy, reports progress and repeats byte for byte', async () => {
  const bytes = effect()
  const manifest = entry(bytes)
  const plugin = await checkPlugin(bytes, manifest, { Worker })
  // Changes to the submitted file or entry after admission cannot change the checked effect.
  bytes.fill(0)
  manifest.settings[0].default = 2
  const input = audio(2, 131079)
  const before = structuredClone(input)
  const seen = []
  const first = await runPlugin(plugin, input, { Worker, progress: fraction => seen.push(fraction) })
  assert.deepEqual(input, before)
  assert.equal(first.offset, 0)
  assert.equal(first.dur, input.dur)
  assert.equal(first.channels.length, 2)
  assert.ok(seen.some(n => n > 0 && n < 1))
  assert.ok(seen.every((n, i) => n >= (seen[i - 1] ?? 0) && n <= 1))
  assert.equal(seen.at(-1), 1)
  const second = await runPlugin(plugin, input, { Worker })
  for (const [i, data] of first.channels.entries()) {
    assert.ok(data instanceof Float32Array)
    assert.deepEqual(data, before.channels[i].map(x => x * 0.5))
    assert.deepEqual(new Uint8Array(data.buffer), new Uint8Array(second.channels[i].buffer))
  }
})

test('mono accepts a listed maths import and a setting, and renders the declared tail', async () => {
  const bytes = effect({ channels: 1, math: '_sinf' })
  const input = audio(1)
  input.settings.gain = 2
  const plugin = await checkPlugin(bytes, { ...entry(bytes, 1), tail: 0.01 })
  const result = await runPlugin(plugin, input, { Worker })
  const expected = new Float32Array(513 + 480)
  expected.set(input.channels[0].map(x => Math.sin(x * 2)))
  assert.deepEqual(result.channels, [expected])
  assert.equal(result.offset, 0)
  assert.ok(Math.abs(result.dur - expected.length / input.rate) < 1e-12)
})

test('a trimmed source keeps its offset and duration', async () => {
  const bytes = effect()
  const plugin = await checkPlugin(bytes, { ...entry(bytes), tail: 0.01 })
  const input = { ...audio(), offset: 0.002, dur: 0.005 }
  const result = await runPlugin(plugin, input, { Worker })
  assert.equal(result.offset, input.offset)
  assert.equal(result.dur, input.dur)
})

test('a changed file, malformed bytes and a forged handle are refused', async () => {
  const bytes = effect()
  const wrong = entry(bytes)
  wrong.sha256 = '0'.repeat(64)
  await assert.rejects(checkPlugin(bytes, wrong), /hash|match|sha-?256/i)
  await assert.rejects(checkPlugin(bytes, { ...entry(bytes), bytes: bytes.length + 1 }), /size/i)
  await assert.rejects(checkPlugin(new Uint8Array(4 * 1024 * 1024 + 1), entry(bytes)), /size|limit/i)
  const broken = bytes.slice(0, -1)
  await assert.rejects(checkPlugin(broken, entry(broken)), /invalid|damaged|incomplete|module|wasm/i)
  await assert.rejects(runPlugin({ module: new WebAssembly.Module(bytes), entry: entry(bytes) }, audio(), { Worker }),
    /checked|approved|check|plugin/i)
})

test('admission refuses non-math imports, a start function and unsafe memory or table limits', async () => {
  for (const [options, reason] of [
    [{ math: 'fetch' }, /import|math|fetch/i],
    [{ math: '_powf' }, /signature/i], // The fixture only supplies one argument.
    [{ memory: [1, 1, 1] }, /memory|page/i],
    [{ importedMemory: true }, /import|memory/i],
    [{ start: true }, /start/i],
    [{ memory: [0, 1] }, /memory|limit/i],
    [{ memory: [3, 1, 2] }, /shared|memory/i],
    [{ memory: [1, 1, ...size(257)] }, /memory|limit/i],
    [{ table: [0, 1] }, /table|limit/i],
    [{ table: [1, 1, ...size(1025)] }, /table|limit/i],
  ]) {
    const bytes = effect(options)
    await assert.rejects(checkPlugin(bytes, entry(bytes)), reason)
  }
})

test('malformed settings and audio ranges are refused', async () => {
  const bytes = effect()
  const manifest = entry(bytes)
  const [gain] = manifest.settings
  for (const changes of [
    { tail: 11 }, { channels: 3 }, { settings: [{ ...gain, default: NaN }] },
    { settings: [gain, gain] }, { settings: [{ ...gain, index: 65536 }] },
  ]) {
    await assert.rejects(checkPlugin(bytes, { ...manifest, ...changes }), Error)
  }
  const plugin = await checkPlugin(bytes, manifest)
  for (const changes of [
    { offset: -1 }, { dur: Infinity }, { offset: 0.01, dur: 0.01 }, { rate: 0 },
    { settings: { gain: 3 } }, { settings: { unknown: 1 } }, { channels: audio(1).channels },
    { channels: [new Float32Array(513), new Float32Array(512)] },
    { channels: [new Float32Array(new SharedArrayBuffer(513 * 4)), new Float32Array(513)] },
  ]) {
    await assert.rejects(runPlugin(plugin, { ...audio(), ...changes }, { Worker }), Error)
  }
})

test('the worker checks the declared channel count and rejects bad input samples', async () => {
  const bytes = effect({ channels: 1 })
  const stereo = await checkPlugin(bytes, entry(bytes, 2))
  await assert.rejects(runPlugin(stereo, audio(), { Worker }), /channel/i)
  const mono = await checkPlugin(bytes, entry(bytes, 1))
  const input = audio(1)
  input.channels[0][256] = Infinity
  await assert.rejects(runPlugin(mono, input, { Worker }), /sample|finite/i)
})

test('Faust settings keep labels as text and ignore unrelated fields', () => {
  const gain = { type: 'hslider', index: 4, label: '<gain>', init: 0, min: -3, max: 3, meta: [{ unit: 'dB' }] }
  const text = JSON.stringify({ url: 'ignored', ui: [{ type: 'vgroup', items: [
    gain, { type: 'vbargraph' }, { type: 'checkbox', label: 'Bypass', index: 8 },
  ] }] })
  assert.deepEqual(faustSettings(text), [
    { name: '<gain>', unit: 'dB', index: 4, default: 0, min: -3, max: 3 },
    { name: 'Bypass', unit: '', index: 8, default: 0, min: 0, max: 1 },
  ])
  let ui = [gain]
  for (let i = 0; i < 17; i++) ui = [{ type: 'hgroup', items: ui }]
  assert.throws(() => faustSettings(JSON.stringify({ ui })), /group|levels/i)
  assert.throws(() => faustSettings(JSON.stringify({ ui: [gain, gain] })), /setting/i)
  assert.throws(() => faustSettings('{'), /description/i)
})

test('a trap halfway through, NaN and a huge sample each reject the entire result', async () => {
  for (const fault of ['trap', 'nan', 'loud']) {
    const bytes = effect({ fault })
    const plugin = await checkPlugin(bytes, entry(bytes))
    const input = audio(2, 8192)
    input.channels[0][4096] = 1
    const reason = fault === 'trap' ? /failed|trap|stopped|process|unreachable/i : /sample|loud|finite|audio/i
    await assert.rejects(runPlugin(plugin, input, { Worker }), reason)
  }
})

test('a worker that stops responding is terminated', { timeout: 10000 }, async () => {
  const bytes = effect({ fault: 'hang' })
  const plugin = await checkPlugin(bytes, entry(bytes))
  await assert.rejects(runPlugin(plugin, audio(), { Worker, timeoutMs: 500 }), /stopped responding/i)
})

test('stopping a running job rejects without returning partial audio', async () => {
  const bytes = effect()
  const plugin = await checkPlugin(bytes, entry(bytes))
  const control = new AbortController()
  await assert.rejects(runPlugin(plugin, audio(2, 131079), {
    Worker, signal: control.signal, progress: n => { if (n > 0 && n < 1) control.abort() },
  }), /stopped|aborted/i)
  assert.ok(control.signal.aborted)
})
