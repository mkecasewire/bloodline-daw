// Reads a whole backup to find out whether it can be opened, and changes nothing. See "Backups" in docs/architecture.md.
import { BACKUP_FILE, readBackup } from './backup.js'
import { inspect, PROJECT_ENTRY } from './bundle.js'
import { asListed, readList, SOUNDS_ENTRY } from './sound-file.js'
import { indexSong } from './song-search.js'
import { whyRefused } from './store.js'
import { lend, pull } from './wasm.js'

const parse = (json) => JSON.parse(new TextDecoder().decode(json))
const MOST_NAMES = 3
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Opens each song in an app of its own, so that a damaged one reaches nothing else. `make` resolves to the exports of a new app.wasm. */
export function createOpener(make) {
  return async (json) => {
    try {
      const x = await make()
      const app = x.open_surface(1, 1, 0)
      const save = () => pull(x, Uint8Array, (ptr, length) => x.app_save(app, ptr, length))
      const empty = save()
      if (!lend(x, [json], (ptr, length) => x.app_load(app, ptr, length))) throw Error(whyRefused(json, empty))
      return parse(save())
    } catch (error) {
      throw error instanceof WebAssembly.RuntimeError ? Error('It is damaged, or too large for this browser.') : error
    }
  }
}

function named(what, samples) {
  const names = samples.slice(0, MOST_NAMES).map(({ id, name }) => (name ? `“${name}”` : `number ${id}`)).join(', ')
  const more = samples.length - MOST_NAMES
  return `${what}: ${names}${more > 0 ? ` and ${more} more` : ''}`
}

const sameLength = ({ channels, frames }, audio) => audio.sides === channels && audio.frames === frames

/** What is wrong with the audio that `listed` names, as sentences. `have` and `broken` are ids, and `same` compares two of one id. */
function audioFaults(listed, have, broken, same = sameLength) {
  // A damaged one counts also if the song does not list it: the file is refused all the same.
  const damaged = broken.map((id) => listed.find((sample) => sample.id === id) ?? { id })
  const missing = listed.filter(({ id }) => !broken.includes(id) && !have.has(id))
  const short = listed.filter((sample) => have.has(sample.id) && !same(sample, have.get(sample.id)))
  return [
    damaged.length && named('Damaged recordings', damaged),
    missing.length && named('Missing recordings', missing),
    short.length && named('Recordings of the wrong length or rate', short),
  ].filter(Boolean)
}

/** Tells how the earlier versions of a song are. `audio` is that of the song by id. */
async function versionFaults({ versions }, audio, open, read) {
  const places = [audio]
  let damaged = 0
  let lacking = 0
  for (const { file, shared } of versions) {
    try {
      const { json, samples, broken } = await inspect(PROJECT_ENTRY, file, read)
      const { samples: listed } = await open(json)
      for (const [id, place, other] of shared) if (!samples.has(id) && places[place]?.has(other)) samples.set(id, places[place].get(other))
      places.push(samples)
      if (broken.length) damaged++
      else if (audioFaults(listed, samples, broken).length) lacking++
    } catch (error) {
      if (read.stopped()) throw error
      places.push(new Map())
      damaged++
    }
  }
  return [
    damaged && `${damaged} of ${count(versions.length, 'earlier version')} ${damaged === 1 ? 'is' : 'are'} damaged`,
    lacking && `${lacking} of ${count(versions.length, 'earlier version')} ${lacking === 1 ? 'lacks' : 'lack'} recordings`,
  ].filter(Boolean)
}

/**
 * Reads all of `files`, backups or songs in files of their own. `open(json)` resolves to the saved form of a song, or throws; see
 * `createOpener`. `progress(done, total, name, share)` counts songs, and `share` goes from 0 to 1 with the bytes. Resolves to
 * `{ songs, notes, good }`. A song is `{ name, seconds, changed, tracks, faults, song }` with `faults` as sentences, none if it is
 * complete, and `song` for `bringBack`, or null if it cannot be opened. `notes` are about everything else, and `good`
 * says that nothing at all is wrong. Throws only when `signal` is aborted.
 */
export async function checkBackup(files, { open, progress = () => {}, signal }) {
  const [songs, notes, work] = [[], [], []]
  const all = files.reduce((sum, { size }) => sum + size, 0)
  let bytes = 0
  let at = 0
  let good = true
  let name = ''
  const tell = () => progress(at, work.length, name, all ? Math.min(1, bytes / all) : 1)
  const read = (length) => {
    signal?.throwIfAborted()
    bytes += length
    tell()
  }
  read.stopped = () => !!signal?.aborted
  const wrong = (text) => {
    good = false
    notes.push(text)
  }

  for (const file of files) {
    signal?.throwIfAborted()
    if (!BACKUP_FILE.test(file.name)) {
      work.push({ kind: 'song', name: file.name.replace(/\.bloodline$/i, ''), song: { name: file.name.replace(/\.bloodline$/i, ''), changed: file.lastModified, bytes: file.size, file, versions: [] } })
      continue
    }
    try {
      const { songs: found, cut, templates, sounds, complete } = await readBackup(file)
      for (const song of found) work.push({ kind: 'song', name: song.name, song })
      for (const { name, file } of templates) work.push({ kind: 'template', name, file })
      if (sounds) work.push({ kind: 'sounds', name: 'your own sounds', file: sounds })
      for (const name of cut) work.push({ kind: 'cut', name })
      if (!complete) wrong(`${file.name} was cut off or is damaged. What came after that point is lost and cannot be listed.`)
    } catch (error) {
      wrong(`${file.name}: ${error.message}`)
    }
  }

  for (const one of work) {
    signal?.throwIfAborted()
    name = one.name
    tell()
    if (one.kind === 'song') {
      const { song } = one
      const row = { name, seconds: song.seconds ?? 0, changed: song.changed, tracks: null, faults: [], song: null }
      songs.push(row)
      try {
        const { json, samples, broken } = await inspect(PROJECT_ENTRY, song.file, read)
        const saved = await open(json)
        row.tracks = saved.project.tracks.filter(({ kind }) => !kind).length
        row.seconds ||= indexSong(saved).seconds ?? 0
        row.faults.push(...audioFaults(saved.samples, samples, broken))
        // A song with damaged audio is refused as a whole, like any file.
        if (!broken.length) row.song = song
        row.faults.push(...await versionFaults(song, samples, open, read))
      } catch (error) {
        if (signal?.aborted) throw error
        row.faults.push(error.message)
      }
      if (row.faults.length) good = false
    } else if (one.kind === 'cut') {
      good = false
      songs.push({ name, seconds: 0, changed: 0, tracks: null, faults: ['The file ends within this song'], song: null })
    } else {
      const what = one.kind === 'sounds' ? 'Your own sounds' : `The template “${name}”`
      try {
        const own = one.kind === 'sounds'
        const { json, samples, broken } = await inspect(own ? SOUNDS_ENTRY : PROJECT_ENTRY, one.file, read)
        const faults = own ? audioFaults([...readList(json).listed.values()], samples, broken, asListed) : audioFaults((await open(json)).samples, samples, broken)
        if (faults.length) wrong(`${what}: ${faults.join('. ')}.`)
        else notes.push(`${what}: complete.`)
      } catch (error) {
        if (signal?.aborted) throw error
        wrong(`${what}: ${error.message}`)
      }
    }
    at++
  }
  signal?.throwIfAborted()
  return { songs, notes, good }
}
