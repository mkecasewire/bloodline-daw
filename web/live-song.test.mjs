import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { openStretch } from './stretch-loop.js'
import { createStretches, stretchRows } from './stretches.js'
import { chunks, instantiate, lend, planSamples, planSeconds, pull, straighten } from './wasm.js'

const RATE = 8000
const BEATS = 16
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await wasm('engine')
const stretchModule = new WebAssembly.Module(await readFile(new URL('../dist/stretch.wasm', import.meta.url)))
const x = instantiate(await wasm('app'))
const encode = (value) => new TextEncoder().encode(value)
const v = (name, value) => `<${name} Value="${value}" />`

/** A recording with a click at each of these seconds. */
function clicks(times) {
  const data = new Float32Array(Math.ceil((times.at(-1) + 1) * RATE))
  for (const time of times) {
    const at = Math.round(time * RATE)
    for (let i = 0; i < 200; i++) data[at + i] = 0.8 * Math.exp(-i / 30) * Math.cos((2 * Math.PI * 900 * i) / RATE)
  }
  return { rate: RATE, channels: [data] }
}

/** A Live set at 120 bpm with one warped clip on beat 4, and a marker on each of its clicks in `marked`. */
function liveSet(times, marked) {
  const frames = clicks(times).channels[0].length
  const markers = marked.map((beat) => `<WarpMarker SecTime="${times[beat]}" BeatTime="${beat}" />`).join('')
  const clip = `<AudioClip>${v('CurrentStart', 4)}${v('CurrentEnd', 4 + BEATS)}<Loop>${v('LoopStart', 0)}${v('LoopEnd', BEATS)}${v('LoopOn', false)}</Loop>${v('Name', 'Clicks')}${v('IsWarped', true)}${v('WarpMode', 4)}<WarpMarkers>${markers}</WarpMarkers><SampleRef><FileRef>${v('Path', 'D:/clicks.wav')}</FileRef>${v('DefaultDuration', frames)}${v('DefaultSampleRate', RATE)}</SampleRef></AudioClip>`
  return `<Ableton><LiveSet><Tracks><AudioTrack Id="9"><Name>${v('UserName', 'Clicks')}</Name><DeviceChain><MainSequencer><Sample><ArrangerAutomation><Events>${clip}</Events></ArrangerAutomation></Sample></MainSequencer></DeviceChain></AudioTrack></Tracks></LiveSet></Ableton>`
}

