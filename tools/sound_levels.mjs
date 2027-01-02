// Plays every built-in sound, layered sound, kit and ready chain as the app would, and measures it.
//
//   node tools/sound_levels.mjs                    all of them; needs node tools/build.mjs first. Fails outside the limits
//   node tools/sound_levels.mjs --only "bass"      those with a word in their name or in that of their instrument
//   node tools/sound_levels.mjs --write            sets the levels of the sounds in catalog/sound_levels.blood; then build again
//   node tools/sound_levels.mjs --save out/x.json  keeps the numbers; --table prints them all
//
// A new sound or instrument: build, run with --write, build, run again. The level of a sound is that of a phrase that suits it, at
// strength 100, on a track at 0 dB. The families of blood-sound are compared by one line at three strengths instead. A sound that has to be quieter goes in ACCEPTED with its reason. The sounds of Drip Synth get their
// level in the engine, because its own Sound control chooses them too: always build between --write and the next run.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'
import { renderBuiltin } from '../web/builtin.js'
import { Engine } from '../web/engine.js'
import { instantiate, lend, pull } from '../web/wasm.js'
import { measureAudio, renderMix } from '../web/wav.js'
import { wholeEngine } from './whole_engine.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const RATE = 48000
const STRENGTH = 100 / 127

const DRUMS = 103
const GRANULAR = 109
const DRIP = 125
/**
 * What a sound may be, in LUFS, dBFS and dB. Drums have the level of the kits, whose settings are in many songs. The families of
 * blood-sound have the level of a line, `line`: see `lines`.
 */
export const LIMITS = { level: -18, around: 2, line: -21, aroundLine: 3, drums: -24.8, aroundDrums: 1.5, chain: 2, peak: 0, offset: -40, click: 12 }

/** Sounds that are too quiet on purpose, by "instrument: name": the least LUFS each may have, and why. All other limits hold. */
const CHORDS = 'a chord of its many voices reaches full level long before one line is loud'
const ONE_HIT = 'one hard hit, which reaches full level on a chord long before the whole is loud'
const DAMPED = 'short damped notes, which reach full level on a chord long before one line is loud'
const PLUCKED = 'the hard start of each note, which adds up on a chord to full level long before a line is loud'
const STRUCK = 'hard short strokes, which reach full level on a chord long before one line is loud'
export const ACCEPTED = {
  'Transitions: Steel gate': { least: -25.5, why: ONE_HIT },
  'Transitions: Back draft': { least: -25.5, why: ONE_HIT },
  'Kick maker: Film impact': { least: -24.5, why: ONE_HIT },
  'Struck: Thunder plate': { least: -25.5, why: ONE_HIT },
  'Wavetable: Ribbon lead': { least: -22.7, why: CHORDS },
  'Wavetable: Wide anthem lead': { least: -23.4, why: CHORDS },
  'Four sounds: Choir in the square': { least: -23.2, why: CHORDS },
  'Four sounds: Broken radio dance': { least: -26.8, why: 'one long note is its whole phrase, and a chord of four such notes is 7 dB louder' },
  'Junebug: Rubber stem': { least: -23.4, why: PLUCKED },
  'Junebug: Picked root': { least: -23.2, why: PLUCKED },
  'Junebug: Clover clav': { least: -20.7, why: PLUCKED },
  'Junebug: Bug zapper': { least: -21.8, why: 'a zap of a tenth of a second, already at the top of its level control' },
  'synth-80: Spinner descent': { least: -22.7, why: CHORDS },
  'synth-80: Voight-Kampff': { least: -26.2, why: CHORDS },
  'Sibyl: Comet': { least: -20.8, why: CHORDS },
  'Sibyl: Thunder god': { least: -20.4, why: CHORDS },
  'Drum machine: Tight kit': { least: -26.8, why: 'as loud as Studio kit but with shorter hits, and songs know it by its settings' },
  'Strings: Dry wood tick': { least: -26.6, why: 'a tick of a twentieth of a second, already at the top of its level control' },
  'Bass guitar: Muted pick': { least: -21.8, why: DAMPED },
  'Bass guitar: Short palm mute': { least: -23.9, why: DAMPED },
  'Drip Synth: Sequence a': { least: -20.9, why: 'its short hard steps reach full level long before the whole is loud' },
  'Drip Synth: Bent spring': { least: -21.7, why: CHORDS },
  'Drip Synth: Bamboo rain': { least: -21.9, why: CHORDS },
  'Drip Synth: Data rain': { least: -21.9, why: CHORDS },
  'Drip Synth: Vinyl noise': { least: -26.1, why: CHORDS },
  'Six operators: Mallet mind': { least: -23, why: STRUCK },
  'Six operators: Steel pan alley': { least: -22.4, why: STRUCK },
  'Six operators: Timpani alley': { least: -24.2, why: STRUCK },
  'Six operators: Metal rain': { least: -24.5, why: 'short hits, already at the top of its level control' },
  'Six operators: Insect modem': { least: -22.7, why: 'already at the top of its level control' },
  'Strummed guitar: Hand on the bridge': { least: -22, why: 'damped strings end so soon that a chord reaches full level first' },
  'Chain: Echoes in the gaps of a voice': { least: -21.6, why: 'its quiet echoes after the phrase count as well; the phrase itself is 0.7 dB softer' },
}

