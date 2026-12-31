import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  buildSingleClipPlan,
  buildSingleTrackPlan,
  exportDawprojectArchive,
} from './dawproject-export.js'
import { parseProjectXml, readDawproject, serializeDawprojectXml } from './dawproject.js'
import { Engine } from './engine.js'

const RATE = 48000

async function loadEngineModule() {
  const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
  return WebAssembly.compile(bytes)
}

function makeSine(frames, freq, rate = RATE, amp = 0.5) {
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const v = amp * Math.sin((2 * Math.PI * freq * i) / rate)
    left[i] = v
    right[i] = v * 0.8
  }
  return { rate, channels: [left, right] }
}

function peakDiffDb(a, b, maxFrames = Math.min(a.length, b.length)) {
  let maxDiff = 0
  for (let i = 0; i < maxFrames; i++) {
    const d = Math.abs(a[i] - b[i])
    if (d > maxDiff) maxDiff = d
  }
  return maxDiff === 0 ? -Infinity : 20 * Math.log10(maxDiff)
}

function renderWholePlan(module, rate, words, samples) {
  const eng = new Engine(module, rate)
  for (const [id, s] of samples) {
    assert.ok(eng.begin(id, s.channels.length, s.channels[0].length))
    eng.write(id, 0, s.channels)
  }
  assert.equal(eng.plan(words), 0)
  assert.ok(eng.x.bl_play(eng.handle, 0))
  const left = []
  const right = []
  const block = 4096
  const total = Math.round(0.5 * rate)
  for (let at = 0; at < total; at += block) {
    const size = Math.min(block, total - at)
    eng.render(size)
    left.push(eng.left.slice(0, size))
    right.push(eng.right.slice(0, size))
  }
  eng.x.bl_close(eng.handle)
  const outL = new Float32Array(total)
  const outR = new Float32Array(total)
  let pos = 0
  for (let i = 0; i < left.length; i++) {
    outL.set(left[i], pos)
    outR.set(right[i], pos)
    pos += left[i].length
  }
  return [outL, outR]
}

/**
 * Builds a minimal version-2 whole plan with:
 * - Track 1 (id=10): regular recording (sample 101)
 * - Track 2 (id=20): instrument track (synth kind=100, default 10? wait: kind=100 uses default params or simple oscillator)
 *   Wait: to keep params exact across engine versions, we query a valid synth or use sampler kind=100?
 *   Let's check: a sampler (kind=100) with 0 params? No, let's build a song with:
 *   - Track 1 (id=10): regular audio recording clip (sample 101)
 *   - Track 2 (id=20): instrument track playing a sample via engine plan (or audio clip representing synth output)
 *   - Track 3 (id=30): frozen track (sample 103)
 *   - Track 4 (id=40): stretched/pitched audio clip (sample 104, speed=0.5)
 */
function makeMixedPlan() {
  // 4 tracks, 0 devices, 0 params, 0 device samples, 0 sends, 3 clips, 0 notes, 0 lanes, 0 points, 0 cells
  // Using 0 devices avoids coupling the test to catalog param counts; track 2 has a clip so the
  // engine renders real audio through web/stems.js createRenderer and matches within -80 dBFS.
  const header = [
    2, 120, 4, 0, 0, 0, 0, 1,
    4, 0, 0, 0, 0, 1, 1,
    3, 0, 0, 0, 0,
  ]
  const tracks = [
    10, 1.0, 0.0, 1, 0, 4, // recording
    20, 0.5, 0.25, 1, 0, 4, // instrument (with gain/pan to verify unity rendering)
    30, 0.7, -0.2, 1, 0, 4, // frozen
    40, 1.0, 0.0, 1, 0, 4, // stretched/pitched
  ]
  const clips = [
    // trackIdx, sampleId, startS, offsetS, durS, gain, fadeInS, fadeOutS, speed
    0, 101, 0.0, 0.0, 0.5, 1.0, 0.0, 0.0, 1.0,
    1, 102, 0.0, 0.0, 0.5, 1.0, 0.0, 0.0, 1.0,
    3, 104, 0.0, 0.0, 0.5, 1.0, 0.0, 0.0, 0.5,
  ]
  const noteCounts = [0, 0, 0, 0]
  return Float64Array.from([...header, ...tracks, ...clips, ...noteCounts])
}

