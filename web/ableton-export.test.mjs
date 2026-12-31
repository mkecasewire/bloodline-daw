import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { abletonArchive, liveCounts, liveXml } from './ableton-export.js'
import { indexDawproject, readDawprojectEntry } from './dawproject-import.js'
import { liveStems } from './stems.js'
import { instantiate, lend, pull } from './wasm.js'

const track = { id: 1, name: 'A & B', colour: 7, gain: 0.75, pan: -0.5, group: 4,
  sends: [{ id: 6, to: 3, gain: 0.3 }], lanes: [
    { target: 0, param: 0, points: [{ beat: 0, value: 0.75 }, { beat: 2, value: 1 }] },
    { target: 6, param: 0, points: [{ beat: 0, value: 0.3 }, { beat: 4, value: 0.6 }] },
  ] }
const clip = { track: 1, sample: 1, name: 'Cut', start: 1, offset: 0.2, dur: 0.5, tempo: 120, pitch: -1.5, gain: 0.4, fade_in: 0.1 }
const saved = {
  project: {
    name: 'Example', master_gain: 1, bpm: [{ beat: 0, bpm: 120 }, { beat: 8, bpm: 90, ramp: true }],
    beats_per_bar: [{ bar: 0, beats: 4 }, { bar: 2, beats: 6, value: 8 }],
    markers: [{ beat: 4, name: 'Verse <2>' }], loop_start: 4, loop_end: 8, loop_on: true,
    tracks: [track, { id: 2, name: 'Bass', gain: 1 }, { id: 3, name: 'Echo', kind: 2, gain: 1 }, { id: 4, name: 'Band', kind: 1, gain: 1 }],
    clips: [clip, { ...clip, start: 3 }, { ...clip, track: 2, name: 'Notes', sample: 2, tempo: 60, start: 0, offset: 0, dur: 4 }],
  },
  notes: [{ id: 2, notes: [1, 0.5, 42, 0.8, 0] }],
  samples: [{ id: 1, name: 'Mic.wav' }],
}
const sample = () => ({ rate: 8000, channels: [new Float32Array(8000)] })