// The phrases of the sound browser (`trial_phrase` in app/sound_browser.blood): start and length in seconds, and pitch.
const PHRASES = {
  Bass: [[0, 0.35, 36], [0.45, 0.15, 36], [0.65, 0.35, 48], [1.05, 0.3, 43], [1.4, 0.7, 36]],
  Lead: [[0, 0.35, 67], [0.4, 0.35, 70], [0.8, 0.2, 72], [1.05, 0.2, 70], [1.3, 0.9, 75]],
  Pluck: [[0, 0.2, 60], [0.2, 0.2, 67], [0.4, 0.2, 72], [0.6, 0.2, 75], [0.8, 0.2, 72], [1, 0.2, 67], [1.2, 0.6, 79]],
  Bells: [[0, 0.5, 72], [0.35, 0.5, 79], [0.7, 0.5, 75], [1.05, 1.2, 84]],
  Pad: [48, 60, 63, 67].map((pitch) => [0, 3.5, pitch]),
  Brass: [...[60, 63, 67].flatMap((pitch) => [[0, 0.2, pitch], [0.4, 0.2, pitch]]), ...[58, 62, 65].map((pitch) => [0.8, 1.1, pitch])],
  Effect: [[0, 2.8, 60]],
  Drums: [[0, 0.15, 36], [0.25, 0.15, 42], [0.5, 0.15, 38], [0.75, 0.15, 42], [1, 0.12, 36], [1.125, 0.15, 36], [1.25, 0.15, 42], [1.5, 0.3, 38]],
  'Both hands': [[0, 0.35, 36], ...[60, 63, 67].map((pitch) => [0, 0.7, pitch]), [0.45, 0.15, 36], [0.65, 0.35, 43], [0.8, 0.4, 72], [1.2, 1.1, 34], ...[62, 65, 70].map((pitch) => [1.2, 1.2, pitch])],
  Keys: [...[60, 63, 67].map((pitch) => [0, 0.7, pitch]), [0.8, 0.4, 72], ...[58, 62, 65].map((pitch) => [1.2, 1.2, pitch])],
}
const LIKE = { Voice: 'Lead', Winds: 'Lead', Strings: 'Pad', Moving: 'Pad' }
/**
 * The phrase, one long note and a chord. A sound with a `home` plays them by octaves nearer to that key, as in the sound browser
 * (`drip_phrase` in app/drip_panel.blood). The note is that key, and a single drum has no other.
 */
