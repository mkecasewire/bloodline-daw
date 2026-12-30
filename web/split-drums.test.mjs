// A drum machine that is split must sound as before: an imported drum rack is split with a click in the real app, and the
// real engine plays the song before and after.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { chunks, instantiate, lend, planSamples, pull } from './wasm.js'

const RATE = 8000
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await wasm('engine')
const x = instantiate(await wasm('app'))
const encode = (value) => new TextEncoder().encode(value)
const v = (name, value) => `<${name} Value="${value}" />`
const set = (name, value) => `<${name}>${v('Manual', value)}</${name}>`

/** A tone that dies away over a second, another one for each file. */
const tone = (n) => Float32Array.from({ length: RATE }, (_, i) => 0.7 * Math.sin(i * (0.05 + n * 0.07)) * Math.exp(-i / 2500))

const branch = (name, key, choke, gain) => `<DrumBranch><Name>${v('UserName', name)}</Name><DeviceChain><MidiToAudioDeviceChain><Devices><OriginalSimpler>${set('On', true)}<Player><MultiSampleMap><SampleParts><MultiSamplePart>${v('Selection', true)}<SampleRef><FileRef>${v('Path', `D:/${name}.wav`)}</FileRef>${v('DefaultDuration', RATE)}${v('DefaultSampleRate', RATE)}</SampleRef>${v('RootKey', 60)}${v('SampleStart', 0)}${v('SampleEnd', RATE)}</MultiSamplePart></SampleParts></MultiSampleMap></Player><Globals>${v('PlaybackMode', 1)}</Globals></OriginalSimpler></Devices></MidiToAudioDeviceChain></DeviceChain><MixerDevice>${set('Volume', gain)}${set('Panorama', 0)}</MixerDevice><BranchInfo>${v('ReceivingNote', 128 - key)}${v('SendingNote', 60)}${v('ChokeGroup', choke)}</BranchInfo></DrumBranch>`
const keyTrack = (key, times) => `<KeyTrack><Notes>${times.map((time) => `<MidiNoteEvent Time="${time}" Duration="0.25" Velocity="${70 + ((time * 40) % 50)}" />`).join('')}</Notes>${v('MidiKey', key)}</KeyTrack>`

const pads = [branch('Kick', 36, 0, 0.6), branch('Snare', 38, 0, 0.4), branch('Closed', 42, 1, 0.5), branch('Open', 46, 1, 0.5)].join('')
const clip = `<MidiClip>${v('CurrentStart', 0)}${v('CurrentEnd', 8)}<Loop>${v('LoopStart', 0)}${v('LoopEnd', 4)}${v('LoopOn', true)}</Loop><Notes><KeyTracks>${keyTrack(36, [0, 1.5, 2])}${keyTrack(38, [1, 3, 3.5])}${keyTrack(42, [0.5, 1.75, 2.5])}${keyTrack(46, [0.25, 1.5, 2.25])}</KeyTracks></Notes></MidiClip>`
const xml = `<Ableton><LiveSet><Tracks><MidiTrack Id="9"><Name>${v('UserName', 'Kit')}</Name><DeviceChain><Mixer>${set('Volume', 0.7)}${set('Pan', 0.3)}</Mixer><MainSequencer><ClipTimeable><ArrangerAutomation><Events>${clip}</Events></ArrangerAutomation></ClipTimeable></MainSequencer><DeviceChain><Devices><DrumGroupDevice>${set('On', true)}<Branches>${pads}</Branches></DrumGroupDevice><Reverb>${set('On', true)}</Reverb></Devices></DeviceChain></DeviceChain></MidiTrack></Tracks></LiveSet></Ableton>`

const h = x.open_surface(1440, 900, 0)
const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
const json = (name) => JSON.parse(new TextDecoder().decode(read(name, Uint8Array)))
const plan = () => pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
const header = x.blood_alloc(128, 16) >>> 0
let now = 0n
function step(kind = 0, mods = 0, a = 0, b = 0) {
  now += 16_666_667n
  assert.ok(x.step_surface(h, now, kind, mods, a, b, header, 32))
}

