// "Click for the band…": the click with its counts as a file, left of the song in one stereo file, or as a track. app/click_track.blood
// calculates it. As a worker, this file plays the song for the right side.
import { Engine } from './engine.js'
import { fileName } from './stems.js'
import { alloc, breathe, chunks, planSamples } from './wasm.js'
import { wavHead } from './wav-place.js'
import { renderMix } from './wav.js'

/** The name of a new click in the song, `CUE_CLICK` in the app. It is known afterwards by a mark that the app keeps, not by this. */
export const CLICK_NAME = 'Click for the band'
const PIECE = 1 << 16
const TRACK_WORDS = 6
const DEVICE_WORDS = 6
const SEND_WORDS = 4
const CLIP_WORDS = 9
// A song this loud is turned down, so that 24 bits can hold it.
const LOUDEST = 0.99

/**
 * What no mix may have, from `read(what)`, which calls `app_click_tracks`: the ids of the `tracks` with nothing but clicks for the band,
 * the `sounds` of clicks, and the tracks in which a click is `baked` into one sound with other clips.
 */
export function findClicks(read) {
  const [tracks, sounds, baked] = [0, 1, 2].map((what) => [...read(what)])
  return { tracks, sounds, baked }
}

/** What an export says about the clicks; empty if there are none. */
export function clicksNote({ tracks, sounds, baked }) {
  if (baked.length) return 'The click for the band is in it: its track is frozen or has a plugin, with other clips beside the click. Move the click to a track of its own.'
  return tracks.length || sounds.length ? 'Without the click for the band.' : ''
}

/**
 * A plan without the clicks for the band. A track with nothing else says nothing: neither it, nor what it sends, nor what follows it.
 * On other tracks only the clips of clicks are silent.
 */
export function withoutClicks(plan, { tracks, sounds }) {
  if (!(tracks.length || sounds.length) || !plan.length) return plan
  const words = plan.slice()
  const silent = new Set()
  for (let i = 0; i < words[8]; i++) {
    const at = 20 + i * TRACK_WORDS
    if (!tracks.includes(words[at])) continue
    silent.add(i)
    words[at + 3] = 0
  }
  const clips = 20 + words[8] * TRACK_WORDS + words[9] * DEVICE_WORDS + words[10] + words[11] + words[12] * SEND_WORDS
  for (let i = 0; i < words[15]; i++) {
    const at = clips + i * CLIP_WORDS
    if (silent.has(words[at]) || sounds.includes(words[at + 1])) words[at + 5] = 0
  }
  return words
}

/** One or two sides, all as long, as a WAV file of 24 bits. */
export function wav24(sides, rate) {
  const frames = sides[0].length
  const size = frames * sides.length * 3
  const audio = new Uint8Array(size + (size % 2))
  let to = 0
  for (let i = 0; i < frames; i++) {
    for (const side of sides) {
      const x = Math.round(Math.max(-1, Math.min(1, side[i])) * 8388607)
      audio[to++] = x
      audio[to++] = x >> 8
      audio[to++] = x >> 16
    }
  }
  return new Blob([wavHead({ rate, channels: sides.length, bits: 24, size, after: size % 2 }), audio], { type: 'audio/wav' })
}

/** Plays a whole song and returns its middle as one side. `samples` are `[id, channels]` at `rate`. */
export async function playMiddle({ wasm, plan, samples, rate }) {
  const engine = new Engine(await WebAssembly.compile(wasm), rate)
  for (const [id, channels] of samples) {
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('there is not enough memory')
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  const { blocks, frames } = await renderMix(engine, plan, rate)
  const out = new Float32Array(frames)
  let at = 0
  for (const [left, right] of blocks) {
    for (let i = 0; i < left.length && at < frames; i++) out[at++] = (left[i] + right[i]) / 2
  }
  return out
}

/** The whole click from `app.wasm`, in pieces so that the page stays quick. */
async function readClick({ exports: x, handle }, frames, signal, onProgress) {
  const out = new Float32Array(frames)
  const ptr = alloc(x, PIECE * 4)
  try {
    for (let at = 0; at < frames; at += PIECE) {
      signal?.throwIfAborted()
      const size = Math.min(PIECE, frames - at)
      if (!x.app_click_track_sound(handle, at, ptr, size)) throw Error('it cannot be calculated any more')
      out.set(new Float32Array(x.memory.buffer, ptr, size), at)
      if (at % (PIECE * 16) === 0) {
        onProgress(at / frames)
        await breathe()
      }
    }
  } finally {
    x.blood_free(ptr, PIECE * 4)
  }
  return out
}

/**
 * Makes what the panel asks for. `readPlan()` gives the plan of the whole mix, `request(rate)` that of the click, `load(id)` a recording as
 * the engine plays it, `make(job, transfer)` runs `playMiddle` in a worker and `keep(name, sample)` puts a recording on its track.
 * Resolves to a note for the person, and to a file and its name unless it became a track.
 */
export async function makeClick({ ui, rate, request, readPlan, load, make, keep }, onProgress = () => {}, signal) {
  // Only the stereo file needs the song. Both plans are read one right after the other, so they are of the same song.
  let job = request(rate)
  if (!job) throw Error('there are no clips in the song, or it is longer than two hours')
  const plan = job.kind === 'sides' ? await readPlan() : null
  job = plan ? request(rate) : job
  signal?.throwIfAborted()
  const share = plan ? 0.2 : 0.9
  const click = await readClick(ui(), job.frames, signal, (part) => onProgress(part * share, 'Calculating the click…'))
  if (job.kind === 'track') {
    await keep(CLICK_NAME, { rate, channels: [click] })
    return { note: 'The click is on its own track, muted. No exported mix has it.' }
  }
  const name = fileName(job.name)
  const start = job.lead ? ` The song begins ${(job.lead / rate).toFixed(3)} s into it.` : ''
  if (!plan) return { file: wav24([click], rate), name: `${name} click.wav`, note: `Saved ${name} click.wav.${start}` }

  onProgress(share, 'Playing the song…')
  const samples = []
  let missing = 0
  for (const id of planSamples(plan)) {
    signal?.throwIfAborted()
    const found = await load(id)
    // The page keeps the original.
    if (found) samples.push([id, found.channels.map((data) => data.slice())])
    else missing++
  }
  const { song, error } = await make({ plan, samples, rate }, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
  signal?.throwIfAborted()
  if (error) throw Error(error)
  onProgress(0.9, 'Writing the file…')
  await breathe()
  const frames = Math.max(click.length, job.lead + song.length)
  const [left, right] = [new Float32Array(frames), new Float32Array(frames)]
  left.set(click)
  right.set(song, job.lead)
  let peak = 0
  for (const x of right) peak = Math.max(peak, Math.abs(x))
  const down = peak > LOUDEST ? LOUDEST / peak : 1
  if (down < 1) for (let i = 0; i < frames; i++) right[i] *= down
  const notes = [`Saved ${name} click left, song right.wav.${start}`]
  if (down < 1) notes.push(`The song is ${(-20 * Math.log10(down)).toFixed(1)} dB softer to fit.`)
  if (missing) notes.push(`${missing} missing audio ${missing === 1 ? 'file is' : 'files are'} silent.`)
  return { file: wav24([left, right], rate), name: `${name} click left, song right.wav`, note: notes.join(' ') }
}

if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = async ({ data }) => {
    try {
      const song = await playMiddle(data)
      postMessage({ song }, [song.buffer])
    } catch (error) {
      postMessage({ error: error instanceof WebAssembly.RuntimeError || error instanceof RangeError ? 'there is not enough memory' : error.message })
    }
  }
}