export function parts(group, home = 0) {
  const phrase = PHRASES[group] ?? PHRASES[LIKE[group]] ?? PHRASES.Keys
  const chord = { 'Both hands': [36, 43, 60, 64, 67, 72], Bass: [36, 43, 48], Drums: [36, 38, 42, 49] }[group] ?? [48, 60, 64, 67]
  const single = home || ({ Bass: 36, Drums: 38, Bells: 72, Lead: 67, Winds: 67 }[group] ?? 60)
  const note = [[0, 2, single]]
  if (home && group === 'Drums') return { phrase: phrase.map(([start, length], i) => [start, Math.min(length, (phrase[i + 1]?.[0] ?? Infinity) - start), home]), note, chord: note }
  const by = home && 12 * Math.round((home - phrase[0][2]) / 12)
  return { phrase: phrase.map(([start, length, pitch]) => [start, length, pitch + by]), note, chord: chord.map((pitch) => [0, 2, pitch + by]) }
}

/**
 * Whether a sound has the level of a line: those of blood-sound (`BS_PIANOS` to `BS_ORGANS`) except pads. They get louder with the
 * strength far more than others, and a chord would make a solo violin 9 dB too quiet beside a flute.
 */
const byLine = (sound) => sound?.kind >= 142 && sound.kind <= 148 && sound.group !== 'Pad'

/** One line around the home key, soft, medium and hard: with held notes, and with short ones. */
export const lines = (home) => [45, 80, 115].map((strength) => [
  [0, 4, 7, 2].map((up, i) => [1.2 * i, 1.15, home + up, strength / 127]),
  [0, 4, 7, 2, 0, 7, 4, 0].map((up, i) => [0.3 * i, 0.15, home + up, strength / 127]),
])

/** The level of a line: at each strength that of the notes which suit the instrument, as a slow bow is hardly heard on short ones. */
export const lineLevel = (levels) => levels.reduce((sum, pair) => sum + Math.max(...pair), 0) / levels.length

// What a ready chain is made for, and a sound that stands for it.
const SOURCES = { Voice: 'Voices', Drums: 'Drum machine', Bass: 'Synth: Bass', Guitar: 'Strings', Keys: 'Electric piano', Special: 'Electric piano', Main: 'Electric piano' }

/** Builds tools/sound_levels/list.blood in a copy of the workspace, and returns what it lists. */
function list() {
  const files = ['catalog', 'drip'].flatMap((folder) => readdirSync(join(root, folder)).filter((name) => name.endsWith('.blood')).map((name) => `${folder}/${name}`))
  const hash = createHash('sha256')
  for (const file of [...files, 'tools/sound_levels/list.blood']) hash.update(readFileSync(join(root, file)))
  const made = join(root, `out/sound-levels/list-${hash.digest('hex').slice(0, 12)}.wasm`)
  if (!existsSync(made)) {
    const folder = mkdtempSync(join(tmpdir(), 'bloodline-sounds-'))
    try {
      const toolchain = /toolchain: "(.*?)"/.exec(readFileSync(join(root, 'workspace.blood'), 'utf8'))[1]
      writeFileSync(join(folder, 'workspace.blood'), `Workspace { members: ["catalog", "drip", "listing"], toolchain: "${toolchain}" }`)
      for (const name of ['catalog', 'drip']) cpSync(join(root, name), join(folder, name), { recursive: true })
      mkdirSync(join(folder, 'listing'))
      cpSync(join(root, 'tools/sound_levels/list.blood'), join(folder, 'listing/list.blood'))
      writeFileSync(join(folder, 'listing/package.blood'), 'Package { name: "listing", caps: [.Fs], deps: [Dep { name: "catalog", caps: [] }, Dep { name: "drip", caps: [.Fs] }], ffi: Ffi { symbols: ["list_*"] } }')
      const env = { ...process.env, BLOOD_CC: process.env.BLOOD_CC ?? 'clang', BLOOD_WASM_LD: process.env.BLOOD_WASM_LD ?? 'wasm-ld' }
      const { error, status, stdout, stderr } = spawnSync('blood', ['build', 'listing', '--cdylib', '--target', 'wasm32-unknown-unknown', '-o', 'out.wasm'], { cwd: folder, env, encoding: 'utf8' })
      if (error || status !== 0) throw Error(`Building the list failed: ${error?.message ?? stdout + stderr}`)
      mkdirSync(dirname(made), { recursive: true })
      cpSync(join(folder, 'out.wasm'), made)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }
  const x = instantiate(new WebAssembly.Module(readFileSync(made)))
  return JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.list_sounds(ptr, length))))
}