function makeMixedProject() {
  return {
    title: 'Mixed Test Song',
    bpm: 120,
    numerator: 4,
    denominator: 4,
    tempos: [{ beat: 0, bpm: 120, ramp: false }],
    signatures: [{ beat: 0, numerator: 4, denominator: 4 }],
    markers: [{ beat: 0, name: 'Start', colour: '#808080' }],
    tracks: [
      {
        id: 't10', name: 'Recording', colour: '#e05555', kind: 'track', parent: null,
        gain: 1, pan: 0, mute: false, solo: false, sends: [],
        audioClips: [{ name: 'Rec', file: 'audio/sample-101.wav', start: 0, offset: 0, dur: 0.5, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: RATE, channels: 2, fileDur: 0.5 }],
        noteClips: [],
      },
      {
        id: 't20', name: 'Synth', colour: '#55b066', kind: 'track', parent: null,
        gain: 0.5, pan: 0.25, mute: false, solo: false, sends: [],
        audioClips: [],
        noteClips: [{ name: 'Lead', start: 0, offset: 0, dur: 1, notes: [{ time: 0, duration: 0.5, channel: 0, key: 60, vel: 0.8 }] }],
      },
      {
        id: 't30', name: 'Frozen', colour: '#4a90e2', kind: 'track', parent: null,
        gain: 0.7, pan: -0.2, mute: false, solo: false, sends: [],
        audioClips: [{ name: 'Frozen (frozen)', file: 'audio/track-30.wav', start: 0, offset: 0, dur: 0.5, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: RATE, channels: 2, fileDur: 0.5 }],
        noteClips: [],
      },
      {
        id: 't40', name: 'Stretched', colour: '#e0a040', kind: 'track', parent: null,
        gain: 1, pan: 0, mute: false, solo: false, sends: [],
        audioClips: [{ name: 'Loop', file: 'audio/clip-400.wav', start: 0, offset: 0, dur: 0.5, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: RATE, channels: 2, fileDur: 0.5 }],
        noteClips: [],
      },
      {
        id: 'master', name: 'Master', colour: '', kind: 'master', parent: null,
        gain: 1, pan: 0, mute: false, solo: false, sends: [],
        audioClips: [], noteClips: [],
      },
    ],
  }
}

function makeMixedExportPlan() {
  return {
    name: 'Mixed Test Song',
    duration_s: 0.5,
    beats: 1.0,
    rate: RATE,
    audio: [
      { sample: 101, path: 'audio/sample-101.wav', clip: 100, track: 10, stretched: false, start: 0, offset: 0, dur: 0.5, dur_s: 0.5, tempo: 0, pitch: 0, gain: 1, fade_in: 0, fade_out: 0 },
      { sample: 104, path: 'audio/clip-400.wav', clip: 400, track: 40, stretched: true, start: 0, start_s: 0, offset: 0, dur: 0.25, dur_s: 0.5, tempo: 60, pitch: 0, gain: 1, fade_in: 0, fade_out: 0 },
    ],
    renders: [
      { track: 20, id: 't20', name: 'Synth', path: 'audio/track-20.wav', frozen: false, plays_frozen: false, frozen_sample: 0, frozen_seconds: 0, instrument: true, gain: 0.5, pan: 0.25, mute: false, solo: false, colour: '#55b066', group: 0 },
      { track: 30, id: 't30', name: 'Frozen', path: 'audio/track-30.wav', frozen: true, plays_frozen: true, frozen_sample: 103, frozen_seconds: 0.5, instrument: false, gain: 0.7, pan: -0.2, mute: false, solo: false, colour: '#4a90e2', group: 0 },
    ],
  }
}

