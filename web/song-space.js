// What takes space in this browser: the sums for the panel "Space", and what of it can be made again. The database itself is
// read and changed by `web/store.js`.
import { desktop, wording } from './desktop.js'

/** Why something was not stored, for a sentence to the user. */
export const whyNotStored = (error) =>
  error?.name === 'QuotaExceededError' ? wording('the browser has no storage space left for this site', 'Bloodline has no storage space left') : error?.message

/** Resolves once a transaction is on the disk. A full disk can still refuse it after each of its requests has succeeded. */
export const written = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error('the operation stopped'))
  })

/** How many bytes a stored value has in its audio, files and text. */
export function bytesOf(value) {
  if (value instanceof Blob) return value.size
  if (typeof value === 'string') return value.length
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength
  if (Array.isArray(value)) return value.reduce((sum, x) => sum + bytesOf(x), 0)
  return value && typeof value === 'object' ? Object.values(value).reduce((sum, x) => sum + bytesOf(x), 0) : 0
}

// Every `sample` and `samples` in a project names audio, wherever it is. What this finds too much only counts as used.
function named(value, found) {
  if (Array.isArray(value)) for (const x of value) named(x, found)
  else if (value && typeof value === 'object') {
    for (const [name, x] of Object.entries(value)) {
      if (name === 'sample') found.add(x)
      else if (name === 'samples' && Array.isArray(x)) for (const id of x) found.add(id)
      named(x, found)
    }
  }
}

/**
 * What a saved project says about its audio: `{ bytes, unused, frozen, stretched }`, with the ids of recordings that nothing
 * uses, those of frozen tracks, and for stretched audio its id and that of the recording it was made from. Null if it cannot be read.
 */
export function readAudio(json) {
  try {
    const { project, samples, renders = [] } = JSON.parse(new TextDecoder().decode(json))
    const listed = new Set(samples.map(({ id }) => id))
    const used = new Set()
    named(project, used)
    // The original of a recording with covered places stays as long as that one is used.
    for (const { id, covers } of samples) if (covers && used.has(id)) used.add(covers.sample)
    return {
      bytes: json.length,
      unused: new Set([...listed].filter((id) => !used.has(id))),
      frozen: new Set(project.tracks.map(({ frozen }) => frozen?.sample).filter((id) => id !== undefined)),
      stretched: new Map(renders.filter(({ id }) => !listed.has(id)).map(({ id, sample }) => [id, sample])),
    }
  } catch {
    return null
  }
}

/**
 * Adds the bytes of the undo steps that are kept with a song to what `readAudio` found, as `steps`. A recording that one of them needs is not
 * unused, but only if they `fit` the song: others take space and are never used.
 */
export function addSteps(audio, json, fit) {
  if (!json) return
  audio.steps = json.length
  if (!fit) return
  const used = new Set()
  try { named(JSON.parse(new TextDecoder().decode(json)), used) } catch {}
  for (const id of used) audio.unused.delete(id)
}