/** A build of the app and the engine that makes a song of one track audible. */
function openPlayer() {
  const app = new WebAssembly.Module(readFileSync(join(root, 'dist/app.wasm')))
  const engine = new WebAssembly.Module(wholeEngine(join(root, 'dist')))
  const x = instantiate(app)
  const handle = x.open_surface(1440, 900, 0)
  const empty = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_save(handle, ptr, length))))
  const maker = instantiate(engine)
  const recordings = new Map()

  /** A built-in sound. The engine refuses one side for a stereo sound, and two for a mono one. */
  function builtin(id) {
    const make = (stereo) => renderBuiltin(maker, { id, bpm: 120, semitones: 0, stereo }, RATE).channels
    try { return make(false) } catch { return make(true) }
  }

  /** A recording of the drum machine by its id, or for Granular a held C4 with twelve overtones. */
  function recording(id) {
    if (!recordings.has(id)) {
      recordings.set(id, id ? builtin(id) : [Float32Array.from({ length: 2 * RATE }, (_, i) => {
        let sum = 0
        for (let n = 1; n <= 12; n++) sum += Math.sin(2 * Math.PI * 261.6256 * n * i / RATE + n * n) / n
        return 0.35 * sum
      })])
    }
    return recordings.get(id)
  }

  /** Plays rows of start, length, pitch and, if it is not 100, strength until they have rung out, or for `most` seconds. */
  return async function play(sound, rows, { effects = [], most = 20 } = {}) {
    const { kind, values, pads, slots } = sound.players?.[0].sound ?? sound
    const song = structuredClone(empty)
    const device = (id, of, params, samples = []) => ({ id, kind: of, on: true, params, samples, plugin: null, key: 0, key_before: false, motions: [], original: null })
    const names = kind === GRANULAR ? [''] : [...new Set(pads)]
    const channels = names.map(recording)
    song.samples = names.map((name, i) => ({ id: 100 + i, name: name || 'C4', channels: channels[i].length, frames: channels[i][0].length, rate: RATE, bpm: 0, peaks: Buffer.alloc(2 * Math.ceil(channels[i][0].length / PEAK_FRAMES)).toString('base64') }))
    const used = Array(slots).fill(0)
    if (kind === GRANULAR) used[0] = 100
    pads.forEach((name, i) => { used[i * slots / pads.length] = 100 + names.indexOf(name) })
    const end = Math.max(...rows.map(([start, length]) => start + length)) + LEAD
    song.notes = [{ id: 3, notes: rows.toSorted((a, b) => a[0] - b[0] || a[2] - b[2]).flatMap(([start, length, pitch, strength = STRENGTH]) => [start + LEAD, length, pitch, strength, 0]) }]
    song.project = {
      ...song.project, bpm: [{ beat: 0, bpm: 60, ramp: false }], master_gain: 1, main_effects: [], next_id: 1000,
      tracks: [{ id: 1, name: 'Sound', colour: 0, gain: 1, pan: 0, mute: false, solo: false, kind: 0, group: 0, sends: [], instrument: device(2, kind, values, used), effects: effects.map((e, i) => ({ ...device(10 + i, e.kind, e.values, Array(e.slots).fill(0)), branch: e.branch })), lanes: [], motions: [], macros: [], delay: 0, frozen: null }],
      clips: [{ id: 4, track: 1, sample: 3, name: 'Notes', start: 0, offset: 0, dur: end, gain: 1, fade_in: 0, fade_out: 0, tempo: 60, pitch: 0, stretch_mode: 0, cross_in: 0, cross_out: 0, line: [] }],
    }
    // Layers as the app puts them: in a group, beside the track with the notes.
    if (sound.players) {
      const [one] = song.project.tracks
      const track = (id, more) => ({ ...one, id, instrument: null, ...more })
      const root = track(1, { group: 50, instrument: sound.divided ? null : one.instrument })
      const layers = sound.players.map(({ sound: { kind, values, slots }, part }, i) => track(60 + i, {
        group: 50, gain: 10 ** (part.level / 20), pan: part.pan, instrument: device(70 + i, kind, values, Array(slots).fill(0)),
        layer: { of: 1, low: part.low, high: part.high, soft: part.soft, loud: part.loud, transpose: part.transpose },
      }))
      song.project.tracks = [track(50, { kind: 1, gain: 10 ** (sound.level / 20) }), root, ...sound.divided ? layers : layers.slice(1)]
    }
    const json = new TextEncoder().encode(JSON.stringify(song))
    if (!lend(x, [json], (ptr, length) => x.app_load(handle, ptr, length))) throw Error('the app refused the song')
    const plan = pull(x, Float64Array, (ptr, length) => x.app_plan(handle, 0, ptr, length))
    const player = new Engine(engine, RATE)
    channels.forEach((sides, i) => {
      player.begin(100 + i, sides.length, sides[0].length)
      for (let at = 0; at < sides[0].length; at += 16384) player.write(100 + i, at, sides.map((side) => side.subarray(at, at + 16384)))
    })
    const mix = await renderMix(player, plan, RATE, { maxFrames: most * RATE, ...(kind === DRIP && { maxFrames: Math.max(most, end + DRIP_REST) * RATE, endSec: end + DRIP_REST, leastSec: end, ringOut: true }) })
    return [0, 1].map((side) => {
      const all = new Float32Array(mix.blocks.reduce((sum, block) => sum + block[side].length, 0))
      let at = 0
      for (const block of mix.blocks) { all.set(block[side], at); at += block[side].length }
      return all
    })
  }
}