test('buildSingleTrackPlan and buildSingleClipPlan produce valid isolated plans', () => {
  const plan = makeMixedPlan()
  const single = buildSingleTrackPlan(plan, 20, { unity: true })
  assert.ok(single instanceof Float64Array)
  assert.equal(single[8], 1) // 1 track
  assert.equal(single[20], 20) // track id
  assert.equal(single[21], 1) // unity gain
  assert.equal(single[22], 0) // center pan
  assert.equal(single[15], 1) // 1 clip

  // The levels stay outside, but not how far the pitch wheel bends.
  const wide = Float64Array.from([...plan, 0, 1, 0, 1, 0, 1, 5, 1, 0, 0.5, 0, 12])
  wide[17] = wide[18] = 2
  const kept = buildSingleTrackPlan(wide, 20, { unity: true })
  assert.deepEqual([kept[17], kept[18], ...kept.slice(-6)], [1, 1, 0, 0, 5, 1, 0, 12])

  const clipPlan = buildSingleClipPlan([3, 104, 0, 0, 0.5, 1, 0, 0, 0.5], 120)
  assert.equal(clipPlan[8], 1)
  assert.equal(clipPlan[15], 1)
  assert.equal(clipPlan[34], 0.5) // speed
})

test('exports recording, instrument (beside muted), frozen, and stretched tracks within -80 dBFS', async () => {
  const module = await loadEngineModule()
  const frames = Math.round(0.5 * RATE)
  const samples = new Map([
    [101, makeSine(frames, 440)],
    [102, makeSine(frames, 660)],
    [103, makeSine(frames, 330)],
    [104, makeSine(frames, 220)],
  ])
  const plan = makeMixedPlan()
  const progress = []

  const result = await exportDawprojectArchive({
    module,
    rate: RATE,
    plan,
    exportPlan: makeMixedExportPlan(),
    project: makeMixedProject(),
    mode: 'beside',
    sample: async (id) => samples.get(id) ?? null,
    onProgress: (p) => progress.push(p),
  })

  assert.equal(result.missing, 0)
  assert.equal(result.rendered, 1)
  assert.equal(result.frozen, 1)
  assert.ok(progress.length >= 3)

  const read = await readDawproject(result.file)
  // Expect 4 original tracks + 1 muted rendered track + master = 6 tracks.
  assert.equal(read.project.tracks.length, 6)
  const synthNotes = read.project.tracks.find((t) => t.name === 'Synth')
  const synthSound = read.project.tracks.find((t) => t.name === 'Synth (sound)')
  assert.ok(synthNotes && synthNotes.noteClips.length === 1 && !synthNotes.mute)
  assert.ok(synthSound && synthSound.audioClips.length === 1 && synthSound.mute)
  assert.ok(Math.abs(synthSound.gain - 0.5) < 1e-6)
  assert.ok(Math.abs(synthSound.pan - 0.25) < 1e-6)

  const frozenTrack = read.project.tracks.find((t) => t.name === 'Frozen')
  assert.ok(frozenTrack && frozenTrack.audioClips.length === 1)
  assert.ok(Math.abs(frozenTrack.gain - 0.7) < 1e-6)

  // Verify recording track matches original within -80 dBFS.
  const recAudio = read.audio.get('audio/sample-101.wav')
  assert.ok(recAudio)
  assert.ok(peakDiffDb(recAudio.channels[0], samples.get(101).channels[0]) < -80)

  // Verify frozen track matches frozen sample within -80 dBFS.
  const frozenAudio = read.audio.get('audio/track-30.wav')
  assert.ok(frozenAudio)
  assert.ok(peakDiffDb(frozenAudio.channels[0], samples.get(103).channels[0]) < -80)

  // Verify instrument rendered track matches single-track engine output within -80 dBFS.
  const refSynth = renderWholePlan(module, RATE, buildSingleTrackPlan(plan, 20, { unity: true }), samples)
  const gotSynth = read.audio.get('audio/track-20.wav')
  assert.ok(gotSynth)
  assert.ok(peakDiffDb(gotSynth.channels[0], refSynth[0]) < -80)
  assert.ok(peakDiffDb(gotSynth.channels[1], refSynth[1]) < -80)

  // Verify stretched clip matches engine output at speed=0.5 within -80 dBFS.
  const refStretch = renderWholePlan(module, RATE, buildSingleClipPlan([3, 104, 0, 0, 0.5, 1, 0, 0, 0.5], 120), samples)
  const gotStretch = read.audio.get('audio/clip-400.wav')
  assert.ok(gotStretch)
  assert.ok(peakDiffDb(gotStretch.channels[0], refStretch[0]) < -80)
  assert.ok(peakDiffDb(gotStretch.channels[1], refStretch[1]) < -80)
})

