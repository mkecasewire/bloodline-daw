// Run after `node tools/build.mjs`: node --test web/support.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { renderBuiltin } from './builtin.js'
import { createPlayer } from './capture-worker.js'
import { clipHits, createSupport, fitSound } from './support.js'
import { chunks, drainEffects, instantiate, lend, planSamples, pull, withoutTracks } from './wasm.js'

const wasm = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const load = async (name) => instantiate(new WebAssembly.Module(await wasm(name)))
const x = await load('listen')
const engine = await load('engine')
const RATE = 48000
const sound = (id) => renderBuiltin(engine, { id, bpm: 120, semitones: 0, stereo: false }, RATE).channels[0]

// Hits of the built-in sounds at [seconds, gain].
function take(parts, seconds) {
  const out = new Float32Array(seconds * RATE)
  for (const [data, hits] of parts) for (const [at, gain] of hits) data.forEach((s, i) => { if (Math.round(at * RATE) + i < out.length) out[Math.round(at * RATE) + i] += gain * s })
  return out
}

test('the hits of a clip are within a millisecond, as loud as they were, and only its own', () => {
  const kicks = [[0.05, 0.8], [0.3, 0.8], [0.8123, 0.2], [1.35, 0.4], [1.9, 0.05], [2.6, 0.8]]
  const hats = [[0.2, 0.3], [0.297, 0.3], [0.55, 0.3], [0.82, 0.3], [1.35, 0.3], [2.3, 0.3]]
  // The clip begins 0.05 seconds into what the worker gets and lasts 2.5 seconds.
  const channels = [take([[sound('kick-punch'), kicks], [sound('hat-closed'), hats]], 3)]
  for (const audio of [channels, [channels[0], channels[0]]]) {
    const rows = clipHits(x, { rate: RATE, channels: audio, lead: 0.05, dur: 2.5 })
    const found = []
    for (let i = 0; i < rows.length; i += 3) if (rows[i + 1] === 0) found.push([rows[i], rows[i + 2]])
    assert.equal(found.length, 5)
    found.forEach(([at, peak], i) => {
      assert.ok(Math.abs(at - (kicks[i][0] - 0.05)) < 0.001, `${at}`)
      assert.ok(Math.abs(peak / found[0][1] - kicks[i][1] / 0.8) < 0.05)
    })
  }
  assert.equal(clipHits(x, { rate: RATE, channels: [new Float32Array(0)], lead: 0, dur: 1 }).length, 0)
  assert.throws(() => clipHits(x, { rate: 100, channels, lead: 0, dur: 1 }))
})

test('a sound is moved and turned over to where it adds most to each hit, but not to before the clip', () => {
  const kick = sound('kick-punch')
  // The third hit begins with the clip.
  const channels = [take([[kick, [[0.1, 0.8], [0.6, 0.4], [1.1, 0.8]]]], 2)]
  const listened = (lead) => ({ rate: RATE, channels, lead, rows: clipHits(x, { rate: RATE, channels, lead, dur: 2 - lead }) })
  const none = { ...listened(0), rows: new Float64Array(0) }
  const cut = listened(1.1)
  const same = fitSound(x, [none, listened(0), cut], { rate: RATE, channels: [kick] })
  const turned = fitSound(x, [listened(0)], { rate: RATE, channels: [kick.map((s) => -s)] })
  assert.equal(same.length, 2 + 5 * 4)
  assert.equal(turned.length, 2 + 5 * 3)
  for (let i = 2; i < same.length; i += 5) assert.ok(Math.abs(same[i]) < 0.0005 && same[i + 1] > 0.9 * same[i + 4] && same[i + 3] < same[i + 1])
  for (let i = 2; i < turned.length; i += 5) assert.ok(Math.abs(turned[i + 2]) < 0.0005 && turned[i + 3] > 0.9 * turned[i + 4])
  assert.ok(cut.rows[0] + same[17] >= 0 && cut.rows[0] + same[19] >= 0)
  // One that begins later in its hits than another comes earlier.
  const late = Float32Array.from({ length: 48000 }, (_, i) => (i < 48 ? 0.021 * kick[0] || 0.03 : kick[i - 48] ?? 0))
  assert.ok(Math.abs(fitSound(x, [listened(0)], { rate: RATE, channels: [late] })[2] + 0.001) < 0.0005)
  assert.equal(fitSound(x, [listened(0)], { rate: RATE, channels: [new Float32Array(100)] }).length, 0)
})