/** Frames for each pair of peaks of a recording in a saved song. */
const PEAK_FRAMES = 256
/** Silence before the first note, in seconds. */
const LEAD = 0.1
/**
 * How long the song goes on after a note of Drip Synth, in seconds. This instrument falls silent within 5 ms when the song stops, so its
 * release would not be heard, and an echo on that beat would look like a click.
 */
const DRIP_REST = 6
const db = (x) => 20 * Math.log10(Math.max(x, 1e-6))
const frame = (seconds) => Math.round(seconds * RATE)

export const loudness = (sides) => measureAudio({ blocks: [sides], frames: sides[0].length, peak: 1 }, RATE).lufs

/** The largest sample, in dBFS. */
export const peakOf = (sides) => db(sides.reduce((most, side) => side.reduce((a, b) => Math.max(a, Math.abs(b)), most), 0))

/** The largest offset over a second, in dBFS. The window is a hump, so that low notes do not count. */
const HUMP = Float64Array.from({ length: RATE }, (_, i) => (1 - Math.cos(2 * Math.PI * (i + 0.5) / RATE)) / RATE)
export function offsetOf(sides) {
  let most = 0
  for (const side of sides) for (let at = 0; at < side.length; at += HUMP.length / 2) {
    let sum = 0
    for (let i = at; i < Math.min(at + HUMP.length, side.length); i++) sum += side[i] * HUMP[i - at]
    most = Math.max(most, Math.abs(sum))
  }
  return db(most)
}