/** The middle of the control with this name, as the browser reads it for screen readers. */
function control(name) {
  const plane = (read, stride, most) => {
    const ptr = x.blood_alloc(stride * most, 16) >>> 0
    const count = read(h, ptr, most)
    const bytes = new Uint8Array(x.memory.buffer, ptr, stride * count).slice()
    x.blood_free(ptr, stride * most)
    return bytes
  }
  const cells = plane(x.read_surface_controls, STRIDE.control, 1000)
  const names = plane(x.read_surface_names, 1, 40000)
  const data = new DataView(cells.buffer)
  for (let at = 0; at < cells.length; at += STRIDE.control) {
    const from = data.getUint32(at + A11Y.labelAt, true)
    if (new TextDecoder().decode(names.subarray(from, from + data.getUint32(at + A11Y.labelLen, true))) !== name) continue
    const [left, top, w, tall] = [0, 4, 8, 12].map((k) => data.getFloat32(at + A11Y.x + k, true))
    return [left + w / 2, top + tall / 2]
  }
  assert.fail(`no control ${name}`)
}

function click(name) {
  const [left, top] = control(name)
  for (const kind of [3, 4, 5]) step(kind, 0, Math.round(left * 16), Math.round(top * 16))
  now += 1_000_000_000n
  step()
}

const samples = new Map()

function render(words, size) {
  const engine = new Engine(engineModule, RATE)
  for (const id of planSamples(words)) {
    const channels = [samples.get(id)]
    assert.ok(engine.begin(id, 1, RATE))
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  assert.equal(lend(engine.x, [words], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  engine.x.bl_play(engine.handle, 0)
  const frames = 5 * RATE
  const heard = new Float32Array(2 * (frames + size))
  const ptr = engine.x.blood_alloc(size * 8, 16) >>> 0
  for (let at = 0; at < frames; at += size) {
    engine.x.bl_render(engine.handle, ptr, size, ptr + size * 4, size)
    heard.set(new Float32Array(engine.x.memory.buffer, ptr, size * 2), at * 2)
  }
  return heard
}

/** Imports the rack, puts a bend under its notes, and returns the plans before and after it is split with the mouse. */
function split(bend) {
  assert.ok(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
  const ids = json('app_live_needs').sources.map((_, n) => {
    const data = tone(n)
    const id = lend(x, [encode(`Tone ${n}`)], (name, length) => x.app_import_begin(h, name, length, RATE, 1, RATE))
    lend(x, [data], (ptr, length) => x.app_import_feed(h, id, ptr, length, ptr, length))
    samples.set(id, data)
    return id
  })
  assert.equal(ids.length, 4)
  assert.ok(lend(x, [Uint32Array.from(ids)], (ptr, length) => x.app_live_build(h, ptr, length)))
  const saved = json('app_save')
  for (const list of saved.notes) list.bend = bend
  assert.ok(lend(x, [encode(JSON.stringify(saved))], (ptr, length) => x.app_load(h, ptr, length)))
  step()
  const before = plan()
  click('Close')
  click('Kit menu')
  click('Layers and drums')
  click('Split all drums')
  const { tracks } = json('app_save').project
  assert.deepEqual(tracks.map((track) => track.kind), [1, 0, 0, 0])
  return [before, plan()]
}

/** The loudest sample of a song, and of its difference to another one. */
function compare(before, after, size) {
  const [a, b] = [render(before, size), render(after, size)]
  const top = (value) => a.reduce((most, _, i) => Math.max(most, Math.abs(value(i))), 0)
  return { peak: top((i) => a[i]), off: top((i) => a[i] - b[i]) }
}

test('a split drum machine sounds as before, in blocks of any size', () => {
  const plans = split([])
  for (const size of [128, 333, 4096]) {
    const { peak, off } = compare(...plans, size)
    assert.ok(peak > 0.05, `peak ${peak}`)
    assert.ok(off < 1e-6, `differs by ${off} in blocks of ${size}`)
  }
})

test('a bend reaches every drum after the split', () => {
  // The engine moves a bend in steps that begin at the notes of a track, so the tracks take it in other steps.
  const { off } = compare(...split([0, 0, 1, 0.8, 3, -0.5]), 128)
  assert.ok(off < 0.003, `differs by ${off}`)
  assert.ok(compare(split([])[0], split([0, 0, 1, 0.8, 3, -0.5])[1], 128).off > 0.1)
})