// The app with a recording on a track and a sound beside it, and the panel open.
async function panelOn(recorded, dull) {
  const app = instantiate(new WebAssembly.Module(await wasm('app')))
  const handle = app.open_surface(1440, 900, 0)
  app.app_host_state(handle, 0, 1, RATE)
  const samples = new Map()
  const text = (data) => new TextDecoder().decode(data)
  const read = (name, Type, ...args) => pull(app, Type, (ptr, n) => app[name](handle, ...args, ptr, n))
  let now = 0n
  const step = (kind = 0, mods = 0, a = 0, b = 0) => {
    now += 1_000_000_000n
    lend(app, [new Uint32Array(32)], (ptr, n) => app.step_surface(handle, now, kind, mods, a, b, ptr, n))
  }
  const bring = (name, data) => {
    const id = lend(app, [new TextEncoder().encode(name)], (ptr, n) => app.app_import_begin(handle, ptr, n, RATE, 1, data.length))
    for (const { parts } of chunks([data])) assert.ok(lend(app, [parts[0], parts[0]], (...slices) => app.app_import_feed(handle, id, ...slices)))
    samples.set(id, { rate: RATE, channels: [data] })
    return id
  }
  const press = (name) => {
    step()
    const names = app.blood_alloc(65536, 16) >>> 0
    const nodes = app.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = app.read_surface_names(handle, names, 65536)
    const count = app.read_surface_controls(handle, nodes, 500)
    const view = new DataView(app.memory.buffer, nodes)
    let found
    for (let at = 0; at < count * STRIDE.control; at += STRIDE.control) {
      const from = view.getUint32(at + A11Y.labelAt, true)
      if (text(new Uint8Array(app.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true))) !== name) continue
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      found = [(left + w / 2) * 16, (top + h / 2) * 16]
    }
    app.blood_free(names, 65536)
    app.blood_free(nodes, 500 * STRIDE.control)
    assert.ok(found, `there is no "${name}"`)
    for (const kind of [3, 4, 5]) step(kind, 0, ...found)
  }
  step()
  app.app_import_end(handle, bring('Kick mic', recorded), 500, 150)
  bring('Better kick', dull)
  // The worker, without a thread.
  const clips = []
  const start = () => {
    const worker = {
      terminate() {},
      postMessage(data) {
        const rows = data.sound ? undefined : clipHits(x, data)
        if (rows) clips.push({ ...data, rows })
        queueMicrotask(() => worker.onmessage({ data: rows ? { clip: data.clip, rows } : { sound: data.sound, words: fitSound(x, clips, data) } }))
      },
    }
    return worker
  }
  const support = createSupport({ ui: () => ({ exports: app, handle, wake() {} }), read: async (id) => samples.get(id), report: assert.fail, start })
  /** Does what the app asked of the host. */
  const answer = async () => {
    step()
    for (const [effect, argument] of drainEffects(app, handle)) {
      if (effect === 291 && argument) await support.listen()
      if (effect === 292) await support.compare(argument)
    }
    await new Promise((resolve) => setTimeout(resolve))
    step()
  }
  const player = await createPlayer({ wasm: await wasm('engine'), rate: RATE })
  return {
    press, answer,
    json: () => JSON.parse(text(read('app_save', Uint8Array))),
    undo: () => step(7, 1, 122),
    run: (name) => assert.ok(lend(app, [new TextEncoder().encode(name)], (ptr, n) => app.app_run(handle, ptr, n)), name),
    /** What the engine plays with only these tracks heard. */
    play(tracks, seconds) {
      const others = this.json().project.tracks.filter((_, i) => !tracks.includes(i)).map(({ id }) => id)
      const plan = withoutTracks(read('app_plan', Float64Array, 0), others)
      for (const id of planSamples(plan)) player.load(id, samples.get(id).channels)
      return player.play(plan, seconds * RATE)[0]
    },
  }
}