/** Imports the set the way the page does. */
function importSet(xml, recording) {
  const h = x.open_surface(800, 600, 0)
  const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
  const json = (name) => JSON.parse(new TextDecoder().decode(read(name, Uint8Array)))
  assert.ok(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
  const { sources } = json('app_live_needs')
  const samples = new Map()
  const ids = sources.map((source) => {
    const sample = source.map.length ? { rate: RATE, channels: straighten(instantiate(engineModule), source, recording) } : recording
    const [data] = sample.channels
    const id = lend(x, [encode('Clicks')], (name, length) => x.app_import_begin(h, name, length, RATE, 1, data.length))
    lend(x, [data], (ptr, length) => x.app_import_feed(h, id, ptr, length, ptr, length))
    samples.set(id, sample)
    return id
  })
  assert.ok(lend(x, [Uint32Array.from(ids)], (ptr, length) => x.app_live_build(h, ptr, length)))
  const app = {
    ready: () => read('app_stretches', Uint32Array),
    next: () => stretchRows(read('app_stretch_next', Float64Array)),
    map: (id) => pull(x, Float64Array, (ptr, length) => x.app_stretch_map(h, id, ptr, length)),
    done: (id, frames) => !!x.app_stretch_done(h, id, frames),
    drop: (id) => !!x.app_stretch_drop(h, id),
  }
  const store = { has: (id) => samples.has(id), sample: async (id) => samples.get(id), putSample: async (id, sample) => void samples.set(id, sample) }
  const stretches = createStretches({
    app, store, audio: { provide: async () => {}, dropSample() {} }, wasm: async () => stretchModule, report: assert.fail, later: (run) => run(),
    work: (question) => ({ step: async (channels) => (question.run ??= openStretch(question))(channels), stop() {} }),
  })
  return {
    sources,
    project: () => json('app_save').project,
    /** Changes the tempo, which can be a list, and returns the plan once all audio is stretched for it. */
    async at(bpm) {
      const saved = json('app_save')
      saved.project.bpm = bpm
      assert.ok(lend(x, [encode(JSON.stringify(saved))], (ptr, length) => x.app_load(h, ptr, length)))
      stretches.sync()
      await stretches.settled()
      return pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
    },
    samples,
  }
}

/** The left side of the song, or of a row of the launcher that starts with it, for `seconds`. */
function render(plan, samples, seconds = planSeconds(plan), row = 0) {
  const engine = new Engine(engineModule, RATE)
  for (const id of planSamples(plan)) {
    const { channels } = samples.get(id)
    assert.ok(engine.begin(id, channels.length, channels[0].length))
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  assert.equal(lend(engine.x, [plan], (ptr, length) => engine.x.bl_plan(engine.handle, ptr, length)), 0)
  engine.x.bl_play(engine.handle, 0)
  if (row) lend(engine.x, [new Float64Array(2)], (ptr, length) => assert.equal(engine.x.bl_launch(engine.handle, 1, 1, row, 0, 0, 0, ptr, length), 0))
  const frames = Math.ceil(seconds * RATE)
  const heard = new Float32Array(frames + 4096)
  const ptr = engine.x.blood_alloc(4096 * 8, 16) >>> 0
  for (let at = 0; at < frames; at += 4096) {
    engine.x.bl_render(engine.handle, ptr, 4096, ptr + 4096 * 4, 4096)
    heard.set(new Float32Array(engine.x.memory.buffer, ptr, 4096), at)
  }
  return heard
}

/** How far the click of each beat of the clip is from its place at this tempo, at most, in seconds. */
function lateness(heard, bpm, first = 5, beats = BEATS) {
  const beat = 60 / bpm
  let worst = 0
  for (let n = first; n < first + beats - 1; n++) {
    const from = Math.round((n - 0.5) * beat * RATE)
    let peak = 0
    let place = 0
    for (let i = from; i < from + beat * RATE; i++) if (Math.abs(heard[i]) > peak) [peak, place] = [Math.abs(heard[i]), i]
    assert.ok(peak > 0.1, `the click on beat ${n} is missing at ${bpm} bpm`)
    worst = Math.max(worst, Math.abs(place / RATE - n * beat))
  }
  return worst
}

const steady = Array.from({ length: BEATS + 1 }, (_, i) => 0.2 + (i * 60) / 95)
const uneven = Array.from({ length: BEATS + 1 }, (_, i) => 0.2 + i * 0.6 + 0.02 * Math.sin(i))

// Straightening is less exact than following: measured 0.1 ms and 6.4 ms.
for (const [name, times, marked, tempo, limit] of [
  ['steady', steady, [0, 1], 95, 0.001],
  ['uneven', uneven, uneven.map((_, i) => i), 120, 0.008],
]) {
  test(`the hits of an imported ${name} clip stay on the beat at 120 and at 100 bpm`, async () => {
    const recording = clicks(times)
    const song = importSet(liveSet(times, marked), recording)
    // A steady recording is used as it is; an uneven one is straightened once.
    assert.equal(song.sources[0].map.length > 0, name === 'uneven')
    const [clip] = song.project().clips
    assert.ok(Math.abs(clip.tempo - tempo) < 0.001)
    for (const bpm of [120, 100]) {
      const late = lateness(render(await song.at(bpm), song.samples), bpm)
      assert.ok(late < limit, `${late} s off at ${bpm} bpm`)
    }
  })
}

test('a scene of an imported set plays its loop in time, round after round', async () => {
  const recording = clicks(steady.slice(0, 5))
  // Four beats from half a beat before the second click; the recording ends within them.
  recording.channels[0] = recording.channels[0].slice(0, Math.round((steady[4] + 0.1) * RATE))
  const clip = /<AudioClip>.*<\/AudioClip>/.exec(liveSet(steady.slice(0, 5), [0, 1]))[0]
    .replace('"0" /><LoopEnd Value="16" /><LoopOn Value="false"', '"0.5" /><LoopEnd Value="4.5" /><LoopOn Value="true"')
    .replace(/DefaultDuration Value="\d+"/, `DefaultDuration Value="${recording.channels[0].length}"`)
  const slots = `<ClipSlotList><ClipSlot><ClipSlot><Value>${clip}</Value></ClipSlot></ClipSlot></ClipSlotList>`
  const song = importSet(liveSet(steady, [0, 1]).replace(/<AudioClip>.*<\/AudioClip>/, '').replace('<MainSequencer>', `<MainSequencer>${slots}`), recording)
  const { clips, rows, cells } = song.project()
  assert.deepEqual([clips.length, rows.length, cells[0].clip.tempo, cells[0].clip.dur.toFixed(4)], [0, 1, 95, ((4 * 60) / 95).toFixed(4)])
  for (const bpm of [120, 95, 80]) {
    const heard = render(await song.at(bpm), song.samples, (17 * 60) / bpm, rows[0].id)
    // The first hit is half a beat after the start.
    const late = lateness(heard.subarray((RATE * 30) / bpm), bpm, 1)
    assert.ok(late < 0.004, `${late} s off at ${bpm} bpm`)
  }
  // Through a change of tempo in the middle of the loop, which it follows as the song does.
  const heard = render(await song.at([{ beat: 0, bpm: 120, ramp: false }, { beat: 6, bpm: 80, ramp: false }]), song.samples, 3 + (11 * 60) / 80, rows[0].id)
  const late = [lateness(heard.subarray(RATE / 4), 120, 1, 5), lateness(heard.subarray(RATE * (3 + 30 / 80)), 80, 1, 9)]
  assert.ok(Math.max(...late) < 0.004, `${late} s off around the change`)
})

test('racks with chains side by side sound as loud as the sum of their chains', async () => {
  const recording = clicks(steady)
  const gain = (value) => `<StereoGain><On>${v('Manual', true)}</On><Gain>${v('Manual', value)}<MidiControllerRange>${v('Min', 0)}${v('Max', 2)}</MidiControllerRange></Gain></StereoGain>`
  const chain = (level, devices) => `<AudioEffectBranch><Name>${v('UserName', 'One')}</Name><DeviceChain><AudioToAudioDeviceChain><Devices>${devices}</Devices></AudioToAudioDeviceChain></DeviceChain><MixerDevice><Volume>${v('Manual', level)}</Volume></MixerDevice></AudioEffectBranch>`
  const rack = (...chains) => `<AudioEffectGroupDevice><On>${v('Manual', true)}</On><Branches>${chains.join('')}</Branches></AudioEffectGroupDevice>`
  const heard = async (devices) => {
    const xml = liveSet(steady, [0, 1]).replace('</MainSequencer>', `</MainSequencer><DeviceChain><Devices>${devices}</Devices></DeviceChain>`)
    const song = importSet(xml, recording)
    return { tracks: song.project().tracks.length, sound: render(await song.at(120), song.samples) }
  }
  const plain = await heard('')
  assert.equal(plain.tracks, 1)
  const [dry, wet] = [chain(0.5, ''), chain(0.25, gain(0.5))]
  // Five chains are more than a Split has.
  const five = [dry, wet, wet, wet, wet]
  for (const [name, devices, level, tracks] of [
    ['a Split', rack(dry, wet), 0.5 + 0.25 * 0.5, 1],
    ['a Split with an effect behind it', rack(dry, wet) + gain(0.5), (0.5 + 0.25 * 0.5) * 0.5, 1],
    ['a Split in a group', rack(chain(0.5, rack(wet, wet)), wet) + gain(0.5), (0.5 * 0.25 + 0.125) * 0.5, 3],
    ['sends to returns', rack(...five), 0.5 + 4 * 0.25 * 0.5, 5],
    ['a group, for the effect behind it', rack(...five) + gain(0.5), (0.5 + 4 * 0.25 * 0.5) * 0.5, 6],
    ['a group in a group', rack(chain(0.5, rack(...five)), wet) + gain(0.5), (0.5 * 1 + 0.125) * 0.5, 8],
  ]) {
    const { tracks: found, sound } = await heard(devices)
    assert.equal(found, tracks, name)
    let most = 0
    for (let i = 0; i < sound.length; i++) most = Math.max(most, Math.abs(sound[i] - level * plain.sound[i]))
    assert.ok(most < 0.0002, `${name}: ${most} off`)
  }
})