/** The largest step from one frame to the next within `length` seconds from `from`. A click is one that its surroundings lack. */
function step(side, from, length) {
  let most = 0
  for (let i = Math.max(1, frame(from)); i < Math.min(side.length, frame(from + length)); i++) most = Math.max(most, Math.abs(side[i] - side[i - 1]))
  return most
}

/** By how many dB a note that starts at `on` and ends at `off` jumps further there than around it. */
export function clicksOf(sides, on, off) {
  const over = (side, at, length, others) => {
    const here = step(side, at, length)
    return db(here) < -50 ? 0 : db(here) - db(Math.max(...others.map(([from, long]) => step(side, from, long)), 1e-6))
  }
  const last = Math.max(...sides.map((side) => side.findLastIndex((x) => x !== 0))) / RATE
  return {
    start: Math.max(...sides.map((side) => over(side, on, 0.001, [[on + 0.0015, 0.05]]))),
    release: Math.max(...sides.map((side) => over(side, off - 0.0005, 0.006, [[off - 0.1, 0.095], [off + 0.01, 0.05]]))),
    end: Math.max(...sides.map((side) => over(side, last - 0.002, 0.01, [[last - 0.06, 0.055]]))),
  }
}

/** Seconds from `off` until everything stays 60 dB below the loudest part. */
export function ringOf(sides, off) {
  const loud = Math.max(...sides.map((side) => side.reduce((a, b) => Math.max(a, Math.abs(b)), 0)))
  return Math.max(0, Math.max(...sides.map((side) => side.findLastIndex((x) => Math.abs(x) > loud / 1000))) / RATE - off)
}

/** The level of a sound, and of a chain with the sound that stands for its track. */
const goalOf = (group, sound) => byLine(sound) ? LIMITS.line : group === 'Drums' ? LIMITS.drums : LIMITS.level

export async function measure(play, { sound, chain, source }) {
  if (chain) {
    const { phrase, note, chord } = parts(source.group)
    const before = loudness(await play(source, phrase))
    const [melody, single, together] = [await play(source, phrase, chain), await play(source, note, chain), await play(source, chord, chain)]
    const up = goalOf(source.group) - before
    return {
      lufs: loudness(melody) + up, alone: loudness(single) + up, chord: loudness(together) + up, peak: Math.max(...[melody, single, together].map(peakOf)) + up,
      offset: Math.max(offsetOf(single), offsetOf(together)), ...clicksOf(single, LEAD, LEAD + 2), ring: ringOf(single, LEAD + 2),
    }
  }
  const { phrase, note, chord } = parts(sound.group, sound.home)
  const [melody, single, together] = [await play(sound, phrase), await play(sound, note), await play(sound, chord)]
  const played = []
  for (const pair of byLine(sound) ? lines(sound.home) : []) played.push([await play(sound, pair[0]), await play(sound, pair[1])])
  return {
    lufs: played.length ? lineLevel(played.map((pair) => pair.map(loudness))) : loudness(melody), alone: loudness(single), chord: loudness(together),
    peak: Math.max(...[melody, single, together, ...played.flat()].map(peakOf)),
    offset: Math.max(offsetOf(single), offsetOf(together)), ...clicksOf(single, LEAD, LEAD + 2), ring: ringOf(single, LEAD + 2),
  }
}

export { openPlayer, list }
if (!isMainThread) {
  const play = openPlayer()
  parentPort.on('message', async (job) => parentPort.postMessage(await measure(play, job).catch((error) => ({ error: error.message }))))
}