test('Live ZIP keeps one copy per recording, unique ids, linked automation and a muted render', async () => {
  const render = async () => ({ blob: new Blob([new Uint8Array(32044)]), frames: 8000, rate: 8000 })
  const { blob } = await abletonArchive({ saved, sample, render })
  const { entries } = await indexDawproject(blob)
  assert.deepEqual([...entries.keys()], ['Example.als', 'Samples/Imported/1 Mic.wav', 'Samples/Imported/2 Bass (sound).wav'])
  const wav = await readDawprojectEntry(blob, entries.get('Samples/Imported/1 Mic.wav'))
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF')
  const xml = gunzipSync(await readDawprojectEntry(blob, entries.get('Example.als'))).toString()
  assert.match(xml, /A &amp; B/)
  assert.match(xml, /Verse &lt;2&gt;/)
  assert.match(xml, /Bass \(sound\)[^]*?<Speaker><Manual Value="false"/)
  const ids = [...xml.matchAll(/ Id="(\d+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  const targets = [...xml.matchAll(/<PointeeId Value="(\d+)"/g)]
  assert.equal(targets.length, 4)
  for (const [, id] of targets) assert.ok(xml.includes(`<AutomationTarget Id="${id}">`))
})

test('a transposed recording keeps its one-second offset and two-second duration', () => {
  const recording = { ...clip, tempo: 0, pitch: 7, offset: 1, dur: 2 }
  const project = { ...saved.project, bpm: 120, clips: [recording] }
  const files = new Map([[1, { path: 'Mic.wav', frames: 80000, rate: 8000, size: 320044 }]])
  const xml = liveXml({ ...saved, project }, files)
  const audio = xml.match(/<AudioClip\b[^]*?<\/AudioClip>/)[0]
  assert.match(audio, /<IsWarped Value="true"/)
  assert.match(audio, /<WarpMode Value="4"/)
  assert.match(audio, /<PitchCoarse Value="7"/)
  // At 120 BPM each second of the original recording spans two beats.
  assert.match(audio, /SecTime="0" BeatTime="0"/)
  assert.match(audio, /SecTime="10" BeatTime="20"/)
  assert.match(audio, /<LoopStart Value="2"/)
  assert.match(audio, /<StartRelative Value="0"/)
  assert.match(audio, /<LoopEnd Value="6"/)
  assert.match(audio, /<CurrentStart Value="1"/)
  assert.match(audio, /<CurrentEnd Value="5"/)
})

test('a muted clip is switched off in Live', () => {
  const [mic, again, notes] = saved.project.clips
  const project = { ...saved.project, clips: [{ ...mic, mute: true }, again, { ...notes, mute: true }] }
  const xml = liveXml({ ...saved, project }, new Map([[1, { path: 'Mic.wav', frames: 8000, rate: 8000, size: 32044 }]]))
  assert.deepEqual([...xml.matchAll(/<Disabled Value="(\w+)"/g)].map(([, off]) => off), ['true', 'false', 'true'])
})

test('a clip without a colour of its own has that of its track', () => {
  const files = new Map([[1, { path: 'Mic.wav', frames: 8000, rate: 8000, size: 32044 }]])
  const xml = liveXml({ ...saved, project: { ...saved.project, clips: [clip, { ...clip, colour: 3 }] } }, files)
  const colours = [...xml.matchAll(/<AudioClip\b[^]*?<Color Value="(\d+)"/g)].map((m) => m[1])
  // Colour 7, that of the track, is Live's 0, and 3 is 4.
  assert.deepEqual(colours, ['0', '4'])
})

test('a missing recording is named', async () => {
  await assert.rejects(abletonArchive({ saved, sample: () => null }), /Mic\.wav/)
})

test('the optional sound uses an isolated track from the real engine', async () => {
  const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
  const plan = Float64Array.from([2, 120, 4, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0.1, 1, 0, 0, 1, 0])
  const render = liveStems({ saved, plan, module, rate: 48000, sample: () => ({ rate: 48000, channels: [new Float32Array(4800).fill(0.5)] }) })
  const { blob, frames } = await render(1)
  assert.equal(frames, 4800)
  assert.ok(new DataView(await blob.arrayBuffer()).getFloat32(400, true) > 0)
})

test('an octave of the wheel and of a single note is in the notes of the set, and comes back', async () => {
  // The wheel goes up by 12 semitones in two beats, then stays. The third note goes down by 6 from its middle on.
  const list = { id: 2, notes: [0, 2, 60, 1, 0, 2, 1, 62, 1, 0, 3, 1, 64, 1, 0], bend: [0, 0, 2, 1], curves: [2, 3, 0, 0, 0, 0, 0.5, 0, 0.5, -6] }
  const project = { ...saved.project, bpm: 120, tracks: [{ id: 2, name: 'Bass', gain: 1, bend_range: 12 }], clips: [{ track: 2, name: 'Notes', sample: 2, tempo: 60, start: 0, offset: 0, dur: 4, gain: 1 }] }
  const xml = liveXml({ ...saved, project, notes: [list] }, new Map())
  const events = [...xml.matchAll(/<PerNoteEventList [^>]*NoteId="(\d+)" CC="-2">(.*?)<\/PerNoteEventList>/g)]
  assert.deepEqual(events.map(([, , x]) => [...x.matchAll(/TimeOffset="(.*?)" Value="(.*?)"/g)].map((m) => [+m[1], +m[2]])),
    [[[0, 0], [2, 2048]], [[0, 2048], [1, 2048]], [[0, 2048], [0.5, 2048], [0.5, 1024], [1, 1024]]])
  for (const [, id] of events) assert.equal(xml.match(new RegExp(`<MidiNoteEvent [^>]*NoteId="${id}"`, 'g')).length, 1)

  const x = await instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1280, 800, 0)
  const encode = (s) => new TextEncoder().encode(s)
  assert(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
  assert(lend(x, [new Uint32Array(0)], (ptr, n) => x.app_live_build(h, ptr, n)))
  const back = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(h, ptr, n))))
  assert.deepEqual(back.notes[0].curves, [0, 2, 0, 0, 0, 0, 2, 12, 1, 2, 0, 0, 0, 12, 1, 12, 2, 4, 0, 0, 0, 12, 0.5, 12, 0.5, 6, 1, 6])
})

test('slide and pressure of a single note, and those of the wheels, go into a set and come back', async () => {
  // The second note slides up and then down, and is pressed half. Under both, the modulation rises and the pressure falls.
  const list = { id: 2, notes: [0, 1, 60, 1, 0, 1, 2, 64, 1, 0], curves: [1, 0, 3, 1, 0, 0, 1, 1, 2, -1, 0, 64 / 127], modulation: [0, 0, 4, 1], pressure: [0, 1, 2, 0] }
  const project = { ...saved.project, bpm: 120, tracks: [{ id: 2, name: 'Bass', gain: 1 }], clips: [{ track: 2, name: 'Notes', sample: 2, tempo: 60, start: 0, offset: 0, dur: 4, gain: 1 }] }
  const xml = liveXml({ ...saved, project, notes: [list] }, new Map())
  const ids = [...xml.matchAll(/ Id="(\d+)"/g)].map((m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual([...xml.matchAll(/ CC="(.*?)"/g)].map((m) => m[1]), ['74', '-1'])

  const x = await instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1280, 800, 0)
  const encode = (s) => new TextEncoder().encode(s)
  assert(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
  assert(lend(x, [new Uint32Array(0)], (ptr, n) => x.app_live_build(h, ptr, n)))
  const [back] = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(h, ptr, n)))).notes
  assert.deepEqual(back.curves, [1, 0, 3, 2, 0, 0, 1, 1, 2, -1, 0, 0.5039, 2, 0.5039])
  assert.deepEqual([back.modulation, back.pressure.slice(0, 4)], [list.modulation, list.pressure])
})

