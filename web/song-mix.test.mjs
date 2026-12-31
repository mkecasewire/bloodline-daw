import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { findBeats, hearBeats } from './beats-worker.js'
import { Engine } from './engine.js'
import { clock, finishedFiles, gridOf, keepSound, keysFit, makeSet, problem, renderSet, songDetails } from './song-mix.js'
import { openStretch } from './stretch-loop.js'
import { beatSeconds } from './tempo.js'
import { instantiate, planPlaces } from './wasm.js'

const compile = async (name) => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const engineModule = await compile('engine')
const stretchModule = await compile('stretch')
const app = instantiate(await compile('app'))
const RATE = 48000
const { signal } = new AbortController()

// In place of the worker.
const options = { stretch: () => stretchModule, signal, work: (question) => { const step = openStretch(question); return { step, stop() {} } } }

// An invented song: a drum on each beat, louder and with a bass on the first of a bar.
function song(bpm, bars, first = 0, tail = 0.5) {
  const out = new Float32Array(Math.round((first + bars * 240 / bpm + tail) * RATE))
  for (let k = 0; k < bars * 4; k++) {
    const from = Math.round((first + k * 60 / bpm) * RATE)
    for (let i = 0; i < 0.05 * RATE; i++) out[from + i] += Math.exp(-i / (0.01 * RATE)) * ((k % 4 ? 0.3 : 0.5) * Math.sin(2 * Math.PI * 1000 * i / RATE) + (k % 4 ? 0 : 0.4) * Math.sin(2 * Math.PI * 80 * i / RATE))
  }
  return out
}

const sound = (data) => ({ ...keepSound({ blocks: [[data, data]], frames: data.length }, -100), gain: 1 })
const track = (title, bpm, bars, kind = 0, join = 8) => ({ title, bpm, bars, kind, join, first: 0, beats: 4, value: 4, key: null })

async function render(set, from, to) {
  const engine = new Engine(engineModule, RATE)
  const all = []
  await renderSet(engine, set, from, to, signal, ({ blocks }) => { for (const [left] of blocks) all.push(...left) })
  return Float32Array.from(all)
}

// The seconds at which a drum starts near each of these places.
function hits(data, places, from) {
  return places.map((place) => {
    const [a, b] = [place - 0.05, place + 0.05].map((s) => Math.max(0, Math.round((s - from) * RATE)))
    let peak = 0
    for (let i = a; i < b; i++) peak = Math.max(peak, Math.abs(data[i]))
    assert.ok(peak > 0.005, `nothing is heard at ${place}`)
    for (let i = a; i < b; i++) if (Math.abs(data[i]) > 0.3 * peak) return from + i / RATE
  })
}

test('bars of 120 and 126 beats a minute lie on each other within 5 ms through the join, and after it on the bars of the song', async () => {
  const tracks = [track('One', 120, 24, 1), track('Two', 126, 40)]
  const ready = [song(120, 24), song(126, 40)].map(sound)
  const set = await makeSet(app, 'Set', tracks, ready, options)
  const { project } = JSON.parse(new TextDecoder().decode(set.json))
  // 16 bars at 120 before the join.
  assert.deepEqual(set.starts, [0, 32])
  const [first, second] = [...set.samples.keys()]
  const alone = (id) => ({ ...set, async sample(wanted) {
    const own = wanted === first ? first : second
    const audio = await set.sample(wanted)
    return own === id ? audio : { ...audio, channels: audio.channels.map((side) => new Float32Array(side.length)) }
  } })
  const [from, to] = [31, 76]
  const [a, b] = [await render(alone(first), from, to), await render(alone(second), from, to)]
  // The first song fades out in the last two bars of the join, and the first drum of the second begins at silence.
  const together = Array.from({ length: 30 }, (_, k) => 32.5 + k * 0.5)
  const [one, two] = [hits(a, together, from), hits(b, together, from)]
  const apart = one.map((second, k) => Math.abs(second - two[k]))
  const worst = Math.max(...apart)
  assert.ok(worst < 0.005, `${worst * 1000} ms apart`)
  // Eight bars of sliding, and some at its own tempo.
  const later = Array.from({ length: 56 }, (_, k) => beatSeconds(96 + k, project.bpm))
  const off = Math.max(...hits(b, later, from).map((second, k) => Math.abs(second - later[k])))
  assert.ok(off < 0.005, `${off * 1000} ms off the bars`)
  const steps = later.slice(1).map((second, k) => second - later[k])
  assert.ok(Math.abs(steps[0] - 0.5) < 0.001 && Math.abs(steps.at(-1) - 60 / 126) < 1e-9)
  console.log(`join: ${(worst * 1000).toFixed(2)} ms apart at most, after it: ${(off * 1000).toFixed(2)} ms`)
})