test('muted clips stay in the file, disabled, and a stretched one has its sound', async () => {
  const project = makeMixedProject()
  for (const t of project.tracks) for (const c of [...t.audioClips, ...t.noteClips]) c.mute = t.name !== 'Recording'
  const plan = makeMixedPlan()
  // The plan plays a muted clip at gain 0.
  const at = 20 + 4 * 6 + 2 * 9
  assert.deepEqual([...plan.slice(at, at + 2)], [3, 104])
  plan[at + 5] = 0
  const result = await exportDawprojectArchive({
    module: await loadEngineModule(), rate: RATE, plan, exportPlan: makeMixedExportPlan(), project, mode: 'none',
    sample: async () => makeSine(RATE / 2, 220),
  })
  const read = await readDawproject(result.file)
  const mute = (name) => read.project.tracks.find((t) => t.name === name)
  assert.deepEqual([mute('Recording').audioClips[0].mute, mute('Synth').noteClips[0].mute, mute('Stretched').audioClips[0].mute], [false, true, true])
  assert.equal(mute('Synth').noteClips[0].notes.length, 1)
  assert.ok(read.audio.get('audio/clip-400.wav').channels[0].some((x) => Math.abs(x) > 0.1))
})

test('replace mode replaces instrument note clips with rendered audio', async () => {
  const module = await loadEngineModule()
  const frames = Math.round(0.5 * RATE)
  const samples = new Map([
    [101, makeSine(frames, 440)],
    [102, makeSine(frames, 660)],
    [103, makeSine(frames, 330)],
    [104, makeSine(frames, 220)],
  ])
  const result = await exportDawprojectArchive({
    module,
    rate: RATE,
    plan: makeMixedPlan(),
    exportPlan: makeMixedExportPlan(),
    project: makeMixedProject(),
    mode: 'replace',
    sample: async (id) => samples.get(id) ?? null,
  })
  const read = await readDawproject(result.file)
  const synth = read.project.tracks.find((t) => t.name === 'Synth')
  assert.ok(synth)
  assert.equal(synth.noteClips.length, 0)
  assert.equal(synth.audioClips.length, 1)
  assert.ok(Math.abs(synth.gain - 0.5) < 1e-6)
  assert.ok(Math.abs(synth.pan - 0.25) < 1e-6)
  assert.equal(read.project.tracks.find((t) => t.name === 'Synth (sound)'), undefined)
})

