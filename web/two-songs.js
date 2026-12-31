// "Voice over other music…": takes two songs apart, finds their beats and keys, and hands the voice of one and the music of the other
// to the app. `app/two_songs.blood` has the panel and chooses pitch, tempo and start.
import { harmony, separate } from './listen.js'
import { findBeats, gridOf } from './song-mix.js'
import { readTags } from './tags.js'
import { breathe, lend, pull } from './wasm.js'

const NAMES = ['Voice', 'Drums', 'Bass', 'Rest']

/** How loud each beat is, from the first bar on, or of the beats `before` that. */
export function beatLevels({ rate, channels }, { bpm, first }, before = false) {
  const beat = 60 / bpm
  // A hundredth of a beat is no beat of its own.
  const early = before ? Math.max(0, Math.ceil(first / beat - 0.01)) : 0
  const count = before ? early : Math.max(1, Math.floor((channels[0].length / rate - first) / beat + 0.01))
  return Array.from({ length: count }, (_, k) => {
    const i = k - early
    const from = Math.max(0, Math.round((first + i * beat) * rate))
    const to = Math.min(channels[0].length, Math.round((first + (i + 1) * beat) * rate))
    let sum = 0
    for (const side of channels) for (let j = from; j < to; j++) sum += side[j] * side[j]
    return Math.sqrt(sum / Math.max(1, to - from) / channels.length)
  })
}

/**
 * Beats and key of a recording with the parts at `wanted` of drums, bass, voice and rest, as `{ parts, heard }`; see `HeardSong`.
 * `tempo` is what its clip or file says, 0 to find out.
 */
export async function takeApart(sound, wanted, { tempo = 0, signal, progress = () => {}, split = separate, key = harmony, beats = findBeats }) {
  let found = await beats(sound, signal, tempo)
  // Long chords can have too few clear beats at their tempo, and enough at half of it.
  if (tempo && found[1] < 8) found = await beats(sound, signal)
  const grid = gridOf(found, sound, tempo)
  progress(0.1)
  const heard = (await key(sound, (p) => progress(0.1 + 0.1 * p), signal)).key
  const all = await split(sound, 'four', (p) => progress(0.2 + 0.8 * p), signal)
  const parts = wanted.map((i) => all[i])
  const { bpm, beats: count, first, loose } = grid
  return { parts, heard: { bpm, beats: count, first, loose, tonic: heard ? heard[0] : -1, minor: heard?.[1] === 1, before: beatLevels(parts[0], grid, true), levels: parts.map((part) => beatLevels(part, grid)) } }
}

/**
 * Answers request 395 of the app. `pick()` gives a file or null and `decode(file)` its sound. Until the panel is kept its recordings are
 * `strays`, so that no saved song has them unless it uses them.
 */
export function createTwoSongs({ ui, store, strays, pick, decode, report, apart = takeApart }) {
  // The files that were chosen, under their numbers. Only the two of the panel stay.
  const files = new Map()
  let last = 0
  let current

  function end() {
    const job = current
    current = undefined
    job?.stop.abort()
    if (job) strays.drop(job.samples)
  }

  function tell(progress, ids = [], heard = '') {
    const { exports: x, handle, wake } = ui()
    const taken = lend(x, [Uint32Array.from(ids), new TextEncoder().encode(heard)], (...slices) => x.app_two_songs(handle, progress, ...slices))
    wake()
    return !!taken
  }

  async function choose(side) {
    const file = await pick()
    if (!file) return
    const { exports: x, handle, wake } = ui()
    const name = file.name.replace(/\.[^.]+$/, '') || file.name
    const number = ++last
    if (lend(x, [new TextEncoder().encode(name)], (ptr, n) => x.app_two_songs_file(handle, side, number, ptr, n))) files.set(number, file)
    wake()
  }

  // The sound of a side and the tempo that its file or clip says, 0 for none.
  async function read(clip, file, tempo) {
    if (file) {
      const sound = await decode(files.get(file))
      const said = (await readTags(files.get(file))).bpm || sound.tempo
      // What no song can have is no tempo.
      return { sound, tempo: said >= 20 && said <= 400 ? said : 0 }
    }
    const { exports: x, handle } = ui()
    const [id, offset, seconds] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
    const audio = id && await store.sample(id)
    if (!audio) throw Error('The recording of a clip is missing.')
    const from = Math.round(offset * audio.rate)
    return { sound: { rate: audio.rate, channels: audio.channels.map((side) => side.slice(from, from + Math.round(seconds * audio.rate))) }, tempo }
  }

  async function begin() {
    end()
    const { exports: x, handle } = ui()
    const bytes = pull(x, Uint8Array, (ptr, n) => x.app_two_songs_request(handle, ptr, n))
    if (!bytes.length) return
    const request = JSON.parse(new TextDecoder().decode(bytes))
    for (const number of files.keys()) if (!request.files.includes(number)) files.delete(number)
    const job = current = { stop: new AbortController(), samples: new Map() }
    const { signal } = job.stop
    try {
      const songs = []
      for (const [i, wanted] of [[2], [0, 1, 3]].entries()) {
        const { sound, tempo } = await read(request.clips[i], request.files[i], request.tempos[i])
        signal.throwIfAborted()
        songs.push(await apart(sound, wanted, { tempo, signal, progress: (p) => { if (job === current) tell(0.95 * (i + p) / 2) } }))
        signal.throwIfAborted()
        await breathe()
      }
      const ids = []
      for (const [i, part] of songs.flatMap(({ parts }) => parts).entries()) {
        ids.push(await strays.add(job.samples, NAMES[i], part))
        // What came in after the end was not there to be dropped.
        if (job !== current) return strays.drop(job.samples)
      }
      if (!tell(1, ids, JSON.stringify({ voice: songs[0].heard, music: songs[1].heard }))) throw Error('No voice was found, or a song is too short.')
    } catch (error) {
      if (job !== current) return
      end()
      tell(-1)
      report(error.message)
    }
  }

  /** What the app asks for: 0 stops, 1 and 2 choose a file for the voice and for the music, 3 begins. */
  return async (what) => (what === 0 ? end() : what === 3 ? begin() : choose(what - 1))
}
