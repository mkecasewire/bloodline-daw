// Tracks sent to another person as a file. The app makes and checks their JSON; this adds the audio and brings it back.
import { pack, PROJECT_ENTRY, TRACKS_ENTRY, unpack } from './bundle.js'
import { breathe, chunks } from './wasm.js'

/** The recordings listed in the tracks' JSON, as `{ id, name, channels, frames, rate, bpm }`. */
function recordings(json) {
  let list
  try {
    list = JSON.parse(new TextDecoder().decode(json)).samples
  } catch {}
  if (!Array.isArray(list) || !list.every((item) => Number.isInteger(item?.id))) {
    throw Error('This file is damaged (its tracks could not be read).')
  }
  return list
}

/**
 * Puts the JSON of `Session.export_tracks` into a Blob with the audio it lists. `read(id)` resolves to a sample, or to
 * nothing. `missing` holds the names of recordings that could not be read.
 */
export async function packTracks(json, read, plugins) {
  const samples = new Map()
  const missing = []
  for (const { id, name } of recordings(json)) {
    const sample = await read(id)
    if (sample) samples.set(id, sample)
    else missing.push(name)
  }
  return { file: await pack(TRACKS_ENTRY, json, samples, plugins), missing }
}

/** The names of recordings in the tracks' JSON of which the song uses a covered copy: with them goes out what was covered. */
export function uncovered(json, song) {
  const originals = new Set(recordings(song).map(({ covers }) => covers?.sample))
  return recordings(json).filter(({ id }) => originals.has(id)).map(({ name }) => name)
}

/** Unpacks a Blob of `packTracks` into `{ json, samples }`. Throws an Error for the user if it is anything else. */
export async function unpackTracks(blob) {
  const { json, samples, plugins } = await unpack(
    TRACKS_ENTRY,
    blob,
    PROJECT_ENTRY,
    'This file holds a whole song, not tracks. Open it instead.',
  )
  const listed = new Map()
  for (const item of recordings(json)) {
    const sample = samples.get(item.id)
    if (!sample) continue
    if (!sameFormat(item, describe(sample))) throw Error('This file is damaged (its audio does not match its tracks).')
    listed.set(item.id, sample)
  }
  return { json, samples: listed, ...(plugins && { plugins }) }
}

const describe = ({ rate, channels }) => ({ rate, channels: channels.length, frames: channels[0].length })

const sameFormat = (a, b) => a.rate === b.rate && a.channels === b.channels && a.frames === b.frames

/** Compares bits, so that NaN equals itself. */
export async function sameAudio(a, b) {
  if (!sameFormat(describe(a), describe(b))) return false
  for (const [i, channel] of a.channels.entries()) {
    const [x, y] = [channel, b.channels[i]].map((data) => new Uint32Array(data.buffer, data.byteOffset, data.length))
    for (let at = 0; at < x.length; at++) {
      if (x[at] !== y[at]) return false
      if (at % 4194304 === 4194303) await breathe()
    }
  }
  return true
}

/**
 * Adds unpacked tracks to a song. `song` connects it to the app and to storage:
 *
 * - `samples()` lists the complete recordings of the song as `{ id, rate, channels, frames }`; `read(id)` resolves to one's audio
 * - `begin({ name, bpm, rate, channels, frames })` registers a recording and returns its id, or 0 if there is no room
 * - `feed(id, left, right)` hands over its next frames; `drop(id)` forgets it
 * - `add(json, pairs)` is `Session.add_tracks`, with pairs of an id in the file and one in the song; false if it refuses
 * - `store(id, sample)` keeps the audio
 *
 * Until all audio is ready, the new recordings lack their last frames, so nothing saves them. The rest then happens in one
 * go. If `signal` stops it, or anything fails before that, the song and the storage are as they were.
 */
export async function addTracks({ json, samples }, song, signal) {
  const pairs = []
  const made = []
  try {
    for (const { id, name, bpm } of recordings(json)) {
      const sample = samples.get(id)
      if (!sample) continue
      const known = await findSame(sample, song, signal)
      if (known) {
        pairs.push([id, known])
        continue
      }
      const mine = song.begin({ name, bpm, ...describe(sample) })
      if (!mine) throw Error('There is no room for the recordings in this song.')
      const recording = { id: mine, sample, last: null }
      made.push(recording)
      pairs.push([id, mine])
      for (const { parts } of chunks(sample.channels)) {
        if (recording.last) feed(song, mine, recording.last)
        recording.last = parts
        await breathe()
        signal?.throwIfAborted()
      }
    }
    signal?.throwIfAborted()
    // No waiting from here on: an automatic save must not come in between.
    for (const { id, last } of made) feed(song, id, last)
    if (!song.add(json, pairs)) throw Error('The tracks could not be added to this song.')
  } catch (error) {
    for (const { id } of made) song.drop(id)
    throw error
  }
  for (const { id, sample } of made) song.store(id, sample)
}

/** The id of the song's recording with the same audio, if it has one. */
export async function findSame(sample, song, signal) {
  for (const item of song.samples()) {
    if (!sameFormat(item, describe(sample))) continue
    const other = await song.read(item.id)
    signal?.throwIfAborted()
    if (other && (await sameAudio(sample, other))) return item.id
  }
}

function feed(song, id, [left, right = left]) {
  if (!song.feed(id, left, right)) throw Error('A recording of these tracks could not be read.')
}