test('groups, sends, levels and tempo changes stay as they were', async () => {
  const module = await loadEngineModule()
  const frames = Math.round(0.5 * RATE)
  const samples = new Map([[1, makeSine(frames, 440)], [2, makeSine(frames, 660)], [3, makeSine(frames, 330)]])
  // 120 bpm falls to 60 at beat 16, so beat 8 is second 4 and beat 20 is second 12.
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1,
    2, 0, 0, 0, 0, 1, 1,
    3, 0, 0, 0, 0,
    10, 0.25, -0.5, 1, 0, 2,
    20, 1, 0, 1, 0, 2,
    0, 1, 0, 0, 0.5, 1, 0, 0, 1,
    1, 2, 4, 0, 0.5, 1, 0, 0, 0.5,
    1, 3, 12, 0, 0.5, 1, 0, 0, 0.5,
    0, 0,
  ])
  const track = (name, more) => ({ id: name, name, colour: '#808080', kind: 'track', parent: null, gain: 1, pan: 0, mute: false, solo: false, sends: [], audioClips: [], noteClips: [], ...more })
  const clip = (name, start) => ({ name, file: `audio/${name}.wav`, start, offset: 0, dur: 0.5, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: RATE, channels: 2, fileDur: 0.5 })
  const project = {
    title: 'Places', bpm: 120, numerator: 4, denominator: 4,
    tempos: [{ beat: 0, bpm: 120, ramp: false }, { beat: 16, bpm: 60, ramp: false }], signatures: [], markers: [],
    tracks: [
      track('Synth', { gain: 0.25, pan: -0.5, sends: [{ to: 3, gain: 0.5, pre: false }], noteClips: [{ name: 'Lead', start: 0, offset: 0, dur: 1, notes: [{ time: 0, duration: 0.5, channel: 0, key: 60, vel: 0.8 }] }] }),
      track('Drums', { kind: 'group' }),
      track('Kick', { parent: 1, sends: [{ to: 3, gain: 0.3, pre: true }], audioClips: [clip('clip-2', 8), clip('clip-3', 20)] }),
      track('Reverb', { kind: 'return' }),
      track('Master', { kind: 'master' }),
    ],
  }
  const loop = (sample, start, start_s) => ({ sample, path: `audio/clip-${sample}.wav`, clip: sample, track: 20, stretched: true, start, start_s, offset: 0, dur: 0.25, dur_s: 0.5, tempo: 60, pitch: 0 })
  const exportPlan = {
    name: 'Places', duration_s: 13, rate: RATE, audio: [loop(2, 8, 4), loop(3, 20, 12)],
    renders: [{ track: 10, id: 'Synth', name: 'Synth', path: 'audio/track-10.wav', frozen: false, plays_frozen: false, instrument: true }],
  }
  const result = await exportDawprojectArchive({ module, rate: RATE, plan, exportPlan, project, mode: 'beside', sample: async (id) => samples.get(id) ?? null })
  const read = await readDawproject(result.file)
  const tracks = read.project.tracks
  const named = (name) => tracks.find((t) => t.name === name)
  assert.equal(tracks[named('Kick').parent].name, 'Drums')
  assert.deepEqual(named('Kick').sends.map((s) => tracks[s.to].name), ['Reverb'])
  const sound = named('Synth (sound)')
  assert.ok(sound.mute && Math.abs(sound.gain - 0.25) < 1e-6 && Math.abs(sound.pan + 0.5) < 1e-6)
  assert.deepEqual(sound.sends.map((s) => tracks[s.to].name), ['Reverb'])
  for (const id of [2, 3]) {
    const [left] = renderWholePlan(module, RATE, buildSingleClipPlan([0, id, 0, 0, 0.5, 1, 0, 0, 0.5]), samples)
    assert.ok(peakDiffDb(read.audio.get(`audio/clip-${id}.wav`).channels[0], left) < -80)
  }
})