/** What is wrong with a sound, in words. */
export function faults({ title, group, sound, chain, found }) {
  if (found.error) return [found.error]
  const level = goalOf(group, sound)
  const around = chain ? LIMITS.chain : byLine(sound) ? LIMITS.aroundLine : group === 'Drums' ? LIMITS.aroundDrums : LIMITS.around
  const off = found.lufs - level
  const allowed = off < 0 && found.lufs >= ACCEPTED[title]?.least
  return [
    !allowed && !(Math.abs(off) <= around) && (chain ? `changes the level by ${off.toFixed(1)} dB` : `${found.lufs.toFixed(1)} LUFS instead of ${level}`),
    found.peak > LIMITS.peak && `passes full level by ${found.peak.toFixed(1)} dB`,
    found.offset > LIMITS.offset && `has an offset of ${found.offset.toFixed(0)} dBFS`,
    ...Object.entries({ start: 'begins', release: 'is let go', end: 'ends' }).map(([at, words]) => found[at] > LIMITS.click && `clicks when it ${words} (${found[at].toFixed(0)} dB)`),
  ].filter(Boolean)
}

/** The places of sounds that a list leaves out, by instrument. */
export function missing(sounds) {
  return [...new Set(sounds.map(({ instrument }) => instrument))].flatMap((instrument) => {
    const has = new Set(sounds.filter((sound) => sound.instrument === instrument).map(({ index }) => index))
    return Array.from({ length: Math.max(...has) + 1 }, (_, i) => i).filter((i) => !has.has(i)).map((i) => `${instrument} ${i}`)
  })
}

async function measureAll(only = '', without) {
  const { sounds, chains, layered } = list()
  const gaps = missing(sounds)
  if (gaps.length) throw Error(`The list leaves out ${gaps.join(', ')}`)
  const jobs = [
    ...sounds.map((sound) => ({ title: `${sound.instrument}: ${sound.name}`, group: sound.group, sound })),
    ...layered.map((one) => ({ title: `Layered: ${one.name}`, group: one.group, layered: one, sound: { ...one, players: one.parts.map(({ part, index }) => ({ part, sound: sounds.find((x) => x.kind === part.kind && x.index === index) })) } })),
    ...chains.map((chain) => ({ title: `Chain: ${chain.name}`, group: chain.group, chain, source: sounds.find(({ instrument, name }) => `${instrument}: ${name}`.includes(SOURCES[chain.group])) })),
  ].filter(({ title, sound }) => title.toLowerCase().includes(only.toLowerCase()) && (without === undefined || sound?.kind !== without))
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs.length, availableParallelism()) }, async () => {
    const worker = new Worker(new URL(import.meta.url))
    while (next < jobs.length) {
      const job = jobs[next++]
      job.found = await new Promise((resolve, reject) => {
        worker.once('message', resolve)
        worker.once('error', reject)
        worker.postMessage({ sound: job.sound, chain: job.chain, source: job.source })
      })
      worker.removeAllListeners('error')
    }
    await worker.terminate()
  }))
  return jobs
}

const LEVELS = join(root, 'catalog/sound_levels.blood')
const [FROM, TO] = ['// The lists, written by the tool.\n', '// The end of the lists.\n']

/** An instrument whose test also limits a chord of four notes. Its sounds keep a trim with which nothing is wrong, below the common level. */
const CHORD_LIMIT = 'Four sounds'

/** The trim that brings a sound to its level without passing full level on a chord or the end of its control. */
export function trimOf(job) {
  const { group, sound, found } = job
  if (sound.instrument === CHORD_LIMIT && sound.trim !== 0 && !faults(job).length) return sound.trim
  const room = sound.level < 0 ? Infinity : 20 * Math.log10(sound.top / sound.values[sound.level])
  const off = goalOf(group, sound) - found.lufs
  const by = Math.min(off, LIMITS.peak - 0.1 - found.peak, room)
  // Songs that saved a sound know it by its level, so a sound that has one keeps it while it is near enough.
  const near = byLine(sound) ? Math.abs(off) <= LIMITS.aroundLine : sound.trim !== 0 && Math.abs(by) <= 0.5
  if (near && found.peak <= LIMITS.peak) return sound.trim
  return Math.round((sound.trim + by) * 10) / 10
}