// Two tones that go on all the time, with a drum on each beat or without. All of it stays below the limiter of the set.
function toned(bpm, bars, drums, tones = [[220, 0.2], [331.7, 0.1]]) {
  const out = drums ? song(bpm, bars).map((v) => v / 2) : new Float32Array(Math.round((bars * 240 / bpm + 0.5) * RATE))
  for (const [hz, level] of tones) for (let i = 0; i < out.length; i++) out[i] += level * Math.sin(2 * Math.PI * hz * i / RATE)
  return out
}

// What is heard around the place where the second song reaches its own tempo, and the same of the song itself.
async function afterSlide(tracks, sounds, beat, before, after) {
  const set = await makeSet(app, 'Set', tracks, sounds.map(sound), options)
  const { project } = JSON.parse(new TextDecoder().decode(set.json))
  const seam = project.clips.find((clip) => clip.start === beat)
  const from = Math.round(beatSeconds(beat, project.bpm) * RATE)
  const at = Math.round(seam.offset * RATE)
  const heard = await render(set, (from - before) / RATE, (from + after) / RATE)
  return { heard, own: sounds[1].slice(at - before, at + after), set, project }
}

// The largest of these samples in dB.
const peakDb = (data) => 20 * Math.log10(data.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-12))

test('after the slide of the tempo a tone with drums is the original below -100 dB, and there is no step at the seam', async () => {
  for (const [bpm, drums] of [[126, true], [126, false], [97.3, true], [97.3, false]]) {
    const tracks = [track('One', 120, 24), track('Two', bpm, 40)]
    const around = RATE / 5
    const { heard, own, set } = await afterSlide(tracks, [song(120, 24), toned(bpm, 40, drums)], 64 + 64, around, 20 * RATE)
    // The blend ends 10 ms after the seam.
    const from = around + RATE / 100 + 1
    const off = peakDb(heard.subarray(from).map((v, i) => v - own[from + i]))
    assert.ok(off < -100, `${bpm}: ${off} dB from the original`)
    // A step bends the wave by its height. The blend itself, a straight line of 20 ms from one sound to another one as loud, bends it by
    // up to twice their level in 960 frames where it begins and ends, 60 dB below them at least when the two are opposite.
    const bend = (data) => data.subarray(1, -1).reduce((most, v, i) => Math.max(most, Math.abs(data[i] - 2 * v + data[i + 2])), 0)
    const [made, usual] = [heard, own].map((data) => bend(data.subarray(around - RATE / 20, around + RATE / 20)))
    const loud = own.subarray(around - RATE / 20, around + RATE / 20).reduce((most, v) => Math.max(most, Math.abs(v)), 0)
    const [level, before] = [heard, own].map((data) => data.subarray(around - RATE / 100, around + RATE / 100).reduce((sum, v) => sum + v * v, 0))
    console.log(`${bpm}${drums ? ' with drums' : ''}: ${off.toFixed(1)} dB from the original after the slide; at the seam a bend of ${made.toFixed(5)}, in the song ${usual.toFixed(5)}, and the level of the blend ${(10 * Math.log10(level / before)).toFixed(1)} dB from it`)
    assert.ok(made < usual + 2 * loud / 960, `${bpm}: bends by ${made} at the seam, and by ${usual} in the song`)
    // Only the way there is stretched: up to 8 seconds of the song more than the join and the slide.
    const stretched = [...planPlaces(set.plan).keys()].filter((id) => !set.samples.has(id))
    assert.equal(stretched.length, 1)
    assert.ok((await set.sample(stretched[0])).channels[0].length / RATE < 16 + 64 * 60 / Math.min(bpm, 120) + 12)
  }
})