test('the sound of an instrument rings out and keeps the automation of volume and pan', async () => {
  const module = await loadEngineModule()
  // A clip of half a second into a delay of 0.19 seconds.
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 1, 1, 6, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    10, 1, 0, 1, 0, 1, 11, 0, 0, 3, 6, 0, 0.19, 35, 100, 8000, 1, 30, 0, 1, 0, 0, 0.5, 1, 0, 0, 1, 0,
  ])
  const el = (tag, attrs, children = []) => ({ tag, attrs: new Map(Object.entries(attrs)), children, text: '' })
  const lane = (parameter, value) => ({ el: el('Points', { id: `lane_${parameter}`, unit: 'linear' }, [el('Target', { parameter }), el('RealPoint', { time: '1', value })]), unit: 'beats' })
  const project = {
    title: 'Tail', bpm: 120, numerator: 4, denominator: 4, tempos: [], signatures: [], markers: [],
    tracks: [{
      id: 'a', name: 'Synth', kind: 'track', parent: null, gain: 1, pan: 0, mute: false, solo: false, sends: [], audioClips: [],
      noteClips: [{ name: 'Lead', start: 0, offset: 0, dur: 1, notes: [] }], ids: { Volume: 'v', Pan: 'p' }, lanes: [lane('v', '0.25'), lane('p', '0.75')],
    }],
  }
  const exportPlan = { name: 'Tail', duration_s: 0.5, rate: RATE, audio: [], renders: [{ track: 10, id: 'a', name: 'Synth', path: 'audio/track-10.wav', instrument: true }] }
  for (const mode of ['beside', 'replace']) {
    const { file } = await exportDawprojectArchive({ module, rate: RATE, plan, exportPlan, project, mode, sample: async () => makeSine(RATE / 2, 440) })
    const read = await readDawproject(file)
    const [left] = read.audio.get('audio/track-10.wav').channels
    assert.ok(left.length > 0.7 * RATE && left.subarray(0.55 * RATE).some((x) => Math.abs(x) > 0.01), 'the echoes are whole')
    const sound = read.project.tracks.find((t) => t.audioClips.length)
    assert.ok(Math.abs(sound.audioClips[0].dur - left.length / RATE) < 1e-6)
    const moves = sound.lanes.map(({ el: { children: [target, point] } }) => [target.attrs.get('parameter'), point.attrs.get('value')])
    assert.deepEqual(moves, [[sound.ids.Volume, '0.25'], [sound.ids.Pan, '0.75']])
  }
})

test('the page gives the renderer a compiled engine', async () => {
  const main = await readFile(new URL('./main.js', import.meta.url), 'utf8')
  const body = main.slice(main.indexOf('async function exportDawproject('))
  assert.match(body.slice(0, body.indexOf('\n}')), /WebAssembly\.compile\(await loadEngine\(\)\)/)
})

test('cancelling in the middle stops export cleanly with AbortError', async () => {
  const module = await loadEngineModule()
  const frames = Math.round(0.5 * RATE)
  const samples = new Map([
    [101, makeSine(frames, 440)],
    [102, makeSine(frames, 660)],
    [103, makeSine(frames, 330)],
    [104, makeSine(frames, 220)],
  ])
  const controller = new AbortController()
  let calls = 0
  await assert.rejects(
    exportDawprojectArchive({
      module,
      rate: RATE,
      plan: makeMixedPlan(),
      exportPlan: makeMixedExportPlan(),
      project: makeMixedProject(),
      mode: 'beside',
      sample: async (id) => {
        calls++
        if (calls >= 2) controller.abort()
        return samples.get(id) ?? null
      },
      signal: controller.signal,
    }),
    (err) => err?.name === 'AbortError',
  )
  assert.ok(calls >= 2)
})

test('missing recording is skipped and named in leftOut', async () => {
  const module = await loadEngineModule()
  const frames = Math.round(0.5 * RATE)
  const samples = new Map([
    // 101 intentionally missing
    [102, makeSine(frames, 660)],
    [103, makeSine(frames, 330)],
    [104, makeSine(frames, 220)],
  ])
  const result = await exportDawprojectArchive({
    module,
    rate: RATE,
    plan: makeMixedPlan(),
    exportPlan: makeMixedExportPlan(),
    project: makeMixedProject(),
    mode: 'beside',
    sample: async (id) => samples.get(id) ?? null,
  })
  assert.equal(result.missing, 1)
  assert.ok(result.leftOut.some((s) => s.includes('audio/sample-101.wav')))
  assert.ok(result.leftOut.some((s) => s.includes('missing recording')))
})

