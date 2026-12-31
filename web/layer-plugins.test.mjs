// Layers with VST3 plugins and with effects on notes of their own, in the built app and engine with a made-up companion.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { createLayerKeys, layerChains } from './layers.js'
import { createPluginTracks } from './plugin-tracks.js'
import { chunks, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const LEVEL = 0.1
const PITCH = 207
const ECHO = 204
const ID = '72C4DB717A4D459AB97E51745D84B39D'
const load = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const [app, engine] = await Promise.all([load('app'), load('engine')])

let Player
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage: (message) => posted.push(message) }
}
globalThis.registerProcessor = (_, type) => { Player = type }
let posted = []
await import('./worklet.js')

const synth = (id) => ({ id, kind: 107, on: true, params: [0.5, 0.5, 0, 4, 0.3], samples: [] })
const plugin = (id) => ({ id, kind: 1000, on: true, params: [], samples: [], plugin: { id: ID, name: 'Serum', vendor: 'Xfer', state: '' } })
const track = (id, instrument, layer, effects = []) => ({
  id, name: `T${id}`, colour: 0, gain: 0.5, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [], instrument, effects, lanes: [], ...(layer && { layer }),
})
const cell = { id: 30, sample: 1, name: 'Chord', offset: 0, dur: 2, gain: 1, fade_in: 0, fade_out: 0, once: false, tempo: 60 }

/** Companion plugins whose sound is `LEVEL` times the velocities of their keys, ahead of playback and in streams. */
function madeUp() {
  const plugins = new Map()
  const play = (held, { key, velocity }) => (velocity ? held.set(key, velocity) : held.delete(key))
  const loud = (held) => LEVEL * [...held.values()].reduce((sum, x) => sum + x, 0)
  return {
    notes: true, plugins,
    async open() {
      plugins.set(plugins.size + 1, { held: new Map(), pressed: [] })
      return { plugin: plugins.size, latency: 0, window: false }
    },
    state: async () => Uint8Array.of(1),
    setState: async () => {},
    reset: async (n) => plugins.get(n).held.clear(),
    close: async () => {},
    async process(n, { left, notes }) {
      const { held } = plugins.get(n)
      const out = new Float32Array(left.length)
      let next = 0
      for (let i = 0; i < out.length; i++) {
        while (notes[next]?.at === i) play(held, notes[next++])
        out[i] = loud(held)
      }
      return { left: out, right: out.slice(), count: 0 }
    },
    stream([n]) {
      return {
        close() {},
        postMessage({ serial, data }) {
          const { held, pressed } = plugins.get(n)
          const view = new DataView(data)
          const frames = view.getUint32(12, true)
          for (let i = 0; i < view.getUint32(44, true); i++) {
            const at = 48 + frames * 8 + i * 16
            const note = { key: view.getUint32(at + 4, true), velocity: view.getFloat32(at + 8, true) }
            play(held, note)
            if (note.velocity) pressed.push(note.key)
          }
          new Float32Array(data, 48, frames * 2).fill(loud(held))
          this.onmessage?.({ data: { serial, data } })
        },
      }
    },
  }
}