test('a wheel with a bent line keeps its course in a set', () => {
  const list = { id: 2, notes: [0, 1, 60, 1, 0], bend: [0, 0, 1, 1], bows: [0, 0, 0.25] }
  const project = { ...saved.project, clips: [{ ...clip, track: 2, sample: 2, tempo: 60 }] }
  const xml = liveXml({ ...saved, project, notes: [list] }, new Map())
  const values = [...xml.matchAll(/<PerNoteEvent TimeOffset="(.*?)" Value="(.*?)"/g)].map((m) => +m[2])
  // Two semitones are 341, and half way it has gone 1 / (e^1.5 + 1) of that.
  assert.equal(values.at(-1), 341)
  assert.equal(values[4], Math.round(8192 / 24 / (Math.exp(1.5) + 1)))
})

test('each layer of a part is a track with its own notes in a Live group', async () => {
  const x = await instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const encode = (s) => new TextEncoder().encode(s)
  const read = (h, name) => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x[name](h, ptr, n))))
  const open = () => x.open_surface(1280, 800, 0)
  const h = open()
  const song = read(h, 'app_save')
  const row = { colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [], instrument: null, effects: [], lanes: [] }
  const layer = { of: 1, low: 0, high: 127, soft: 1, loud: 127, transpose: 0 }
  song.project.tracks = [
    { ...row, id: 1, name: 'Keys' }, { ...row, id: 2, name: 'High', layer: { ...layer, low: 60, transpose: 12 } },
    { ...row, id: 3, name: 'Hard', layer: { ...layer, soft: 100 } }, { ...row, id: 4, name: 'Quiet', mute: true, layer },
  ]
  song.notes = [{ id: 1, notes: [0, 1, 48, 1, 0, 1, 1, 72, 0.25, 0, 2, 2, 74, 1, 0] }]
  song.project.clips = [{ id: 5, track: 1, sample: 1, name: 'Source', start: 4, offset: 0, dur: 4, gain: 1, fade_in: 0, fade_out: 0, tempo: 60 }]
  song.project.next_id = 6
  assert(lend(x, [encode(JSON.stringify(song))], (ptr, n) => x.app_load(h, ptr, n)))
  const xml = liveXml(read(h, 'app_save_layers'), new Map())
  const other = open()
  assert(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(other, ...slices)))
  assert(lend(x, [new Uint32Array(0)], (ptr, n) => x.app_live_build(other, ptr, n)))
  const { project, notes } = read(other, 'app_save')
  assert.deepEqual(project.tracks.map((t) => t.name), ['Keys', 'Keys', 'High', 'Hard', 'Quiet'])
  assert(project.tracks.slice(1).every((t) => t.group === project.tracks[0].id))
  assert.deepEqual(project.tracks.map((t) => t.mute), [false, false, false, false, true])
  const heard = project.tracks.slice(1).map(({ id }) => {
    const c = project.clips.find((c) => c.track === id)
    const list = notes.find((l) => l.id === c.sample).notes
    return Array.from({ length: list.length / 5 }, (_, i) => [c.start - c.offset + list[5 * i], list[5 * i + 2]])
  })
  assert.deepEqual(heard, [[[4, 48], [5, 72], [6, 74]], [[5, 84], [6, 86]], [[4, 48], [6, 74]], [[4, 48], [5, 72], [6, 74]]])
})

test('bar 1 goes into a set as a locator and comes back', async () => {
  const x = await instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1280, 800, 0)
  const encode = (s) => new TextEncoder().encode(s)
  // The third bar begins on beat 6.5. Once a part begins there too.
  const beats_per_bar = [{ bar: 0, beats: 3, one: 2 }, { bar: 1, beats: 7, value: 8 }]
  for (const markers of [[], [{ beat: 6.5, name: 'Verse', colour: 0 }]]) {
    const xml = liveXml({ ...saved, project: { ...saved.project, beats_per_bar, markers, tracks: [], clips: [] }, notes: [] }, new Map())
    assert.match(xml, /<Time Value="6.5" \/><Name Value="Bar 1(: Verse)?" \/>/)
    assert(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
    assert(lend(x, [new Uint32Array(0)], (ptr, n) => x.app_live_build(h, ptr, n)))
    const { project } = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_save(h, ptr, n))))
    assert.deepEqual([project.beats_per_bar, (project.markers ?? []).map((m) => m.name)], [beats_per_bar, markers.map((m) => m.name)])
  }
  assert.match(liveCounts({ project: { beats_per_bar } }), /bar 1 is bar 3 there/)
  assert.equal(liveCounts({ project: { beats_per_bar: 4 } }), '')
})