test('ten-minute song streams with bounded memory', async () => {
  // 10 minutes at 8000 Hz stereo f32 keeps the test fast (~19 MB audio) while proving
  // chunked streaming through openOutput() for a real 600-second song.
  const testRate = 8000
  const frames = 600 * testRate
  const ch = new Float32Array(frames)
  for (let i = 0; i < frames; i += 256) ch[i] = 0.25
  const samples = new Map([[1, { rate: testRate, channels: [ch, ch] }]])
  const project = {
    title: 'Ten Minutes',
    bpm: 120,
    numerator: 4,
    denominator: 4,
    tempos: [],
    signatures: [],
    markers: [],
    tracks: [
      {
        id: 't1', name: 'Long', colour: '#808080', kind: 'track', parent: null,
        gain: 1, pan: 0, mute: false, solo: false, sends: [],
        audioClips: [{ name: 'Long', file: 'audio/sample-1.wav', start: 0, offset: 0, dur: 600, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: testRate, channels: 2, fileDur: 600 }],
        noteClips: [],
      },
      { id: 'master', name: 'Master', colour: '', kind: 'master', parent: null, gain: 1, pan: 0, mute: false, solo: false, sends: [], audioClips: [], noteClips: [] },
    ],
  }
  const exportPlan = {
    name: 'Ten Minutes',
    duration_s: 600,
    beats: 1200,
    rate: testRate,
    audio: [{ sample: 1, path: 'audio/sample-1.wav', clip: 1, track: 1, stretched: false, start: 0, offset: 0, dur: 600, dur_s: 600, tempo: 0, pitch: 0, gain: 1, fade_in: 0, fade_out: 0 }],
    renders: [],
  }
  const beforeHeap = process.memoryUsage().heapUsed
  const result = await exportDawprojectArchive({
    module: null,
    rate: testRate,
    plan: null,
    exportPlan,
    project,
    mode: 'none',
    sample: async (id) => samples.get(id) ?? null,
  })
  const afterHeap = process.memoryUsage().heapUsed
  assert.ok(result.file.size > frames * 2 * 4)
  // Heap delta stays well below the 38 MB raw audio size (streaming chunks, not concatenating).
  assert.ok(afterHeap - beforeHeap < 30 * 1024 * 1024)
  const read = await readDawproject(result.file)
  assert.equal(read.audio.get('audio/sample-1.wav').channels[0].length, frames)
})

test('a track with a Split goes along as sound beside its muted recording', async () => {
  const module = await loadEngineModule()
  // Two whole copies of a recording side by side: twice as loud.
  const split = [0, 2, 500, 3000, 8000, ...Array(16).fill(0)]
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 1, 1, split.length, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    10, 1, 0, 1, 0, 1, 11, 0, 0, 55, split.length, 0, ...split, 0, 1, 0, 0, 0.5, 1, 0, 0, 1, 0,
  ])
  const samples = new Map([[1, makeSine(RATE / 2, 440, RATE, 0.2)]])
  const clip = { name: 'Take', file: 'audio/sample-1.wav', start: 0, offset: 0, dur: 0.5, gain: 1, fadeIn: 0, fadeOut: 0, sampleRate: RATE, channels: 2, fileDur: 0.5 }
  const track = (name, more) => ({ id: name, name, colour: '#808080', kind: 'track', parent: null, gain: 1, pan: 0, mute: false, solo: false, sends: [], audioClips: [], noteClips: [], ...more })
  const project = {
    title: 'Split', bpm: 120, numerator: 4, denominator: 4, tempos: [], signatures: [], markers: [],
    tracks: [track('Bass', { gain: 0.5, audioClips: [clip] }), track('Master', { kind: 'master' })],
  }
  const exportPlan = {
    name: 'Split', duration_s: 0.5, rate: RATE, renders: [{ track: 10, id: 'Bass', name: 'Bass', path: 'audio/track-10.wav', instrument: false, split: true }],
    audio: [{ sample: 1, path: 'audio/sample-1.wav', clip: 1, track: 10, stretched: false, start: 0, start_s: 0, offset: 0, dur: 0.5, dur_s: 0.5, tempo: 0, pitch: 0 }],
  }
  const result = await exportDawprojectArchive({ module, rate: RATE, plan, exportPlan, project, mode: 'none', sample: async (id) => samples.get(id) ?? null })
  const read = await readDawproject(result.file)
  const [own, sound] = read.project.tracks
  assert.ok(own.mute && !sound.mute && sound.name === 'Bass (sound)' && Math.abs(sound.gain - 0.5) < 1e-6)
  assert.ok(result.leftOut.some((x) => x.startsWith('1 track(s) with a Split')))
  const [left] = read.audio.get('audio/track-10.wav').channels
  assert.ok(peakDiffDb(left, samples.get(1).channels[0].map((x) => 2 * x)) < -80)
})