/** What a sound will measure with the trim that it gets. */
export function louder(job) {
  const trim = trimOf(job)
  const by = trim - job.sound.trim
  const { lufs, alone, chord, peak, offset } = job.found
  return { ...job, sound: { ...job.sound, trim }, found: { ...job.found, lufs: lufs + by, alone: alone + by, chord: chord + by, peak: peak + by, offset: offset + by } }
}

/** Writes the trims of all instruments that have a level of their own. */
function writeTrims(jobs) {
  const lists = new Map()
  for (const job of jobs) {
    const { sound } = job
    if (!sound || sound.kind === DRUMS || job.layered) continue
    if (job.found.error) throw Error(`${job.title}: ${job.found.error}`)
    if (!lists.has(sound.kind)) lists.set(sound.kind, { title: sound.instrument, trims: [] })
    lists.get(sound.kind).trims[sound.index] = trimOf(job).toFixed(1).replace('-0.0', '0.0')
  }
  const rows = (trims) => Array.from({ length: Math.ceil(trims.length / 20) }, (_, i) => `            ${trims.slice(20 * i, 20 * i + 20).join(', ')},\n`).join('')
  const arms = [...lists].map(([kind, { title, trims }]) => `        // ${title}\n        ${kind} => in_list([\n${rows(trims)}        ], index)\n`)
  const text = readFileSync(LEVELS, 'utf8')
  const [before, rest] = text.split(FROM)
  const lead = '/// The change of one sound in dB, 0 for one that is not in the lists.\npub fn sound_trim(kind: u32, index: u32) -> f64 {\n    match kind {\n'
  writeFileSync(LEVELS, `${before}${FROM}${lead}${arms.join('')}        _ => 0.0\n    }\n}\n${TO}${rest.split(TO)[1]}`)
}

async function main() {
  const { values: options } = parseArgs({ options: { only: { type: 'string' }, write: { type: 'boolean' }, save: { type: 'string' }, table: { type: 'boolean' } } })
  if (options.write && options.only) throw Error('--write sets the levels of all sounds, without --only')
  let jobs = await measureAll(options.only)
  // Some instruments get louder by less than their level.
  for (let i = 0; options.write && i < 1; i++) {
    writeTrims(jobs)
    // The engine holds the trims of Drip Synth, so a new one is heard only after the next build. It moves everything by as much.
    const moved = jobs.filter(({ sound }) => sound?.kind === DRIP).map(louder)
    jobs = [...await measureAll('', DRIP), ...moved]
  }
  if (options.save) {
    mkdirSync(dirname(options.save), { recursive: true })
    writeFileSync(options.save, JSON.stringify(jobs.map(({ title, group, sound, found }) => ({ title, group, kind: sound?.kind, index: sound?.index, trim: sound?.trim, level: sound?.values[sound.level], ...found })), null, 1))
  }
  if (options.table) {
    console.log('| Sound | LUFS | One note | Chord | Peak | Rings |\n|---|---|---|---|---|---|')
    for (const { title, found } of jobs) console.log(`| ${title} | ${[found.lufs, found.alone, found.chord, found.peak].map((x) => x?.toFixed(1) ?? '').join(' | ')} | ${found.ring?.toFixed(1)} s |`)
  }
  let failed = 0
  for (const job of jobs) {
    const wrong = faults(job)
    if (!wrong.length) continue
    failed++
    console.log(`${job.title}: ${wrong.join(', ')}`)
  }
  const stale = options.only ? [] : Object.keys(ACCEPTED).filter((title) => !jobs.some((job) => job.title === title && faults({ ...job, title: '' }).length))
  for (const title of stale) console.log(`${title}: is in ACCEPTED, but keeps to the limits or is gone`)
  console.log(`${jobs.length} measured, ${failed} outside the limits, ${jobs.filter((job) => ACCEPTED[job.title]).length} accepted`)
  if (failed || stale.length) process.exitCode = 1
}

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) await main()