/** Groups of two or more of `keys` for which `look` gives the same words. Those it gives nothing for are left out. */
export function alike(keys, look) {
  const groups = new Map()
  for (const key of keys) {
    const words = look(key)
    if (words) groups.set(words, [...(groups.get(words) ?? []), key])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

// A sound that is several of these counts as the first of them.
const KINDS = ['recordings', 'frozen', 'unused', 'stretched', 'versions']

/**
 * Sums the space of `songs`, each `{ id, name, history, audio, versions }` with `readAudio` of the song and, by number, of its
 * versions. `sizes` has the bytes of all stored audio by key. What several songs use is counted once, in `shared`, and what
 * none of them uses is in `other`. `project` is the song without its audio and its undo `steps`.
 */
export function tally(songs, sizes) {
  const owners = new Map()
  const rows = songs.map(({ id, name, history, audio, versions }) => {
    const kinds = new Map()
    const add = (key, kind) => {
      if (!sizes.has(key)) return
      const old = kinds.get(key)
      if (old === undefined || KINDS.indexOf(kind) < KINDS.indexOf(old)) kinds.set(key, kind)
    }
    for (const [sample, key] of history.links) {
      const kind = audio?.frozen.has(sample) ? 'frozen' : audio?.unused.has(sample) ? 'unused' : audio?.stretched.has(sample) ? 'stretched' : 'recordings'
      add(key, kind)
    }
    for (const key of history.staged.values()) add(key, 'recordings')
    for (const { id, links } of history.versions) {
      for (const [sample, key] of links) add(key, versions.get(id)?.stretched.has(sample) ? 'stretched' : 'versions')
    }
    for (const key of kinds.keys()) owners.set(key, (owners.get(key) ?? 0) + 1)
    return { id, name, kinds, project: audio?.bytes ?? 0, steps: audio?.steps ?? 0, text: [...versions.values()].reduce((sum, x) => sum + (x?.bytes ?? 0), 0), unnamed: history.versions.filter((v) => !v.name && !v.variant).length }
  })
  const result = { songs: [], shared: 0, other: 0 }
  for (const { id, name, kinds, project, steps, text, unnamed } of rows) {
    const row = { id, name, project, steps, recordings: 0, frozen: 0, unused: 0, stretched: 0, versions: text, shared: 0, unnamed }
    for (const [key, kind] of kinds) row[owners.get(key) > 1 ? 'shared' : kind] += sizes.get(key)
    result.songs.push(row)
  }
  for (const [key, bytes] of sizes) {
    if (!owners.has(key)) result.other += bytes
    else if (owners.get(key) > 1) result.shared += bytes
  }
  return result
}

/** All bytes that `tally` found. */
export const total = ({ songs, shared, other }) =>
  songs.reduce((sum, x) => sum + x.project + x.steps + x.recordings + x.frozen + x.unused + x.stretched + x.versions, shared + other)

// What is kept for all songs, apart from them: own sounds, own templates, references, the last exports, the lists of albums and mixes, and the
// names in own sample folders and in a folder with copies.
const LIBRARY = ['bloodline-sounds', 'bloodline-templates', 'bloodline-references', 'bloodline-exports', 'bloodline-album', 'bloodline-samples', 'bloodline-folder-copies']

/** How many bytes a database takes, reading one value at a time. 0 if it is not there, and -1 if a part of it cannot be read. */
async function weighDatabase(name) {
  const db = await new Promise((resolve) => {
    const request = indexedDB.open(name)
    // It was not there. Without this it would be left behind empty, and its owner could not set it up any more.
    request.onupgradeneeded = () => request.transaction.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve()
  })
  if (!db) return 0
  let sum = 0
  try {
    if (!db.objectStoreNames.length) return 0
    const tx = db.transaction([...db.objectStoreNames])
    for (const store of db.objectStoreNames) {
      tx.objectStore(store).openCursor().onsuccess = ({ target: { result: at } }) => {
        if (!at) return
        sum += bytesOf(at.value)
        at.continue()
      }
    }
    await written(tx)
  } catch (error) {
    console.warn('A part of the storage could not be counted', error)
    return -1
  } finally {
    db.close()
  }
  return sum
}

/** How many bytes the things take that are kept for all songs, or -1 if that could not be counted. */
export async function weighLibrary() {
  const sizes = await Promise.all(LIBRARY.map(weighDatabase))
  return sizes.includes(-1) ? -1 : sizes.reduce((a, b) => a + b, 0)
}

/** The stretched audio among these links that can be made again, because the recording it was made from is there, `whole`. */
export function remakeable(links, audio, whole) {
  return [...(audio?.stretched ?? [])].filter(([id, sample]) => links.has(id) && links.has(sample) && whole(links.get(sample))).map(([id]) => id)
}

// About 45 minutes of a stereo recording.
const LITTLE = 1e9

/** Whether the browser soon has no more room: less than 1 GB, or than a tenth of all it gives. */
export function nearlyFull({ usage = -1, quota = -1 } = {}) {
  return usage >= 0 && quota > 0 && quota - usage < Math.min(LITTLE, quota / 10)
}

// A site quota is not the free space on the computer. Keep the quota check for optional cached exports.
export const warnAboutSpace = estimate => !desktop && nearlyFull(estimate)

export const WHY_KEEP = 'Bloodline asks your browser to keep your songs for good. Otherwise it may delete them by itself when the disk gets full.'

/**
 * Asks the browser once to keep the data for good, and tells why. Firefox puts the question to the person, so it is not repeated
 * there. Other browsers decide by themselves without a word, and may agree later.
 */
export async function askToKeep({ storage, settings, tell, asksPerson = /Firefox/.test(navigator.userAgent) }) {
  if (desktop || !storage?.persist || (await storage.persisted?.())) return
  const asked = settings.get('askedToKeep')
  if (asked && asksPerson) return
  if (!asked) {
    settings.set('askedToKeep', true)
    tell(WHY_KEEP)
  }
  await storage.persist()
}