test('a song that changes its tempo and its bars between the joins is heard as it is, and the next one lies on its last bars', async () => {
  // Two goes from 126 to 100 in its bar 21, and has two bars of 3/4 after that.
  const project = { bpm: [{ beat: 0, bpm: 126 }, { beat: 80, bpm: 126 }, { beat: 84, bpm: 100, ramp: true }], beats_per_bar: [{ bar: 0, beats: 4 }, { bar: 21, beats: 3 }, { bar: 23, beats: 4 }] }
  const long = beatSeconds(84 + 6 + 36, project.bpm)
  const two = { ...track('Two', 126, 32), tempos: project.bpm, meters: project.beats_per_bar }
  const data = Float32Array.from({ length: Math.round((long + 0.5) * RATE) }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 220 * i / RATE))
  // A drum on every beat, wherever its tempo has it.
  for (let beat = 0; beat < 126; beat++) {
    const from = Math.round(beatSeconds(beat, project.bpm) * RATE)
    for (let i = 0; i < 0.05 * RATE; i++) data[from + i] += Math.exp(-i / (0.01 * RATE)) * 0.4 * Math.sin(2 * Math.PI * 1000 * i / RATE)
  }
  const tracks = [track('One', 120, 24), two, track('Three', 100, 24)]
  assert.equal(problem(tracks), undefined)
  const { heard, own, set, project: made } = await afterSlide(tracks, [song(120, 24), data, song(100, 24)], 64 + 64, 0, 15 * RATE)
  // Until Three comes.
  const from = RATE / 100 + 1
  const off = peakDb(heard.subarray(from).map((v, i) => v - own[from + i]))
  assert.ok(off < -100, `${off} dB from the original`)
  // Three comes 94 beats after Two.
  assert.ok(Math.abs(set.starts[2] - beatSeconds(64 + 94, made.bpm)) < 1e-9)
  assert.ok(Math.abs(beatSeconds(64 + 126, made.bpm) - beatSeconds(64 + 94, made.bpm) - 32 * 0.6) < 1e-9)
  // Three has the tempo with which Two ends, so nothing of it is stretched.
  assert.equal(made.clips.length, 4)

  const moved = (bpm) => problem([tracks[0], { ...two, tempos: bpm }, tracks[2]])
  assert.match(moved([{ beat: 0, bpm: 126 }, { beat: 16, bpm: 100 }]), /“Two” changes .* begins/)
  assert.match(moved([{ beat: 0, bpm: 126 }, { beat: 110, bpm: 100 }]), /“Two” changes .* joins the next/)
  assert.match(problem([tracks[0], { ...two, bars: 28 }, tracks[2]]), /“Two” changes .* joins the next/)
  assert.match(problem([tracks[0], { ...two, kind: 2, bars: 21, tempos: [{ beat: 0, bpm: 126 }, { beat: 80, bpm: 126 }, { beat: 88, bpm: 100, ramp: true }] }, tracks[2]]), /“Two” changes .* ends/)
})

test('a song that slides its tempo from its first bar begins after a cut where the one before ends', async () => {
  const two = { ...track('Two', 120, 20), tempos: [{ beat: 0, bpm: 120 }, { beat: 16, bpm: 140, ramp: true }] }
  const sounds = [120, 140].map((bpm) => sound(song(bpm, 20)))
  const starts = async (tempos) => {
    const one = { ...track('One', tempos[0].bpm, 20, 2), tempos }
    assert.equal(problem([one, two]), undefined)
    return (await makeSet(app, 'Set', [one, two], sounds, options)).starts
  }
  assert.deepEqual(await starts([{ beat: 0, bpm: 120 }]), [0, 40])
  // The song before may slide until its end, or come to rest before it.
  for (const beat of [80, 72]) {
    const tempos = [{ beat: 0, bpm: 100 }, { beat: 64, bpm: 100 }, { beat, bpm: 120, ramp: true }]
    assert.ok(Math.abs((await starts(tempos))[1] - beatSeconds(80, tempos)) < 1e-9)
  }
  const one = track('One', 100, 20, 2)
  assert.match(problem([one, two]), /“Two” changes .* begins/)
  assert.match(problem([{ ...one, tempos: [{ beat: 0, bpm: 100 }, { beat: 96, bpm: 140, ramp: true }] }, two]), /“One” changes .* ends/)
})

test('the basses change over at one moment, and both songs are loud beside it', async () => {
  const tone = (hz, bpm, bars) => Float32Array.from({ length: Math.round(bars * 240 / bpm * RATE) }, (_, i) => 0.2 * Math.sin(2 * Math.PI * hz * i / RATE))
  const tracks = [track('One', 120, 17, 1), track('Two', 120, 17)]
  const level = (data, hz) => {
    let [re, im] = [0, 0]
    data.forEach((v, i) => { re += v * Math.cos(2 * Math.PI * hz * i / RATE); im += v * Math.sin(2 * Math.PI * hz * i / RATE) })
    return 20 * Math.log10(2 * Math.hypot(re, im) / data.length / 0.2)
  }
  const bass = await makeSet(app, 'Set', tracks, [tone(50, 120, 17), tone(60, 120, 17)].map(sound), options)
  // The join goes from 18 to 34 seconds.
  const before = await render(bass, 23, 24)
  const after = await render(bass, 27, 28)
  assert.ok(level(before, 50) > -1 && level(before, 60) < -18, `${level(before, 50)} ${level(before, 60)}`)
  assert.ok(level(after, 60) > -1 && level(after, 50) < -18, `${level(after, 60)} ${level(after, 50)}`)
})