/** The app with these tracks and a cell on the first one, the audio thread, and between them what web/main.js does. */
async function studio(tracks, samples = []) {
  posted = []
  const x = instantiate(new WebAssembly.Module(app))
  const h = x.open_surface(1440, 900, 0)
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](h, ...args, ptr, length))
  const text = (bytes) => new TextDecoder().decode(bytes)
  const song = JSON.parse(text(read('app_save', Uint8Array)))
  song.notes = [{ id: 1, notes: [[0, 1, 60, 0.5, 0], [0, 1, 64, 0.75, 0], [0, 1, 48, 1, 0]].flat() }]
  song.samples.push(...samples)
  Object.assign(song.project, { tracks, clips: [], rows: [{ id: 20, name: 'A' }], cells: [{ row: 20, track: 1, clip: cell }], next_id: 60 })
  assert.ok(lend(x, [new TextEncoder().encode(JSON.stringify(song))], (ptr, length) => x.app_load(h, ptr, length)))
  let now = 0n
  for (const kind of [0, 3, 4, 5, 0]) {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(h, now, kind, 0, 300 * 16, 150 * 16, ptr, length))
  }
  assert.equal(x.app_live_track(h), 1)
  assert.ok(lend(x, [new TextEncoder().encode('Keyboard')], (ptr, length) => x.app_live_midi(h, ptr, length)))

  const p = new Player({ processorOptions: { wasm: engine } })
  for (const { id, frames } of samples) {
    assert.ok(p.engine.begin(id, 1, frames))
    for (const { at, parts } of chunks([new Float32Array(frames)])) p.engine.write(id, at, parts)
  }
  const send = (data) => p.port.onmessage({ data })
  const none = () => true
  // The track of each stream; the audio thread names the stream that has ended.
  const streams = []
  const audio = {
    sampleRate: () => RATE,
    load: async () => null,
    playhead: () => ({ position: 0, playing: false }),
    async provide(id) {
      const { channels } = plugins.sample(id)
      assert.ok(p.engine.begin(id, 2, channels[0].length))
      for (const { at, parts } of chunks(channels)) p.engine.write(id, at, parts)
    },
    patch(id, at, parts) { for (const one of chunks(parts)) p.engine.write(id, at + one.at, one.parts) },
    dropSample() {},
    playStream: (stream) => send({ type: 'played', id: streams.push(stream.track) - 1, lead: 2, ...stream }),
    live: (track, pitch, velocity, on) => send({ type: 'live', track, pitch, velocity, on }),
    blocks: () => 2, reach() {}, openBus() {}, closeBus() {}, streamLanes() {},
  }
  const companion = madeUp()
  const reports = []
  const plugins = createPluginTracks({
    audio, newEngine: async () => new Engine(new WebAssembly.Module(engine), RATE), kept: { get: async () => {}, put: async () => {}, drop: async () => {} }, report: (line) => reports.push(line),
    later: () => 0,
    app: {
      list: () => JSON.parse(text(read('app_plugin_list', Uint8Array)) || '[]'),
      input: (device) => read('app_plugin_input', Float64Array, device),
      keyInput: () => new Float64Array(0),
      state: () => '', keep: none, writes: () => false, stays: () => false, turned: none, moved: none, outputs: none, listens: none, settings: none, texts: none,
      sound: (...sound) => x.app_plugin_sound(h, ...sound),
      status: (...status) => x.app_plugin_status(h, ...status),
      cells: () => JSON.parse(text(read('app_plugin_cells', Uint8Array)) || '[]'),
      cellInput: (id, device, bpm) => read('app_plugin_cell_input', Float64Array, id, device, bpm),
      cellSound: (id, device, sample, seconds, ready, bpm) => x.app_plugin_cell_sound(h, id, device, sample, seconds, ready ? 1 : 0, bpm),
    },
  })
  plugins.sync()
  plugins.use(companion, [{ id: ID }])
  await plugins.settled()
  assert.deepEqual(reports, [])
  send({ type: 'plan', words: read('app_plan', Float64Array, 0) })

  const words = read('app_layers', Float64Array)
  const chains = layerChains(words, (id) => read('app_layer_chain', Float64Array, id))
  send({ type: 'layers', track: 1, words, chains })
  const tracksOf = (list) => [...list].filter((_, i) => i % 6 === 0)
  const layers = [words, ...chains.map((chain) => chain.layers)].flatMap(tracksOf)
  return {
    send, companion, chains, layers,
    streams: () => p.played.size,
    key(pitch, velocity) {
      if (velocity) plugins.join(layers)
      if (!plugins.play(1, pitch, velocity, velocity > 0)) audio.live(1, pitch, velocity, velocity > 0)
    },
    /** The loudest that each track gets in the next blocks, and Main at the end. */
    render(blocks) {
      p.engine.meters()
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
      const peaks = tracks.map(() => 0)
      for (let i = 0; i < blocks; i++) {
        p.process([[]], [out])
        globalThis.currentFrame += BLOCK
        for (const [k, peak] of p.engine.meters().slice(2).entries()) if (k < 2 * peaks.length) peaks[k >> 1] = Math.max(peaks[k >> 1], peak)
        for (const { type, id } of posted.splice(0)) if (type === 'played') plugins.played(streams[id])
      }
      return { peaks, last: out[0].at(-1) }
    },
  }
}

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`)
const THREE = [track(1, synth(11)), track(2, synth(12), { of: 1, low: 0, high: 127, soft: 1, loud: 127, transpose: 12 }), track(3, plugin(13), { of: 1, low: 60, high: 127, soft: 1, loud: 100, transpose: -12 })]

test('a chord played by hand sounds on a layer of ours and on one with a plugin, within the limits of each', async () => {
  const s = await studio(THREE)
  for (const [pitch, velocity] of [[60, 0.5], [64, 0.75], [48, 0.5], [67, 1]]) s.key(pitch, velocity)
  const { peaks } = s.render(20)
  const [{ held }] = s.companion.plugins.values()
  assert.deepEqual([...held], [[48, 0.5], [52, 0.75]])
  assert.ok(peaks[0] > 0.02 && peaks[1] > 0.02, peaks)
  // At the centre a track is half as loud as its plugin with a fader at 0.5.
  near(peaks[2] / (LEVEL * 1.25), 0.5)
  for (const pitch of [60, 64, 48, 67]) s.key(pitch, 0)
  s.render(1200)
  assert.equal(held.size, 0)
  near(s.render(10).last, 0)
  // A stream that has ended begins again with the next key.
  s.key(72, 0.5)
  near(s.render(20).peaks[2] / (LEVEL * 0.5), 0.5)
  assert.deepEqual([...held.keys()], [60])
})

test('a plugin on several layers plays each at the same time, and Stop lets go of all keys there', async () => {
  const s = await studio([...THREE, track(4, plugin(14), { of: 3, low: 0, high: 127, soft: 1, loud: 127, transpose: 0 })])
  s.send({ type: 'play', at: 0, seq: 1 })
  s.key(60, 0.5)
  const { peaks } = s.render(20)
  near(peaks[2], peaks[3])
  assert.ok(peaks[2] > 0.02)
  s.send({ type: 'stop', seq: 2 })
  for (const { held } of s.companion.plugins.values()) assert.equal(held.size, 0)
  s.key(60, 0)
  s.render(1500)
  const after = s.render(20)
  assert.ok(after.peaks.every((x) => x < 0.001), after.peaks)
})

test('a cell sounds on a layer of ours and on one with a plugin, and nothing hangs after Stop', async () => {
  const s = await studio(THREE)
  s.send({ type: 'launch', seq: 1, action: 1, id: 20, expected: 0, grid: 0, at: 0 })
  const { peaks } = s.render(100)
  assert.ok(peaks[0] > 0.02 && peaks[1] > 0.02, peaks)
  // Of the chord, one key is too low for the layer.
  near(peaks[2] / (LEVEL * 1.25), 0.5)
  s.send({ type: 'stop', seq: 2 })
  s.render(1500)
  const after = s.render(20)
  assert.ok(after.peaks.every((x) => x < 0.001), after.peaks)
  assert.deepEqual([...s.companion.plugins.values()][0].pressed, [])
})

test('effects on notes of a layer change its keys, and its own layers get what comes out', async () => {
  const down = { id: 40, kind: PITCH, on: true, params: [-1, 0, 127], samples: [] }
  const s = await studio([track(1, synth(11)), track(2, plugin(12), { of: 1, low: 0, high: 127, soft: 1, loud: 127, transpose: 0 }, [down]), track(3, plugin(13), { of: 2, low: 0, high: 127, soft: 1, loud: 127, transpose: 1 })])
  assert.deepEqual([s.layers, s.chains.map((chain) => chain.track)], [[2, 3], [2]])
  s.key(61, 0.5)
  s.render(20)
  const [one, two] = [...s.companion.plugins.values()]
  assert.deepEqual([...one.held.keys()], [60])
  assert.deepEqual([...two.held.keys()], [61])
  s.key(61, 0)
  s.render(2)
  assert.deepEqual([one.held.size, two.held.size], [0, 0])
  // Once the effect goes, what it holds ends, and a key that is down ends without it.
  s.key(61, 0.5)
  s.render(2)
  s.send({ type: 'layers', track: 1, words: Float64Array.of(2, 0, 127, 1, 127, 0), chains: [] })
  s.render(2)
  assert.deepEqual([one.held.size, two.held.size], [0, 0])
  s.key(61, 0)
  s.render(2)
  assert.deepEqual([one.held.size, two.held.size], [0, 0])
})

test('an echo on a layer with a plugin comes after a longer silence, and then its stream ends', async () => {
  const echo = { id: 40, kind: ECHO, on: true, params: [0, 0, 1, 0.5], samples: [] }
  const s = await studio([track(1, synth(11)), track(2, plugin(12), { of: 1, low: 0, high: 127, soft: 1, loud: 127, transpose: 0 }, [echo])])
  const [{ pressed }] = s.companion.plugins.values()
  s.key(60, 0.5)
  s.render(20)
  s.key(60, 0)
  // Four beats at 120 BPM are two seconds.
  s.render(700)
  assert.deepEqual(pressed, [60])
  assert.ok(s.render(60).peaks[1] > 0.01)
  assert.deepEqual(pressed, [60, 60])
  s.render(400)
  assert.equal(s.streams(), 0)
})

test('a frozen layer of ours with a plugin effect sounds by hand beside its frozen sound', async () => {
  const layer = { ...track(2, synth(12), { of: 1, low: 0, high: 127, soft: 1, loud: 127, transpose: 0 }, [plugin(13)]), frozen: { sample: 2, seconds: 1, bpm: 120 } }
  const s = await studio([track(1, synth(11)), layer], [{ id: 2, name: 'Frozen', channels: 1, frames: RATE, rate: RATE, bpm: 0, peaks: btoa('\0'.repeat(2 * Math.ceil(RATE / 256))) }])
  s.key(60, 0.5)
  assert.ok(s.render(20).peaks[1] > 0.02)
  s.key(60, 0)
  s.render(1200)
  assert.ok(s.render(20).peaks[1] < 0.001)
})

test('the keys of a held note end where they began', () => {
  const keys = createLayerKeys()
  keys.set(Float64Array.of(2, 0, 127, 1, 127, 5, 3, 0, 59, 1, 127, 0))
  assert.deepEqual(keys.key(50, 1, true), [[2, 55, 1, true], [3, 50, 1, true]])
  keys.set(new Float64Array(0))
  assert.deepEqual(keys.key(50, 0, false), [[2, 55, 0, false], [3, 50, 0, false]])
})