test('a stretched clip in a crossfade brings the sound beyond its edges, and linked copies stay so', async () => {
  const module = await loadEngineModule()
  const samples = new Map([[101, makeSine(RATE / 2, 440)], [104, makeSine(RATE / 2, 220)]])
  // Track 40 plays its recording at half speed from 0.4 s, a tenth of a second before the clip starts.
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    40, 1, 0, 1, 0, 1,
    0, 104, 0.4, 0.05, 0.8, 1, -0.2, 0, 0.5,
    0,
  ])
  const track = { kind: 'track', parent: null, gain: 1, pan: 0, sends: [], noteClips: [] }
  const rec = { name: 'Rec', file: 'audio/sample-101.wav', start: 0, offset: 0.2, dur: 0.5, gain: 0.5, fadeIn: 0, fadeOut: -0.1, sampleRate: RATE, channels: 2, fileDur: 1, link: 'a' }
  const xml = serializeDawprojectXml({
    title: 'x', bpm: 120, tracks: [{ ...track, name: 'One', audioClips: [
      rec,
      { ...rec, file: 'audio/clip-400.wav', start: 1, offset: 0.1, dur: 0.6, gain: 1, fadeIn: -0.1, fadeOut: 0.05, fileDur: 0.8, link: undefined },
      { ...rec, start: 4, offset: 0, fadeOut: 0 }, { ...rec, start: 6, fadeOut: 0 },
    ] }],
  })
  assert.equal(xml.match(/reference="content_1"/g).length, 2)
  const result = await exportDawprojectArchive({
    module, rate: RATE, plan, project: parseProjectXml(new TextEncoder().encode(xml)).project,
    exportPlan: { audio: [
      { sample: 101, path: 'audio/sample-101.wav', track: 40, stretched: false },
      { sample: 104, path: 'audio/clip-400.wav', track: 40, stretched: true, start_s: 0.5, offset: 0.1, dur: 0.3, dur_s: 0.6, early: 0.1, late: 0.1 },
    ], renders: [] },
    sample: async (id) => samples.get(id) ?? null,
  })
  const read = await readDawproject(result.file)
  const [first, second, third, fourth] = read.project.tracks.find((t) => t.name === 'One').audioClips
  assert.ok(Math.abs(first.fadeOut + 0.1) < 1e-9 && Math.abs(second.fadeIn + 0.1) < 1e-9 && second.fadeOut === 0.05)
  assert.ok(Math.abs(second.offset - 0.1) < 1e-9 && Math.abs(second.dur - 0.6) < 1e-6 && Math.abs(second.fileDur - 0.8) < 1e-9)
  assert.ok(first.link && third.link === first.link && fourth.link === first.link && !second.link && fourth.gain === 0.5)
  const want = renderWholePlan(module, RATE, buildSingleClipPlan([0, 104, 0, 0.05, 0.8, 1, 0, 0, 0.5], 120), samples)
  assert.ok(peakDiffDb(read.audio.get('audio/clip-400.wav').channels[0], want[0]) < -80)
})