test('the finished file is as long as the set, and its list has the right times', async () => {
  const tracks = [track('One', 120, 24, 2), track('Two', 126, 40, 0), track('Three', 120, 20)]
  const set = await makeSet(app, 'Set', tracks, [song(120, 24), song(126, 40), song(120, 20)].map(sound), options)
  const engine = new Engine(engineModule, RATE)
  const [wav, list] = await finishedFiles(engine, 'My set', tracks, set, signal)
  // Two begins after 24 bars of 2 seconds. It has 8 bars at 120, 8 on the way to 126 and 16 more before Three comes.
  const slide = 60 / (6 / 32) * Math.log(126 / 120)
  const three = 48 + 16 + slide + 16 * 240 / 126
  assert.ok(Math.abs(set.starts[2] - three) < 1e-6)
  assert.equal((await list.blob.text()).replace('\ufeff', ''), `0:00  One\r\n0:48  Two\r\n${clock(three)}  Three\r\n`)
  assert.deepEqual([wav.name, list.name], ['My set.wav', 'My set.txt'])
  const view = new DataView(await wav.blob.arrayBuffer())
  const seconds = view.getUint32(40, true) / 6 / RATE
  // Its last half second is after the bars.
  const end = three + 8 * 240 / 126 + 60 / (6 / 32) * Math.log(126 / 120) + 4 * 2 + 0.5
  assert.ok(Math.abs(seconds - end) < 0.01, `${seconds} instead of ${end}`)
})

test('each song is heard from its first drum, wherever the cut lies', async () => {
  // Cuts at 24 seconds, between two looks for the next song, and at 62, after the first piece of the file.
  const tracks = [track('One', 120, 12, 2), track('Two', 120, 19, 2), track('Three', 120, 10)]
  const set = await makeSet(app, 'Set', tracks, [12, 19, 10].map((bars) => sound(song(120, bars, 0, 0))), options)
  assert.deepEqual(set.starts, [0, 24, 62])
  const all = await render(set, 0, 66)
  for (const start of set.starts) {
    const peak = all.subarray(start * RATE, (start + 0.05) * RATE).reduce((most, v) => Math.max(most, Math.abs(v)), 0)
    assert.ok(peak > 0.3, `${peak} at ${start}`)
  }
  // As a saved song this plan of 82 seconds would have 21 bars of 4/4 at 120, two of 3/4 at 60 and 8.5 of 4/4.
  const project = { bpm: [{ beat: 0, bpm: 120 }, { beat: 84, bpm: 60 }], beats_per_bar: [{ bar: 0, beats: 4 }, { bar: 21, beats: 3 }, { bar: 23, beats: 4 }] }
  const saved = songDetails(new TextEncoder().encode(JSON.stringify({ project })), set.plan)
  assert.deepEqual([saved.bpm, saved.bars, saved.tempos, saved.meters], [120, 32, project.bpm, project.beats_per_bar])
})

test('the grid of a finished file: its tempo and where its first bar begins', async () => {
  const beats = instantiate(await compile('beats'))
  for (const [bpm, first] of [[126, 0.31], [120, 1.2], [97.5, 0.05]]) {
    const channels = [song(bpm, 40, first)]
    const job = hearBeats(beats, { rate: RATE, channels })
    const grid = gridOf(findBeats(beats, job, [0, 0]), { rate: RATE, channels })
    beats.beats_close(job)
    assert.equal(grid.bpm, bpm)
    const bar = grid.beats * 60 / bpm
    assert.ok(Math.abs(grid.first - first % bar) < 0.003, `${grid.first} instead of ${first}`)
    assert.ok(!grid.loose)
  }
})

test('keys that go together, and songs that are too short', () => {
  const key = (tonic, scale) => ({ tonic, scale })
  assert.ok(keysFit(key(0, 0), key(9, 1)) && keysFit(key(0, 0), key(7, 0)) && keysFit(key(9, 1), key(4, 1)) && keysFit(null, key(1, 0)))
  assert.ok(!keysFit(key(0, 0), key(1, 0)) && !keysFit(key(0, 0), key(0, 1)))
  assert.equal(problem([track('One', 120, 9), track('Two', 126, 9)]), undefined)
  assert.match(problem([track('One', 120, 8), track('Two', 126, 9)]), /“One” has 8 bars/)
  assert.match(problem([track('One', 120, 9), track('Two', 126, 16), track('Three', 126, 16)]), /“Two” has 16 bars/)
  assert.match(problem([track('One', 120, 9), { ...track('Two', 126, 9), beats: 3 }]), /3\/4/)
  assert.deepEqual([clock(0), clock(59.9999), clock(245), clock(3845)], ['0:00', '1:00', '4:05', '1:04:05'])
})