test('16 kicks with a leaking snare: all get the sound and nothing else does, and the engine plays the sum louder than each alone', async (t) => {
  const kicks = Array.from({ length: 16 }, (_, i) => [0.1 + 0.5 * i + 0.0113 * (i % 3), [0.8, 0.35, 0.6, 0.25][i % 4]])
  // Louder than the softest kicks, and as dull as through the skin of a kick drum every second time.
  const snare = sound('snare-live')
  let [a, b] = [0, 0]
  const dull = snare.map((s) => (b += 0.1 * ((a += 0.1 * (s - a)) - b)))
  const leaks = (odd) => kicks.filter((_, i) => i % 2 === odd).map(([at]) => [at + 0.25, 0.45])
  const recorded = take([[sound('kick-live'), kicks], [snare, leaks(0)], [dull, leaks(1)]], 8.5)
  for (const way of [1, -1]) {
    const app = await panelOn(recorded, sound('kick-knock').map((s) => way * s))
    app.run('Support with a sound…')
    await app.answer()
    app.press('Your own')
    app.press('Better kick')
    await app.answer()
    const before = app.json()
    app.press('Apply')
    const json = app.json()
    assert.equal(json.project.tracks.length, 2)
    const [{ notes }] = json.notes
    const starts = Array.from({ length: notes.length / 5 }, (_, i) => notes[5 * i] / 2)
    assert.equal(starts.length, 16)
    starts.forEach((at, i) => assert.ok(Math.abs(at - kicks[i][0]) < 0.0035, `${at}`))
    assert.equal(json.project.tracks[1].effects.length, way === 1 ? 0 : 1)
    const from = json.project.clips[0].start / 2
    const [own, under, both] = [[0], [1], [0, 1]].map((tracks) => app.play(tracks, from + 8.5).subarray(from * RATE))
    app.undo()
    assert.deepEqual(app.json().project.tracks, before.project.tracks)
    const energy = (data, at) => data.subarray(Math.round((at - 0.003) * RATE), Math.round((at + 0.05) * RATE)).reduce((sum, s) => sum + s * s, 0)
    const gains = kicks.map(([at]) => 10 * Math.log10(energy(both, at) / Math.max(energy(own, at), energy(under, at))))
    t.diagnostic(`${way === 1 ? 'as it is' : 'upside down'}: the sum is ${Math.min(...gains).toFixed(1)} to ${Math.max(...gains).toFixed(1)} dB louder`)
    // Where the hits were found, without the move, the least is 2.8 dB.
    assert.ok(gains.every((gain) => gain > 3.5), gains.map((gain) => gain.toFixed(1)).join())
  }
})

test('clips are sent one after another, a lost recording closes the panel, and nothing is answered after a stop', async () => {
  const calls = []
  const app = {
    memory: x.memory, blood_alloc: x.blood_alloc, blood_free: x.blood_free,
    app_support_clips: (h, ptr, room) => { if (room >= 2) new Float64Array(x.memory.buffer, ptr, 2).set([7, 8]); return 2 },
    app_clip_source: (h, clip, ptr, room) => { if (room >= 3) new Float64Array(x.memory.buffer, ptr, 3).set([clip, 1, 0.5]); return 3 },
    app_support_hits: (h, clip, ptr, n) => calls.push(['hits', clip, n]),
    app_support_fit: (h, sample, ptr, n) => calls.push(['fit', sample, n]),
    app_support_failed: () => calls.push(['failed']),
  }
  const workers = []
  const start = () => {
    const worker = { sent: [], postMessage(data) { this.sent.push(data) }, terminate() { this.over = true } }
    workers.push(worker)
    return worker
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  const kept = { 7: { rate: 1000, channels: [new Float32Array(3000)] }, 8: { rate: 1000, channels: [new Float32Array(1200)] } }
  const support = createSupport({ ui: () => ({ exports: app, handle: 1, wake() {} }), read: async (id) => kept[id], report: (text) => calls.push([text]), start })
  support.listen()
  await settle()
  const [first] = workers
  assert.equal(first.sent.length, 1)
  assert.equal(first.sent[0].channels[0].length, 650)
  assert.ok(Math.abs(first.sent[0].lead - 0.05) < 1e-9)
  first.onmessage({ data: { clip: 7, rows: new Float64Array(3) } })
  await settle()
  first.onmessage({ data: { clip: 8, rows: new Float64Array(0) } })
  await support.compare(9)
  assert.deepEqual(calls, [['hits', 7, 3], ['hits', 8, 0], ['fit', 9, 0]])
  support.stop()
  first.onmessage({ data: { sound: 9, words: new Float64Array(2) } })
  assert.ok(first.over && calls.length === 3)
  delete kept[7]
  support.listen()
  await settle()
  assert.deepEqual(calls.slice(3), [['The recording of a clip is missing.'], ['failed']])
})
