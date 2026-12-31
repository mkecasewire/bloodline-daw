import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { abletonArchive, liveXml } from './ableton-export.js'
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

test('a wheel with a bent line keeps its course in a set', () => {
  const list = { id: 2, notes: [0, 1, 60, 1, 0], bend: [0, 0, 1, 1], bows: [0, 0, 0.25] }
  const project = { ...saved.project, clips: [{ ...clip, track: 2, sample: 2, tempo: 60 }] }
  const xml = liveXml({ ...saved, project, notes: [list] }, new Map())
  const values = [...xml.matchAll(/<PerNoteEvent TimeOffset="(.*?)" Value="(.*?)"/g)].map((m) => +m[2])
  // Two semitones are 341, and half way it has gone 1 / (e^1.5 + 1) of that.
  assert.equal(values.at(-1), 341)
  assert.equal(values[4], Math.round(8192 / 24 / (Math.exp(1.5) + 1)))
})
