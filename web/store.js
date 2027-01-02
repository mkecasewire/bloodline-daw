// The songs and their decoded samples in IndexedDB. Only JSON and links go into a version.
//
// The project store holds the list of songs, and for each one its JSON and its history. The first song has the keys from
// before there were several, so that nothing had to move.
//
// Very long settings of plugins lie beside the samples, once each, and are linked like them. The JSON has their keys, and a
// version that no app opens, until `join` puts them back. Only `current`, the stored songs and the stored versions are like
// that: everybody else gets whole songs.
import { wording } from './desktop.js'
import { foldersOf, placeOf } from './song-folders.js'
import { flacPart, startFlacConversion } from './flac-storage.js'
import { expiredVersions, summary } from './history.js'
import { forgetIndex, indexRows, keepIndex } from './song-search.js'
import { PIECE } from './long-import.js'
import { brokeOver, dropLeftSteps, leaveSteps, leftSteps, sealOf } from './kept-steps.js'
import { sameAudio } from './exchange.js'
import { addSteps, alike, bytesOf, readAudio, remakeable, tally, whyNotStored as explain } from './song-space.js'

const PROJECT_KEY = 'current'
const HISTORY_KEY = 'history'
const SONGS_KEY = 'songs'
const FIRST = 1
const PLUGINS_KEY = 'plugin-sounds'
const FLAC_KEY = 'flac-checked'
// The newest undo steps of a song, `{ seal, json, links }`, written together with it. They count only while `seal` and `links`, the
// keys behind its ids, fit what is stored.
const STEPS_KEY = 'steps'
// The song as the update to several songs found it: its JSON, history and versions. Its audio is kept as well.
const BACKUP_KEY = 'before-songs'
// The recording under way, among the samples: what it belongs to under this key, its sound under `[key, frame]` and what
// was played under `[key, 'notes', number]`.
const RESCUE_KEY = 'rescue'
// In localStorage, for each song: the project of a page that closed before the database had it.
const LEFT_KEY = 'bloodline.left'
// The same with keys of settings that the database has. Older pages must not find it: they would let go of the settings.
const LEFT_APART_KEY = 'bloodline.left-apart'
// `APART` in session/json.blood, added to the version of a song with keys, and what a key looks like there.
const APART = 1000000
const SETTING = /"((?:replacement_)?state)":"(#(\d+)-[^"]*)"/g
// In localStorage, for each song: the name of a set or project that is being imported while the song is open.
const IMPORT_KEY = 'bloodline.import'
const INTERVAL = 10 * 60 * 1000
// How long the audio of a file that was just opened may stay in memory for the player.
const FRESH_MS = 5000
// Samples longer than `PIECE` frames are stored in pieces. Chromium refuses values over 127 MB.
/** Pieces on their way to storage at the same time. */
const AT_ONCE = 3
// Compressed samples larger than this are stored in pieces too, under `[key, 'flac', byteOffset]`.
const FLAC_PIECE = 32 * 1024 * 1024
const PIECE_KEPT_MS = 20_000
// Recordings of more frames than this, about three minutes, are compressed piece by piece. Whole, they would be in memory four times.
const PACK_IN_PIECES = 16 * PIECE

/**
 * Whether this page is the only one that may write a song; another tab would overwrite its samples. Returns
 * `{ mine, release }`.
 */
async function claimSong(id) {
  if (!navigator.locks) return { mine: true, release() {} }
  return new Promise((resolve) => {
    // The wait covers a reload, where the old page lets go of the lock a moment after the new one starts.
    navigator.locks
      .request(`bloodline-song:${id}`, { signal: AbortSignal.timeout(1000) }, () =>
        new Promise((release) => resolve({ mine: true, release })))
      // Where locks are refused, so is the database, and that gets its own message.
      .catch((error) => resolve({ mine: error.name === 'SecurityError', release() {} }))
  })
}

const readerLock = (id) => `bloodline-reader:${id}`

/** Tells the other tabs that this one shows a song that it may not write. Returns a function that ends it. */
async function claimReading(id) {
  if (!navigator.locks) return () => {}
  return new Promise((resolve) => {
    navigator.locks.request(readerLock(id), { mode: 'shared' }, () => new Promise((release) => resolve(release))).catch(() => resolve(() => {}))
  })
}

const IN_USE = wording('This song is open in another tab, which may still need it. Close that tab first.', 'Close the song first.')

/** Does `work` while no other tab reads a song. Fails if one does: it may still need audio that this one would delete. */
async function alone(id, work) {
  if (!navigator.locks) return work()
  return navigator.locks.request(readerLock(id), { ifAvailable: true }, (lock) => {
    if (lock === null) throw Error(IN_USE)
    return work()
  })
}

/** Part of the update itself: if this copy cannot be made, the old database stays as it is. */
function backUp(tx) {
  const projects = tx.objectStore('project')
  const versions = tx.objectStore('versions')
  const json = projects.get(PROJECT_KEY)
  const history = projects.get(HISTORY_KEY)
  history.onsuccess = () => {
    if (!json.result) return
    const copy = { json: json.result, history: history.result, versions: new Map() }
    const ids = (copy.history?.versions ?? []).map(({ id }) => id)
    const next = () => {
      const id = ids.pop()
      if (id === undefined) return projects.put(copy, BACKUP_KEY)
      versions.get(id).onsuccess = ({ target }) => {
        copy.versions.set(id, target.result)
        next()
      }
    }
    next()
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline', 3)
    // Version 3 changed no store. It keeps out pages from before there were several songs, which would delete the audio
    // of every song but theirs.
    request.onupgradeneeded = ({ target: { transaction }, oldVersion }) => {
      if (!oldVersion) {
        request.result.createObjectStore('project')
        request.result.createObjectStore('samples')
      }
      if (oldVersion < 2) request.result.createObjectStore('versions')
      if (oldVersion) backUp(transaction)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const headOf = (json) => /^{"version":(\d+)/.exec(new TextDecoder().decode(json.subarray(0, 32)))
const isApart = (json) => Number(headOf(json)?.[1]) >= APART

/** The keys of the settings that a song does not have itself. */
function settingsOf(json) {
  const keys = new Set()
  if (json && isApart(json)) for (const [, , key] of new TextDecoder().decode(json).matchAll(SETTING)) keys.add(key)
  return keys
}

/** The song with those settings in their places that `texts` has. It is whole again once no key is left. */
function join(json, texts) {
  if (!json || !isApart(json)) return json
  const text = new TextDecoder().decode(json)
  const parts = []
  let at = 0
  let left = false
  const add = (end) => parts.push(new TextEncoder().encode(text.slice(at, end)))
  for (const found of text.matchAll(SETTING)) {
    const setting = texts.get(found[2])
    if (!setting?.length) {
      left = true
      continue
    }
    const from = found.index + found[1].length + 4
    add(from)
    parts.push(setting)
    at = from + found[2].length
  }
  add()
  if (!left) {
    const [head, version] = headOf(json)
    parts[0] = new Uint8Array([...new TextEncoder().encode(head.replace(version, version - APART)), ...parts[0].subarray(head.length)])
  }
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let to = 0
  for (const part of parts) {
    whole.set(part, to)
    to += part.length
  }
  return whole
}

/** Has the settings of a song under their keys when the transaction ends. */
function getSettings(samples, json, links) {
  const texts = new Map()
  for (const key of settingsOf(json)) {
    const link = links?.get(key)
    if (link !== undefined) samples.get(link).onsuccess = ({ target }) => target.result && texts.set(key, target.result)
  }
  return texts
}

/** The ids of the samples listed in a saved project, or null if it lists none in the expected form. */
export function savedSampleIds(json) {
  return sampleIds(JSON.parse(new TextDecoder().decode(json)))
}

function sampleIds({ samples }) {
  if (!Array.isArray(samples) || !samples.every((sample) => Number.isSafeInteger(sample?.id) && sample.id > 0)) return null
  return new Set(samples.map((sample) => sample.id))
}

/** The ids of all audio a saved project plays: its samples, and what was made from them for another tempo or pitch. */
export function savedAudioIds(json) {
  return audioIds(JSON.parse(new TextDecoder().decode(json)))
}

function audioIds(saved) {
  const ids = sampleIds(saved)
  if (ids) for (const { id } of saved.renders ?? []) ids.add(id)
  return ids
}

/** Why the app refused a saved project. `own` is one that this app has saved itself. */
export function whyRefused(json, own) {
  const version = (bytes) => JSON.parse(new TextDecoder().decode(bytes)).version
  try {
    if (version(json) > version(own)) return 'It was made by a newer version of Bloodline. Update Bloodline and try again.'
  } catch {
    // Not even JSON.
  }
  return 'It is damaged, or made by a different version of Bloodline.'
}

function sameBytes(a, b) {
  if (a?.length !== b.length) return false
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Pieces go under `[key, first frame]`, and what they belong to under the key. Calls `done` after the last request. */
function putSample(samples, key, sample, done) {
  const { rate, channels } = sample
  const frames = channels[0].length
  if (frames <= PIECE) {
    samples.put(sample, key).onsuccess = done
    return
  }
  samples.put({ rate, frames, count: channels.length }, key)
  let at = 0
  let waiting = 0
  // Few at once, so that only few copies are in memory. A view would not do: the browser stores the whole recording behind it with each piece.
  const next = () => {
    if (at < frames) {
      waiting++
      samples.put(channels.map((data) => data.slice(at, at + PIECE)), [key, at]).onsuccess = () => {
        waiting--
        next()
      }
      at += PIECE
    } else if (!waiting) done?.()
  }
  for (let i = 0; i < AT_ONCE; i++) next()
}

/** Atomically replaces a raw entry (and any raw pieces) with a verified FLAC entry inside a readwrite transaction. */
function putFlac(samples, key, record, oldHead, done) {
  if (oldHead?.frames && !oldHead.format) {
    for (let at = 0; at < oldHead.frames; at += PIECE) samples.delete([key, at])
  }
  // A long one was packed in pieces, and all but the first are `stored`.
  const { data, stored = 0, ...head } = record
  if (!stored && data.byteLength <= FLAC_PIECE) {
    samples.put({ ...head, data }, key).onsuccess = done
    return
  }
  samples.put({ ...head, bytes: data.byteLength + stored, piece: FLAC_PIECE }, key)
  let at = 0
  const next = () => {
    if (at >= data.byteLength) return done?.()
    samples.put(data.slice(at, at + FLAC_PIECE), [key, 'flac', at]).onsuccess = next
    at += FLAC_PIECE
  }
  next()
}

/** Puts `[key, sample]` pairs one after another, so that the browser copies only one at a time. `progress` gets how many are done. */
function putSamples(samples, list, progress = () => {}) {
  function put(done) {
    progress(done, list.length)
    if (done < list.length) putSample(samples, ...list[done], () => put(done + 1))
  }
  put(0)
}

/** Has the sample (or raw FLAC record) as its `result` when the transaction ends. */
function getSample(samples, key, rawOnly = false) {
  const found = {}
  samples.get(key).onsuccess = ({ target: { result: head } }) => {
    found.result = head
    if (head?.format === 'flac') {
      if (rawOnly || !head.bytes || !head.piece) return
      const count = Math.ceil(head.bytes / head.piece)
      const parts = new Array(count)
      let missing = false
      for (let i = 0, at = 0; i < count; i++, at += head.piece) {
        samples.get([key, 'flac', at]).onsuccess = ({ target }) => {
          if (!target.result) {
            missing = true
            found.result = undefined
            return
          }
          if (!missing) parts[i] = target.result
        }
      }
      found.result = { ...head, parts }
      return
    }
    if (!head?.frames) return
    const channels = Array.from({ length: head.count }, () => new Float32Array(head.frames))
    let missing = false
    for (let at = 0; at < head.frames; at += PIECE) {
      samples.get([key, at]).onsuccess = ({ target }) => {
        if (!target.result) {
          missing = true
          found.result = undefined
          return
        }
        if (!missing) channels.forEach((data, channel) => data.set(target.result[channel], at))
      }
    }
    found.result = { rate: head.rate, channels }
  }
  return found
}

function sampleInfoOf(head) {
  if (!head) return undefined
  if (head.format === 'flac') return { rate: head.rate, channels: head.count, frames: head.frames, format: 'flac' }
  if (head.frames) return { rate: head.rate, channels: head.count, frames: head.frames }
  return { rate: head.rate, channels: head.channels.length, frames: head.channels[0]?.length ?? 0 }
}

function sliceSample(sample, from, count) {
  const total = sample.channels[0]?.length ?? 0
  const start = Number.isFinite(from) ? Math.max(0, Math.min(total, Math.floor(from))) : 0
  const want = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  const end = Math.min(total, start + want)
  return { rate: sample.rate, channels: sample.channels.map((data) => data.slice(start, end)) }
}

/**
 * Reads only the stored pieces covering `[from, from + count)`, or the FLAC record to decode: with the blocks that cover them as its `part`, or whole
 * if it has no list of its blocks. `last` keeps the piece of a FLAC file that was read last, because many ranges lie in each.
 */
function getSampleRange(samples, key, from, count, last = {}) {
  const found = {}
  samples.get(key).onsuccess = ({ target: { result: head } }) => {
    if (!head) {
      found.result = undefined
      return
    }
    if (head.format === 'flac') {
      const start = Number.isFinite(from) ? Math.max(0, Math.min(head.frames, Math.floor(from))) : 0
      const part = flacPart(head, start, Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0)
      if (part) {
        const { data, frameSizes, ...rest } = head
        found.result = { ...rest, part }
        if (data) {
          part.data = data.slice(part.start, part.end)
          return
        }
        part.data = new Uint8Array(part.end - part.start)
        for (let at = Math.floor(part.start / head.piece) * head.piece; at < part.end; at += head.piece) {
          const put = (piece) => {
            if (!piece) return void (found.result = undefined)
            part.data.set(piece.subarray(Math.max(0, part.start - at), part.end - at), Math.max(0, at - part.start))
          }
          const name = `${key} ${head.bytes} ${at}`
          if (last.name === name) put(last.piece)
          else samples.get([key, 'flac', at]).onsuccess = ({ target }) => {
            Object.assign(last, { name, piece: target.result })
            put(target.result)
          }
        }
        return
      }
      if (!head.bytes || !head.piece) {
        found.result = head
        return
      }
      const pieces = Math.ceil(head.bytes / head.piece)
      const parts = new Array(pieces)
      let missing = false
      for (let i = 0, at = 0; i < pieces; i++, at += head.piece) {
        samples.get([key, 'flac', at]).onsuccess = ({ target }) => {
          if (!target.result) {
            missing = true
            found.result = undefined
            return
          }
          if (!missing) parts[i] = target.result
        }
      }
      found.result = { ...head, parts }
      return
    }
    if (!head.frames) {
      found.result = sliceSample(head, from, count)
      return
    }
    const total = head.frames
    const start = Number.isFinite(from) ? Math.max(0, Math.min(total, Math.floor(from))) : 0
    const want = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
    const end = Math.min(total, start + want)
    const len = end - start
    const channels = Array.from({ length: head.count }, () => new Float32Array(len))
    if (len === 0) {
      found.result = { rate: head.rate, channels }
      return
    }
    const firstPiece = Math.floor(start / PIECE) * PIECE
    const lastPiece = Math.floor((end - 1) / PIECE) * PIECE
    let missing = false
    for (let at = firstPiece; at <= lastPiece; at += PIECE) {
      samples.get([key, at]).onsuccess = ({ target }) => {
        const piece = target.result
        if (!piece) {
          missing = true
          found.result = undefined
          return
        }
        if (missing) return
        const copyFrom = Math.max(start, at)
        const copyTo = Math.min(end, at + PIECE)
        const srcOff = copyFrom - at
        const dstOff = copyFrom - start
        channels.forEach((data, channel) => {
          const src = piece[channel]
          const srcEnd = Math.min(copyTo - at, src.length)
          if (srcEnd > srcOff) data.set(src.subarray(srcOff, srcEnd), dstOff)
        })
      }
    }
    found.result = { rate: head.rate, channels }
  }
  return found
}

/**
 * Which part of a recording has the seconds `from` to `to`, in whole blocks, as `{ at, count }`. Undefined if it is short or most of it
 * would have to be read for that.
 */
function partOf({ rate, frames, format }, from, to, block) {
  // A short one is stored in one piece.
  if (frames <= PIECE) return
  const at = Math.min(Math.floor((from * rate) / block) * block, frames)
  const end = Math.min(Math.ceil((to * rate) / block) * block, frames)
  // FLAC is decoded from the start on.
  if (end > at && (format === 'flac' ? end : end - at) <= frames / 2) return { at, count: end - at }
}

/**
 * As `getSample`, but of a long recording only what has the seconds `from` to `to`, in whole blocks of `block` frames. Adds how many
 * `frames` the recording has and the first one of the part as `at`. A FLAC record comes with the `part` to decode.
 */
function getSamplePart(samples, key, from, to, block) {
  let found = {}
  samples.get(key).onsuccess = ({ target: { result: head } }) => {
    part = head?.frames && partOf(head, from, to, block)
    found = !part || head.format === 'flac' ? getSample(samples, key) : getSampleRange(samples, key, part.at, part.count)
    frames = head?.frames
  }
  let part, frames
  return {
    get result() {
      const { result } = found
      if (!result || !part) return result
      return result.format === 'flac' ? { ...result, part } : { ...result, frames, at: part.at }
    },
  }
}

async function assemblePiece(sides, frames, chunkFrames, readChunk, start, len) {
  const out = Array.from({ length: sides }, () => new Float32Array(len))
  if (len <= 0) return out
  const end = start + len
  const firstIdx = Math.floor(start / chunkFrames)
  const lastIdx = Math.floor((end - 1) / chunkFrames)
  for (let idx = firstIdx; idx <= lastIdx; idx++) {
    const chunk = await readChunk(idx)
    const chunkStart = idx * chunkFrames
    const chunkLen = Math.min(chunkFrames, Math.max(0, frames - chunkStart))
    if (!chunk || chunk.length !== sides) throw Error('A stretch chunk is missing')
    const copyFrom = Math.max(start, chunkStart)
    const copyTo = Math.min(end, chunkStart + chunkLen)
    const srcOff = copyFrom - chunkStart
    const srcEnd = copyTo - chunkStart
    const dstOff = copyFrom - start
    for (let side = 0; side < sides; side++) {
      out[side].set(chunk[side].subarray(srcOff, srcEnd), dstOff)
    }
  }
  return out
}

const blankHistory = () => ({ revision: 0, links: new Map(), staged: new Map(), versions: [] })

const songKey = (key, song) => (song === FIRST ? key : `${key}:${song}`)
const versionKey = (id, song) => (song === FIRST ? id : `${song}:${id}`)

function usedKeys(history) {
  const used = new Set([...history.links.values(), ...history.staged.values()])
  for (const version of history.versions) {
    for (const key of version.links.values()) used.add(key)
  }
  return used
}

/** Deletes every sample that is not in `used` and that none of the songs `others` has. Cut off recordings stay, except `gone`. */
function collect(projects, samples, others, used, gone) {
  let legacy = false
  projects.get(BACKUP_KEY).onsuccess = ({ target: { result } }) => {
    if (result?.history) for (const key of usedKeys(result.history)) used.add(key)
    // From before versions. What it uses is not known without reading it.
    else if (result) legacy = true
    next()
  }
  function next() {
    if (others.length) {
      const song = others.pop()
      projects.get(songKey(HISTORY_KEY, song)).onsuccess = ({ target: { result } }) => {
        if (result) for (const key of usedKeys(result)) used.add(key)
        // From before versions, and never opened since because it cannot be read. What it uses is unknown.
        else if (song === FIRST) projects.get(PROJECT_KEY).onsuccess = ({ target }) => (legacy ||= !!target.result)
        next()
      }
      return
    }
    const keys = samples.getAllKeys()
    keys.onsuccess = () => {
      for (const key of keys.result) {
        const whole = Array.isArray(key) ? key[0] : key
        if (whole !== gone && String(whole).startsWith(RESCUE_KEY)) continue
        if (!used.has(whole) && !(legacy && typeof whole === 'number')) samples.delete(key)
      }
    }
  }
}

const otherSongs = (list, song) => [...new Set([FIRST, ...list.songs.map(({ id }) => id)])].filter((id) => id !== song)

/** What the list of songs says about a saved one, and its row for the search. `known` is what `json` holds, if that is known. */
function describe(json, projects, id, known) {
  try {
    const saved = known ?? JSON.parse(new TextDecoder().decode(json))
    const { project, samples } = saved
    const search = keepIndex(projects, id, saved)
    let bytes = samples.reduce((sum, { frames, channels }) => sum + (frames * channels * 4 || 0), json.length)
    if (isApart(json)) for (const [, , key, length] of new TextDecoder().decode(json).matchAll(SETTING)) bytes += length - key.length
    return { name: project.name, seconds: search.seconds ?? 0, bytes }
  } catch {
    return { name: 'Untitled', seconds: 0, bytes: json?.length ?? 0 }
  }
}

function renamed(json, name) {
  const saved = JSON.parse(new TextDecoder().decode(json))
  saved.project.name = name
  return new TextEncoder().encode(JSON.stringify(saved))
}

/** Whether nobody would miss a saved project: it has no tracks and no audio. */
function isBlank(json) {
  if (!json) return true
  try {
    const { project, samples } = JSON.parse(new TextDecoder().decode(json))
    return !project.tracks.length && !samples.length
  } catch {
    return false
  }
}

function remove(history, versions, ids, song) {
  for (const id of ids) versions.delete(versionKey(id, song))
  history.versions = history.versions.filter((v) => !ids.includes(v.id))
  if (ids.includes(history.snapshot)) history.snapshot = undefined
}

// The snapshot id stays valid across unchanged autosaves. Naming one pins it in place.
function keep(history, versions, song, json, time, match, name = '') {
  if (!json) return false
  const existing = history.versions.find((v) => v.id === match)
  if (existing) {
    history.snapshot = existing.id
    if (name) existing.name = name
    return existing.id
  }
  const id = history.revision
  history.versions.unshift({ id, time, name, ...summary(json), links: history.links })
  versions.put(json, versionKey(id, song))
  history.snapshot = id
  return id
}

function transaction(db, mode, run) {
  return new Promise((resolve, reject) => {
    // Done only when it is on the disk: otherwise the last seconds would be lost with the power.
    const tx = db.transaction(['project', 'samples', 'versions'], mode, { durability: mode === 'readwrite' ? 'strict' : 'default' })
    const result = run(tx.objectStore('project'), tx.objectStore('samples'), tx.objectStore('versions'), tx)
    tx.oncomplete = () => resolve(result?.result)
    tx.onabort = () => reject(tx.error)
  })
}

/**
 * Does `work`, which writes, and does it again if it came right after a write that found the disk full: the next transaction
 * of Firefox can then only delete.
 */
async function pastFull(work) {
  try {
    return await work()
  } catch (error) {
    if (error?.name !== 'InvalidStateError') throw error
    return work()
  }
}

const leftKey = (song, key = LEFT_KEY) => songKey(key, song)

function readLeft(song) {
  try {
    const text = localStorage.getItem(leftKey(song)) ?? localStorage.getItem(leftKey(song, LEFT_APART_KEY))
    return text && new TextEncoder().encode(text)
  } catch {
    return null
  }
}

function dropLeft(song) {
  dropLeftSteps(song)
  try {
    localStorage.removeItem(leftKey(song))
    localStorage.removeItem(leftKey(song, LEFT_APART_KEY))
  } catch {}
}

const importKey = (song) => (song === FIRST ? IMPORT_KEY : `${IMPORT_KEY}:${song}`)

/** The name of the import that ended with its page, once. */
function takeCutImport(song) {
  try {
    const name = localStorage.getItem(importKey(song))
    localStorage.removeItem(importKey(song))
    return name ?? undefined
  } catch {}
}

/**
 * Opens storage with the song `wanted`, or else the one used last. The optional clock returns milliseconds since the
 * epoch. `dropSounds` and `dropVideos` make room when the disk is full, and resolve to whether they deleted anything: the first
 * what can be made again, the second the files of videos, which the person still has.
 */
export async function openStore(report, now = Date.now, wanted, { flac, dropSounds, dropVideos, askToKeep = async () => navigator.storage?.persist?.() } = {}) {
  let db
  // The open song: its number, last saved JSON and history, and whether this tab may write it.
  let song = FIRST
  let current
  // The song as it was opened, with its settings: another tab may have let go of them when they are asked for.
  let opened
  let history = blankHistory()
  let writable = false
  let unreadable = false
  let last = now()
  let release = () => {}
  const unsaved = new Map()
  // The ids of a recording that could not be stored with the open song, so that the disk has nothing but the copy for a
  // crash. Empty if it has no ids, and only the next page can try again.
  let owed = null
  // Whether that recording is over. One that waits for sound goes on after each piece.
  let owedOver = true
  // Audio of an import that has no song yet: `{ sample, kept }`, where `kept` says that a saved project has stored it.
  const held = new Map()
  // Long recordings that were stored while they were decoded, as `{ key, of }`, where `of` is their song: by their id, or by the key
  // until they have one. They stay staged, whatever is saved meanwhile.
  const takes = new Map()
  const stageTakes = (next) => { for (const [id, { key, of }] of takes) if (of === song) next.staged.set(id, key) }
  // Audio of a file that was just opened and stored, until the player has asked for it. Reading it from the disk takes much longer.
  const fresh = new Map()
  let forgetting
  // The keys of audio that exports still read, each with how many do. It stays, also when no song uses it any more.
  const borrowed = new Map()
  const usedNow = (index) => new Set([...usedKeys(index), ...borrowed.keys()])
  // What the page before did not finish: the name of an import, and the ids of audio that its song lists but that was not stored.
  let cut = { lost: [] }
  let asked = false
  // The steps that the last save took along, or had no room for.
  let taken
  // The samples of the open song that were compressed or cannot be.
  const checked = new Set()
  let converter

  const readList = async () =>
    (await transaction(db, 'readonly', (projects) => projects.get(SONGS_KEY))) ?? { next: FIRST + 1, last: FIRST, songs: [] }

  /** Everything about the open song, to go back to it when opening another one fails. */
  const state = () => ({ song, current, history, writable, unreadable, last, release, owed, waiting: [...unsaved], done: [...checked] })
  function resume(old) {
    ;({ song, current, history, writable, unreadable, last, release, owed } = old)
    unsaved.clear()
    for (const [id, sample] of old.waiting) unsaved.set(id, sample)
    checked.clear()
    for (const key of old.done) checked.add(key)
    converter?.schedule(usedKeys(history))
  }

  /** Does `work`, and again after each thing that gave way if the disk is full: nobody made any of these here. */
  async function squeeze(work) {
    const ways = [dropSounds, dropSteps, dropVideos]
    for (;;) {
      try {
        return await pastFull(work)
      } catch (error) {
        if (error?.name !== 'QuotaExceededError') throw error
        let freed = false
        while (!freed && ways.length) {
          const way = ways.shift()
          freed = await way?.()
          if (freed && way === dropVideos) report('Storage is running low. Removed the videos kept here. After a reload, a song asks for its video file again.')
        }
        if (!freed) throw error
      }
    }
  }

  /** Makes a song the open one, without letting go of the one before. */
  async function load(id) {
    let json, texts, found, done
    const read = () => transaction(db, 'readonly', (projects, samples) => {
      projects.get(songKey(PROJECT_KEY, id)).onsuccess = ({ target }) => (json = target.result)
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
        found = target.result
        texts = getSettings(samples, json, found?.links)
      }
      projects.get(songKey(FLAC_KEY, id)).onsuccess = ({ target }) => (done = target.result)
    })
    await read()
    let { mine, release: free } = await claimSong(id)
    if (!mine) {
      free = await claimReading(id)
      // Until then the other tab could delete what was read before.
      await read().catch((error) => { free(); throw error })
    }
    song = id
    current = json
    opened = { json, whole: join(json, texts) }
    history = found ?? blankHistory()
    writable = mine
    unreadable = false
    release = free
    owed = null
    unsaved.clear()
    fresh.clear()
    checked.clear()
    for (const key of Array.isArray(done) ? done : []) checked.add(key)
    if (!mine) report(wording('This song is already open in another tab. Changes made in this one are not saved.', 'This song is already open. Changes made here are not saved.'))
    // The original store used numeric ids directly. Leave its PCM in place and do
    // not collect anything if we cannot tell which files the old project needs.
    if (!found && current) {
      try {
        const ids = savedAudioIds(current)
        if (!ids) throw Error('Invalid sample list')
        for (const id of ids) history.links.set(id, id)
        summary(current)
      } catch {
        unreadable = true
        writable = false
      }
    }
    last = now()
    // What the last page left goes first, because it may need audio that was only staged. Without locks, another tab may
    // have saved something newer.
    const left = writable && navigator.locks && readLeft(id)
    cut = { name: writable && navigator.locks ? takeCutImport(id) : undefined, lost: [] }
    if (left) {
      const known = (current && savedSampleIds(current)) ?? new Set()
      // Not the moment to ask for lasting storage.
      const before = asked
      asked = true
      await save(left, undefined, leftSteps(id, left))
      asked = before
      if (current === left) cut.lost = [...savedSampleIds(left)].filter((id) => !known.has(id) && !history.links.has(id))
    }
    // With an exclusive lock we can reclaim unfinished imports. Otherwise another
    // writer may still need them, so wait for an actual edit to check the revision.
    const staged = history.staged.size
    history.staged.clear()
    const needsOpeningSave = staged || (current && !history.snapshot) || expiredVersions(history.versions, last).length
    if (writable && needsOpeningSave && (!staged || navigator.locks)) await checkpoint('')
    converter?.schedule(usedKeys(history))
  }

  /** Makes a new song the open one. It is not in the list until something is saved in it. */
  async function loadBlank() {
    let id = 0
    await squeeze(() => transaction(db, 'readwrite', (projects) => {
      projects.get(SONGS_KEY).onsuccess = ({ target }) => {
        const list = target.result ?? { next: FIRST + 1, last: FIRST, songs: [] }
        id = list.next++
        // One that could never be saved is not in the list yet.
        if (current && !list.songs.some((x) => x.id === song)) {
          list.songs.push({ id: song, changed: now(), ...describe(current, projects, song) })
        }
        projects.put(list, SONGS_KEY)
      }
    }))
    await load(id)
  }

  // A transaction sees either the entire change or none of it. Check the revision
  // under the write lock too, for browsers without Web Locks and stale tabs.
  const commit = (change, json, saved) => squeeze(() => commitOnce(change, json, saved))

  // A long sound whose pieces are being written. Nothing links to them before the last one is there.
  let making
  async function commitOnce(change, json = current, saved) {
    let next, result, failure
    try {
      await transaction(db, 'readwrite', (projects, samples, versions, tx) => {
        const index = projects.get(songKey(HISTORY_KEY, song))
        projects.get(SONGS_KEY).onsuccess = ({ target }) => {
          try {
            if ((index.result?.revision ?? 0) !== history.revision) {
              writable = false
              throw Error('Another window changed this project. Reload before saving.')
            }
            const before = index.result && usedKeys(index.result)
            next = index.result ?? structuredClone(history)
            // Staging belongs to the importing page, never to a subsequent session.
            next.staged = new Map(history.staged)
            next.revision++
            result = change(next, versions, projects, samples)
            stageTakes(next)
            if (next.recorded) {
              const live = usedKeys(next)
              for (const key of next.recorded.keys()) if (!live.has(key)) next.recorded.delete(key)
            }
            projects.put(next, songKey(HISTORY_KEY, song))
            const list = target.result ?? { next: FIRST + 1, last: FIRST, songs: [] }
            const old = list.songs.find(({ id }) => id === song)
            const changed = json === current && old ? old.changed : now()
            if (json !== current || !old) {
              list.songs = [...list.songs.filter((x) => x !== old), { id: song, changed, ...placeOf(old), ...describe(json, projects, song, saved) }]
            }
            list.last = song
            projects.put(list, SONGS_KEY)
            const used = usedNow(next)
            if (making) used.add(making)
            if (!before || [...before].some((key) => !used.has(key))) collect(projects, samples, otherSongs(list, song), used)
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
      })
    } catch (error) {
      throw failure ?? error
    }
    history = next
    // One may have got its id meanwhile.
    stageTakes(history)
    return result
  }

  // Space from an aborted transaction is not reclaimed. Commit each eviction
  // separately before retrying, always keeping the current audio and restore target.
  const write = (change, target, json, saved) => insist(() => commit(change, json, saved), target)

  async function insist(work, target) {
    for (;;) {
      try {
        return await work()
      } catch (error) {
        if (error?.name !== 'QuotaExceededError') throw error
        const oldest = history.versions.findLast((v) => !v.name && v.id !== target)
        if (!oldest) throw error
        await commit((next, versions) => remove(next, versions, [oldest.id], song))
        report('Storage is running low. Removed the oldest unnamed project version.')
      }
    }
  }

  /** Deletes the undo steps of all songs. False if there were none. */
  async function dropSteps() {
    let had = false
    await transaction(db, 'readwrite', (projects) => {
      projects.getAllKeys().onsuccess = ({ target }) => {
        for (const key of target.result) {
          if (key !== STEPS_KEY && !String(key).startsWith(`${STEPS_KEY}:`)) continue
          had = true
          projects.delete(key)
        }
      }
    })
    return had
  }

  // Undo can take us back to the previous checkpoint, even after several
  // autosaves. Compare both the bytes and the recordings behind the sample ids.
  async function matchingSnapshot() {
    if (!current || history.snapshot) return history.snapshot
    const latest = history.versions.find((v) => !v.variant)
    if (!latest || latest.links.size !== history.links.size) return
    for (const [id, key] of history.links) if (latest.links.get(id) !== key) return
    if (sameBytes(await readVersion(latest.id), current)) return latest.id
  }

  async function checkpoint(name) {
    const time = now()
    try {
      const match = await matchingSnapshot()
      const id = await write((next, versions) => {
        remove(next, versions, expiredVersions(next.versions, time), song)
        return keep(next, versions, song, current, time, match, name)
      })
      last = time
      return id
    } catch (error) {
      report(`Could not keep a project version: ${explain(error)}.`, error)
      return false
    }
  }
  try {
    db = await openDatabase()
    db.onversionchange = () => db.close()
    const list = await readList()
    // A new song may be only in what its page left.
    const known = (id) => list.songs.some((x) => x.id === id) || (id && readLeft(id))
    await load([wanted, list.last, list.songs[0]?.id].find(known) ?? FIRST)
  } catch (error) {
    db = null
    writable = false
    report(`This project cannot be saved here: ${explain(error)}. It will be lost when you close Bloodline.`, error)
  }

  // The host can call putSample and saveProject without awaiting them.
  // Keep their order even when a write needs a second transaction to recover space.
  let jobs = Promise.resolve()
  function enqueue(job) {
    const result = jobs.then(job)
    jobs = result.catch(() => {})
    return result
  }

  /** A sample as it is stored. Only for work that has its turn in the queue. */
  function findSample(id, version) {
    if (version === undefined && unsaved.has(id)) return unsaved.get(id)
    const key = version === undefined
      ? history?.staged.get(id) ?? history?.links.get(id)
      : history?.versions.find((v) => v.id === version)?.links.get(id)
    if (key === undefined) return
    return transaction(db, 'readonly', (_, samples) => getSample(samples, key))
  }

  function decoded(record) {
    if (!record || record.format !== 'flac') return record
    if (!flac) throw Error('Cannot read FLAC audio without a FLAC decoder')
    return flac.decode(record)
  }
  // The piece of a FLAC file that was read last. It goes when nothing has been read for a while.
  const lastPiece = {}
  let forgetPiece = 0

  /** Frames of a stored sample, read with as little of the rest as its format allows. `find()` gives its key when the queue gets to it, or the sample itself. */
  async function rangeOf(find, from, count) {
    const record = await enqueue(() => {
      const { key, waiting } = find()
      if (key === undefined) return waiting && sliceSample(waiting, from, count)
      return transaction(db, 'readonly', (_, samples) => getSampleRange(samples, key, from, count, lastPiece))
    })
    if (record?.format !== 'flac') return record
    if (lastPiece.piece) {
      clearTimeout(forgetPiece)
      forgetPiece = setTimeout(() => { lastPiece.name = lastPiece.piece = undefined }, PIECE_KEPT_MS)
      forgetPiece.unref?.()
    }
    const sound = await decoded(record)
    return sliceSample(sound, record.part ? Math.max(0, from) - record.part.at : from, count)
  }

  /** What `sampleInfo` says of a stored sample. `ranged` means that a FLAC file need not be read whole for a part of it. */
  async function infoOf(key) {
    const head = await transaction(db, 'readonly', (_, samples) => samples.get(key))
    const info = sampleInfoOf(head)
    return info ? { ...info, key, ...(info.format && flacPart(head, 0, 1) && { ranged: true }) } : undefined
  }

  const audioKey = ({ revision }, id, of = song) => (of === FIRST ? `audio:${revision}:${id}` : `audio:${of}:${revision}:${id}`)
  function stage(next, samples, id, sample) {
    const key = audioKey(next, id)
    putSample(samples, key, sample)
    next.staged.set(id, key)
    // Beside the audio, because the saved song has no place for it: when its file says it was recorded, in seconds.
    if (sample.recorded >= 0) (next.recorded ??= new Map()).set(key, sample.recorded)
    return key
  }

  /** Lets go of the song from before the update, once what was just saved can be read back with all its audio. */
  async function dropBackup() {
    const kept = await transaction(db, 'readonly', (projects) => projects.get(BACKUP_KEY))
    if (!kept) return
    let saved, index, keys
    await transaction(db, 'readonly', (projects, samples) => {
      projects.get(PROJECT_KEY).onsuccess = ({ target }) => (saved = target.result)
      projects.get(HISTORY_KEY).onsuccess = ({ target }) => (index = target.result)
      samples.getAllKeys().onsuccess = ({ target }) => (keys = new Set(target.result))
    })
    // Every sample had its audio before, unless it was already lost then.
    const old = kept.history ?? { links: new Map([...(savedSampleIds(kept.json) ?? [])].map((id) => [id, id])) }
    const lost = (id) => old.links.has(id) && !keys.has(old.links.get(id))
    const whole = [...savedSampleIds(saved), ...settingsOf(saved)].every((id) => keys.has(index.links.get(id)) || lost(id))
    if (!whole || !sameBytes(saved, current)) return
    await transaction(db, 'readwrite', (projects, samples) => {
      projects.delete(BACKUP_KEY)
      projects.get(SONGS_KEY).onsuccess = ({ target }) =>
        collect(projects, samples, otherSongs(target.result, FIRST), usedNow(index))
    })
  }

  function prunedChecked(add) {
    const live = usedKeys(history)
    const next = new Set()
    for (const k of checked) if (live.has(k)) next.add(k)
    if (add !== undefined && live.has(add)) next.add(add)
    return next
  }

  // Background FLAC conversion: replaces a live raw entry only after bit-for-bit verification.
  converter = flac && startFlacConversion({
    flac,
    checked,
    isLive: (key) => !String(key).startsWith('setting:') && usedKeys(history).has(key),
    canWrite: () => writable && !!db,
    readRaw: (key) => transaction(db, 'readonly', (_, samples) => getSample(samples, key, true)),
    long: {
      step: FLAC_PIECE,
      async head(key) {
        const head = await readSample(key)
        return head?.frames > PACK_IN_PIECES && !head.format ? head : undefined
      },
      read: (key, at) => readSample([key, at]),
      write: (key, at, data) => enqueue(() => {
        if (!writable || !usedKeys(history).has(key)) throw Error('The recording is gone')
        return transaction(db, 'readwrite', (_, samples) => { samples.put(data, [key, 'flac', at]) })
      }),
      // What a closed page leaves is overwritten when the recording is packed again, or goes with it.
      drop: (key) => enqueue(() => {
        if (!writable || !usedKeys(history).has(key)) return
        return transaction(db, 'readwrite', (_, samples) => {
          samples.get(key).onsuccess = ({ target: { result: head } }) => {
            if (!head || head.format) return
            for (let at = FLAC_PIECE; at < head.frames * head.count * 4; at += FLAC_PIECE) samples.delete([key, 'flac', at])
          }
        })
      }).catch(() => {}),
    },
    async swapToFlac(key, encoded) {
      try {
        await enqueue(async () => {
          if (!writable || !db || !usedKeys(history).has(key)) return
          let swapped = false
          const nextChecked = prunedChecked(key)
          await transaction(db, 'readwrite', (projects, samples, _, tx) => {
            const index = projects.get(songKey(HISTORY_KEY, song))
            index.onsuccess = () => {
              if ((index.result?.revision ?? 0) !== history.revision) {
                writable = false
                tx.abort()
                return
              }
              const current = samples.get(key)
              current.onsuccess = () => {
                const head = current.result
                if (!head || head.format === 'flac') return
                putFlac(samples, key, encoded, head, () => {
                  projects.put([...nextChecked], songKey(FLAC_KEY, song))
                  weighed.delete(key)
                  swapped = true
                })
              }
            }
          })
          if (swapped) {
            checked.clear()
            for (const k of nextChecked) checked.add(k)
          }
        })
      } catch {
        // Aborted or out of quota during swap: the transaction rolled back, leaving raw audio intact.
      }
    },
    async markChecked(key) {
      checked.add(key)
      try {
        await enqueue(async () => {
          if (!writable || !db) return
          const nextChecked = prunedChecked(key)
          await transaction(db, 'readwrite', (projects, _, __, tx) => {
            const index = projects.get(songKey(HISTORY_KEY, song))
            index.onsuccess = () => {
              if ((index.result?.revision ?? 0) !== history.revision) {
                writable = false
                tx.abort()
                return
              }
              projects.put([...nextChecked], songKey(FLAC_KEY, song))
            }
          })
          checked.clear()
          for (const k of nextChecked) checked.add(k)
        })
      } catch {
        // Best-effort cache; raw audio stays untouched.
      }
    },
  })
  converter?.schedule(usedKeys(history))

  /** `texts` has the settings that the song has only the keys of, unless they are stored. `steps` as for `saveProject`. */
  async function save(json, texts, steps) {
    if (!writable) return false
    const ask = !asked && !isBlank(json)
    if (ask) askToKeep().catch((error) => console.warn('Storage may be cleared by the browser', error))
    asked ||= ask
    try {
      const saved = JSON.parse(new TextDecoder().decode(json))
      const listed = audioIds(saved)
      if (!listed) throw Error('Invalid sample list')
      const changed = !sameBytes(current, json)
      const first = !current
      let arrived = []
      // How many files that are only in memory found no room. The song and everything else in it are still saved.
      let left = 0
      if (changed || history.staged.size || unsaved.size) {
        let room = true
        const change = (next, versions, projects, samples) => {
          const links = new Map()
          const stagedKeys = []
          arrived = []
          for (const id of listed) {
            const waiting = held.get(id)
            let key
            if (!left && unsaved.has(id)) stagedKeys.push(stage(next, samples, id, unsaved.get(id)))
            else if (waiting && !(waiting.kept && next.links.has(id))) {
              key = audioKey(next, id)
              arrived.push([key, waiting])
              if (waiting.sample.recorded >= 0) (next.recorded ??= new Map()).set(key, waiting.sample.recorded)
            }
            key ??= next.staged.get(id) ?? next.links.get(id)
            if (key !== undefined) links.set(id, key)
            if (next.staged.has(id)) next.snapshot = undefined
          }
          for (const key of settingsOf(json)) {
            let link = next.links.get(key)
            if (link === undefined) {
              const text = texts?.get(key)
              if (!text?.length) throw Error('the settings of a plugin are missing')
              link = `setting:${song}:${next.revision}:${key}`
              samples.put(text, link)
            }
            links.set(key, link)
          }
          next.links = links
          next.staged.clear()
          if (changed) next.snapshot = undefined
          projects.put(json, songKey(PROJECT_KEY, song))
          // In one go with the song, because steps of the song before are of no use to this one, nor the other way round.
          if (steps?.length && room) projects.put({ seal: sealOf(json, steps), json: steps, links }, songKey(STEPS_KEY, song))
          else if (steps) projects.delete(songKey(STEPS_KEY, song))
          // One after another, so that the browser copies only one at a time.
          const put = (n) => { if (n < arrived.length) putSample(samples, arrived[n][0], arrived[n][1].sample, () => put(n + 1)) }
          put(0)
          return stagedKeys.concat(arrived.map(([key]) => key))
        }
        const withoutSteps = () => write(change, undefined, json, saved).catch((error) => {
          if (error?.name !== 'QuotaExceededError' || !unsaved.size) throw error
          left = unsaved.size
          // Without the error, which opens a dialog: that came when the file did not fit, and must not cover the next recording.
          report(`${left === 1 ? 'An audio file' : `${left} audio files`} could not be saved with the song: ${explain(error)}. Keep this window open, or export your mix.`)
          return write(change, undefined, json, saved)
        })
        // They are worth less than anything else: without room for them, the song is saved alone.
        const added = steps?.length
          ? await pastFull(() => commitOnce(change, json, saved)).catch((error) => {
              if (error?.name !== 'QuotaExceededError') throw error
              room = false
              return withoutSteps()
            })
          : await withoutSteps()
        taken = steps
        current = json
        if (!left) unsaved.clear()
        for (const [, waiting] of arrived) waiting.kept = true
        if (added.length) converter?.schedule(added)
        if (changed && !left && song === FIRST) await dropBackup().catch((error) => console.warn('The copy from before the update stays', error))
      }
      if (owed && !owes()) {
        if (owedOver) await dropRescue()
        owed = null
      }
      dropLeft(song)
      // Saving the live project must still succeed if there is no room for a copy.
      if (first) last = now()
      if (!left && now() - last >= INTERVAL && !history.snapshot) await checkpoint('')
      return !left
    } catch (error) {
      report(`Your last changes could not be saved: ${explain(error)}. Keep this window open, or export your mix.`, error)
      return false
    }
  }

  /** Stores the undo steps of a song that is already stored as `json`, and was not saved again with them. */
  async function keepSteps(json, steps) {
    if (!writable || !sameBytes(current, json)) return
    try {
      const seal = steps.length ? sealOf(json, steps) : undefined
      await transaction(db, 'readwrite', (projects) => {
        projects.get(songKey(HISTORY_KEY, song)).onsuccess = ({ target }) => {
          // Another tab has the song now.
          if ((target.result?.revision ?? 0) !== history.revision) return
          if (seal) projects.put({ seal, json: steps, links: history.links }, songKey(STEPS_KEY, song))
          else projects.delete(songKey(STEPS_KEY, song))
        }
      })
    } catch (error) {
      console.warn('The undo steps were not kept', error)
    }
  }

  /**
   * Whether kept steps belong to the song stored as `json` with `links`. Other audio can lie behind the same ids of the same
   * text. A link that is gone is no fault: the steps end where its audio is needed.
   */
  function stepsFit(kept, json, links) {
    try {
      for (const [id, key] of links) if (kept.links.get(id) !== key) return false
      return kept.seal === sealOf(json, kept.json)
    } catch {
      return false
    }
  }

  async function readSteps() {
    if (!writable || !current) return
    if (brokeOver(song)) return void (await transaction(db, 'readwrite', (projects) => projects.delete(songKey(STEPS_KEY, song))))
    let kept, keys
    await transaction(db, 'readonly', (projects, samples) => {
      projects.get(songKey(STEPS_KEY, song)).onsuccess = ({ target }) => (kept = target.result)
      samples.getAllKeys().onsuccess = ({ target }) => (keys = new Set(target.result))
    })
    if (!kept || !stepsFit(kept, current, history.links)) return
    // What was made again just now is only staged.
    const there = [...new Map([...history.links, ...history.staged])].filter(([id, key]) => Number.isInteger(id) && keys.has(key)).map(([id]) => id)
    return { json: kept.json, there: Uint32Array.from(there) }
  }

  // While another project takes the place of this one, a closing page must not put this one back.
  let swaps = 0
  // The keys of the settings in each song that waits to be saved.
  const waiting = []
  /** Whether settings are in the database and stay there: a save that waits lets go of those it does not have. */
  const isStored = (key) => !swaps && history.links.has(key) && waiting.every((keys) => keys.has(key))
  // Counts the replacements. Audio that arrives during one still belongs to the project before, and waits here for `keepLate`.
  let turn = 0
  const arriving = new Map()
  function swap(job) {
    swaps++
    return enqueue(async () => {
      const done = await job()
      if (done !== false) turn++
      return done
    }).finally(() => { swaps-- })
  }

  // The version that has the song from before the last restore.
  let left
  // Save the outgoing project, then replace the bytes and links together.
  async function restore(id, variant = false) {
    if (!writable) return false
    try {
      const target = history.versions.find((v) => v.id === id)
      if (!target || !!target.variant !== variant) return false
      const json = await readVersion(id)
      if (!json) return false
      const time = now()
      const match = variant ? undefined : await matchingSnapshot()
      const replace = (next, versions, projects) => {
        // Exchange the open text and its audio links with one named version in the same transaction.
        if (variant) {
          keep(next, versions, song, current, time, undefined, next.activeVariant)
          next.versions[0].variant = true
          next.activeVariant = target.name
          remove(next, versions, [id], song)
        } else left = keep(next, versions, song, current, time, match)
        next.staged.clear()
        next.links = target.links
        next.snapshot = variant ? undefined : id
        projects.put(json, songKey(PROJECT_KEY, song))
      }
      if (variant) await commit(replace, json)
      else await write(replace, id, json)
      current = json
      dropLeft(song)
      // The version that took the place of the song does not have the recording.
      if (owes()) owed = []
      unsaved.clear()
      fresh.clear()
      last = time
      converter?.schedule(history.links.values())
      return true
    } catch (error) {
      report(`Could not replace the saved project: ${explain(error)}.`, error)
      return false
    }
  }

  /** Opens another song with `enter`. If that fails, the one before stays open. */
  async function change(enter) {
    const before = state()
    try {
      await enter()
    } catch (error) {
      if (release !== before.release) release()
      resume(before)
      throw error
    }
    if (release !== before.release) before.release()
  }

  /** Only reuse an empty workspace. A restored song keeps its place even without tracks or audio. */
  async function startSong() {
    if (writable && !history.restored && isBlank(current) && !history.versions.length && !history.staged.size && !unsaved.size) return
    await loadBlank()
  }

  /** Large audio takes seconds, and people go on working meanwhile: that stays in the song before, or in a version of this one. */
  async function keepLate(from, before, late) {
    if (!late || isBlank(late) || (before && sameBytes(late, await wholeOf(from, before)))) return
    // Its audio, with recordings that were made meanwhile.
    const linkLate = (next, samples, old) => {
      const links = new Map()
      for (const id of savedAudioIds(late) ?? []) {
        const sample = arriving.get(id)
        const key = sample ? sample.key ?? audioKey(next, id, from) : old(id)
        if (sample && !sample.key) putSample(samples, key, sample)
        if (key !== undefined) links.set(id, key)
      }
      return links
    }
    if (from === song) {
      return write((next, versions, projects, samples) => {
        keep(next, versions, song, late, now())
        // The song was empty before, so it has no other audio.
        next.versions[0].links = linkLate(next, samples, () => undefined)
        next.snapshot = undefined
      }, undefined, current)
    }
    await squeeze(() => transaction(db, 'readwrite', (projects, samples) => {
      projects.put(late, songKey(PROJECT_KEY, from))
      projects.get(songKey(HISTORY_KEY, from)).onsuccess = ({ target }) => {
        const next = target.result
        if (!next) return
        next.revision++
        next.links = linkLate(next, samples, (id) => next.staged.get(id) ?? next.links.get(id))
        next.staged.clear()
        next.snapshot = undefined
        projects.put(next, songKey(HISTORY_KEY, from))
      }
      projects.get(SONGS_KEY).onsuccess = ({ target }) => {
        const row = target.result?.songs.find((x) => x.id === from)
        if (!row) return
        Object.assign(row, { changed: now(), ...describe(late, projects, from) })
        projects.put(target.result, SONGS_KEY)
      }
    }))
  }

  /** Changes a song that is not open here, in one transaction, after `prepare`. False if another tab has it open. */
  async function changeOther(id, work, prepare = () => {}) {
    const { mine, release: free } = await claimSong(id)
    if (!mine) return false
    try {
      await alone(id, async () => {
        await prepare()
        await squeeze(() => transaction(db, 'readwrite', (projects, samples, versions) => {
          projects.get(SONGS_KEY).onsuccess = ({ target }) => {
            const list = target.result
            const row = list?.songs.find((x) => x.id === id)
            if (row) work(row, list, projects, samples, versions)
          }
        }))
      })
      return true
    } catch (error) {
      if (error.message === IN_USE) return false
      throw error
    } finally {
      free()
    }
  }

  // The size of each sound with a head of its own, and whether all its pieces are there. Reading it once is enough, because
  // a stored sound only ever changes when it is compressed.
  const weighed = new Map()
  const readSample = (key) => transaction(db, 'readonly', (_, samples) => samples.get(key))

  /** The size of every sound in the database, `{ bytes, whole }` by the key that a song knows. Reads one value at a time. */
  async function weigh() {
    const keys = await transaction(db, 'readonly', (_, samples) => samples.getAllKeys())
    const parts = new Map()
    for (const key of keys) {
      const whole = Array.isArray(key) ? key[0] : key
      if (!parts.has(whole)) parts.set(whole, [])
      if (Array.isArray(key)) parts.get(whole).push(key)
    }
    const heads = new Set(keys.filter((key) => !Array.isArray(key)))
    const sizes = new Map()
    for (const [key, pieces] of parts) {
      let size = weighed.get(key)
      if (!size) {
        const head = heads.has(key) ? await readSample(key) : undefined
        size = { bytes: bytesOf(head), whole: !!head, look: head?.rate ? Object.values({ ...sampleInfoOf(head), format: '' }).join() : undefined }
        const flac = head?.format === 'flac'
        // Beside one that is just being compressed lie pieces of both kinds.
        const own = head && !flac ? pieces.filter((piece) => piece.length === 2) : pieces
        // Both kinds of long sounds lie in pieces of a known size.
        const [length, step, unit] = String(key).startsWith(RESCUE_KEY) ? [0] : flac ? [head.bytes ?? 0, head.piece, 1] : [head?.frames ?? 0, PIECE, 4 * head?.count]
        if (length) {
          for (const piece of own) size.bytes += Math.max(0, Math.min(step, length - piece.at(-1))) * unit
          size.whole = own.length === Math.ceil(length / step)
        } else for (const piece of pieces) size.bytes += bytesOf(await readSample(piece))
        // One that is being recorded still grows.
        if (size.whole && !String(key).startsWith(RESCUE_KEY)) weighed.set(key, size)
      }
      sizes.set(key, size)
    }
    return sizes
  }

  // What `readAudio` said about versions, which never change.
  const versionAudio = new Map()
  async function audioOfVersions(id, history) {
    const all = new Map()
    for (const version of history.versions) {
      const key = versionKey(version.id, id)
      if (!versionAudio.has(key)) versionAudio.set(key, readAudio(await transaction(db, 'readonly', (_, samples, versions) => versions.get(key))))
      all.set(version.id, versionAudio.get(key))
    }
    return all
  }

  const readProject = (key) => transaction(db, 'readonly', (projects) => projects.get(key))

  /** The recordings of a song that could be the same: groups of keys whose sounds are equally long and were recorded at the same time. */
  const alikeIn = (history, sizes) => alike(usedKeys(history), (key) => sizes.get(key)?.whole && sizes.get(key).look && `${sizes.get(key).look},${history.recorded?.get(key) ?? ''}`)

  /** A sum of all the frames of a stored sound. Only one piece of an uncompressed one is in memory. */
  async function sumOf(key) {
    const head = await readSample(key)
    let sum = ''
    const add = async (channels) => { for (const data of channels) sum += new Uint8Array(await crypto.subtle.digest('SHA-256', data)).join() }
    if (head.frames && head.format !== 'flac') {
      for (let at = 0; at < head.frames; at += PIECE) await add(await readSample([key, at]))
    } else {
      const { rate, channels } = await decoded(await transaction(db, 'readonly', (_, samples) => getSample(samples, key)))
      for (let at = 0; at < channels[0].length; at += PIECE) await add(sliceSample({ rate, channels }, at, PIECE).channels)
    }
    return sum
  }

  /** For each stored sound of a song that is there twice, the one that can take its place: the smaller of the two. */
  async function doublesOf(history, sizes) {
    const instead = new Map()
    for (const group of alikeIn(history, sizes)) {
      const kept = new Map()
      for (const key of group.sort((a, b) => sizes.get(a).bytes - sizes.get(b).bytes)) {
        const sum = await sumOf(key)
        if (kept.has(sum)) instead.set(key, kept.get(sum))
        else kept.set(sum, key)
      }
    }
    return instead
  }

  /** Deletes the versions without a name, or the stretched audio that can be made again, or joins doubles, of any song. See `makeRoom` below. */
  async function clear(id, what) {
    const own = id === song
    if (own && !writable) throw Error(IN_USE)
    // Only locks tell whether another tab has a song.
    if (!navigator.locks) throw Error('Other open songs may need these files, so nothing was deleted.')
    if (!own && readLeft(id)) throw Error('This song was not closed properly. Open it once, and try again.')
    let old
    let drop
    // By version, the ids of audio that can go; that of the song itself is under `undefined`.
    const spare = new Map()
    async function prepare() {
      old = own ? history : await readProject(songKey(HISTORY_KEY, id))
      if (!old) throw Error('This song was saved by an old Bloodline. Open it once, and try again.')
      if (what === 'versions') {
        const ids = old.versions.filter((v) => !v.name && !v.variant).map((v) => v.id)
        if (ids.length) drop = (next, versions) => remove(next, versions, ids, id)
        return
      }
      const sizes = await weigh()
      if (what === 'doubles') {
        const instead = await doublesOf(old, sizes)
        if (!instead.size) return
        const joined = (links) => new Map([...links].map(([x, key]) => [x, instead.get(key) ?? key]))
        drop = (next, versions, projects) => {
          for (const one of [next, ...next.versions]) one.links = joined(one.links)
          next.staged = joined(next.staged)
          // Undo steps fit the song only with the same links.
          const place = songKey(STEPS_KEY, id)
          projects.get(place).onsuccess = ({ target: { result } }) => { if (result) projects.put({ ...result, links: joined(result.links) }, place) }
        }
        return
      }
      const whole = (key) => !!sizes.get(key)?.whole
      // What the open song plays would only be made again at once.
      const playing = new Set(own ? [...old.links.values(), ...old.staged.values()] : [])
      for (const [version, audio] of await audioOfVersions(id, old)) {
        const { links, variant } = old.versions.find((v) => v.id === version)
        // People switch to a variant while they listen.
        if (variant) continue
        spare.set(version, remakeable(links, audio, whole).filter((x) => !playing.has(links.get(x))))
      }
      if (!own) spare.set(undefined, remakeable(old.links, readAudio(await readProject(songKey(PROJECT_KEY, id))), whole))
      if (![...spare.values()].some((ids) => ids.length)) return
      // Copies, because a version and the song may have the same map.
      const without = (links, ids = []) => new Map([...links].filter(([x]) => !ids.includes(x)))
      drop = (next) => {
        next.links = without(next.links, spare.get(undefined))
        for (const v of next.versions) v.links = without(v.links, spare.get(v.id))
      }
    }
    if (own) {
      return alone(id, async () => {
        await prepare()
        if (drop) await commit(drop)
      })
    }
    const done = await changeOther(id, (row, list, projects, samples, versions) => {
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
        const next = target.result
        if (!drop || next?.revision !== old.revision) return
        drop(next, versions, projects)
        next.revision++
        projects.put(next, songKey(HISTORY_KEY, id))
        collect(projects, samples, otherSongs(list, id), usedNow(next))
      }
    }, prepare)
    if (!done) throw Error(IN_USE)
  }

  /** Samples as they come out of `getSample`, without those that are not there or cannot be read. */
  async function readable(reads) {
    const samples = new Map()
    for (const [id, { result }] of reads) {
      const sample = result?.format === 'flac' ? await flac?.decode(result).catch(() => undefined) : result
      if (sample) samples.set(id, sample)
    }
    return samples
  }

  /** The versions of any song, as `versionsOf` gives them. */
  async function readVersions(id) {
    let history
    const found = []
    await transaction(db, 'readonly', (projects, samples, versions) => {
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
        history = target.result
        for (const { id: version, time, name, links, variant } of history?.versions ?? []) {
          // A backup has it as a song of its own.
          if (variant) continue
          versions.get(versionKey(version, id)).onsuccess = ({ target }) => found.push({ time, name, links, stored: target.result, texts: getSettings(samples, target.result, links) })
        }
      }
    })
    const known = new Set(history?.links.values())
    return found.flatMap(({ time, name, links, stored, texts }) => {
      try {
        const json = join(stored, texts)
        let bytes = json.length
        const used = new Map()
        for (const { id: sample, frames, channels } of JSON.parse(new TextDecoder().decode(json)).samples) {
          const key = links.get(sample)
          if (key === undefined) continue
          used.set(sample, key)
          if (!known.has(key)) bytes += frames * channels * 4 || 0
          known.add(key)
        }
        return [{ time, name, json, links: used, bytes }]
      } catch (error) {
        console.warn('A version cannot be read', error)
        return [{ time, name, links: new Map(), bytes: 0 }]
      }
    })
  }

  function readVersion(id) {
    if (!history?.versions.some((v) => v.id === id)) return
    return transaction(db, 'readonly', (_, samples, versions) => versions.get(versionKey(id, song)))
  }

  /** A song with its settings. `read(done, projects, versions)` calls `done(json, links)` with it as it is stored. */
  async function readWhole(read) {
    let json, texts
    await transaction(db, 'readonly', (projects, samples, versions) => {
      const done = (found, links) => {
        json = found
        texts = getSettings(samples, found, links)
      }
      read(done, projects, versions)
    })
    return join(json, texts)
  }

  /** `json`, as it is stored for the song `id`, with its settings. */
  function wholeOf(id, json) {
    if (!settingsOf(json).size) return json
    return readWhole((done, projects) => {
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => done(json, target.result?.links)
    })
  }

  // Each song has its own, because another tab may be recording into another one.
  const rescueKey = () => songKey(RESCUE_KEY, song)
  // The recording under way. Each write stands alone, because the project does not know about it yet.
  let keeping = false
  const owes = () => !!owed && (!owed.length || owed.some((id) => unsaved.has(id) || history.staged.has(id)))
  async function keepPieces(pieces) {
    if (!writable || !keeping) return
    try {
      await squeeze(() => transaction(db, 'readwrite', (_, samples) => { for (const [value, key] of pieces) samples.put(value, key) }))
    } catch (error) {
      keeping = false
      report(`The recording goes on, but a crash would lose it: ${explain(error)}.`, error)
    }
  }

  /** Forgets the recording, or only its sound before the frame `before`. */
  function dropRescue(before) {
    if (owes()) return
    if (before === undefined) {
      keeping = false
      owed = null
    }
    if (!writable) return
    const mine = rescueKey()
    return transaction(db, 'readwrite', (_, samples) => {
      const keys = samples.getAllKeys()
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (before === undefined ? key === mine || key[0] === mine : key[0] === mine && key[1] < before) samples.delete(key)
        }
      }
    }).catch((error) => console.warn('An old recording was not cleared.', error))
  }

  // Pieces of sound have the key `[RESCUE_KEY, frame, channel]`. Without the channel, they hold all of them: an older page
  // kept them so.
  let found = { pieces: [] }
  const framesOf = ({ key, value }) => (key.length === 2 ? value[0] : value).length

  async function readRescue() {
    if (!writable) return
    let info
    const mine = rescueKey()
    const pieces = []
    const played = []
    const marks = []
    await transaction(db, 'readonly', (_, samples) => {
      samples.get(mine).onsuccess = ({ target }) => (info = target.result)
      const keys = samples.getAllKeys()
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (!Array.isArray(key) || key[0] !== mine) continue
          if (key[1] === 'notes') samples.get(key).onsuccess = ({ target }) => played.push([key[2], target.result])
          else if (key[1] === 'gaps') samples.get(key).onsuccess = ({ target }) => marks.push(...target.result)
          else pieces.push(key)
        }
      }
    })
    if (!info) return
    const notes = played.sort((a, b) => a[0] - b[0]).map(([, part]) => part)
    if (!pieces.length) return notes.length ? { ...info, notes } : undefined
    pieces.sort((a, b) => a[1] - b[1])
    let last
    await transaction(db, 'readonly', (_, samples) => {
      const key = pieces.at(-1)
      samples.get(key).onsuccess = ({ target }) => (last = { key, value: target.result })
    })
    const from = pieces[0][1]
    const end = last.key[1] + framesOf(last)
    found = { pieces, from, end }
    const channels = last.key.length === 2 ? last.value.length : 1 + Math.max(...pieces.map((key) => key[2]))
    const gaps = marks.flatMap(({ at, frames }) => {
      const start = Math.max(at, from)
      const count = Math.min(at + frames, end) - start
      return count > 0 ? [{ at: start - from, frames: count }] : []
    })
    return { ...info, from, end, channels, notes, ...(gaps.length && { gaps }) }
  }

  async function readSound(channel) {
    const { pieces, from, end } = found
    const data = new Float32Array(end - from)
    await transaction(db, 'readonly', (_, samples) => {
      for (const key of pieces) {
        if ((key[2] ?? channel) !== channel) continue
        samples.get(key).onsuccess = ({ target }) => data.set(key.length === 2 ? target.result[channel] : target.result, key[1] - from)
      }
    })
    return data
  }

  return {
    /**
     * Keeps a recording while it is made, so that a crash or a reload does not lose it. `begin(info)` replaces the one
     * before, `piece(frame, channels)` adds sound, `notes(number, part)` what was played, and `end()` forgets it all, once
     * the project has the recording, or `end(frame)` only the sound before a frame. After `hold(ids, over)` neither the next recording
     * nor `end` takes it away until the samples `ids` are stored with the song, which forgets it if it is `over`; without ids, until the song is opened again. `read()` gives what an earlier page left, as `{ ...info, from, end, channels, notes }`,
     * or undefined. The frames `from` and `end` and the number of channels are there only with sound, which
     * `sound(channel)` reads, one at a time to save memory.
     */
    rescue: {
      begin: (info) => enqueue(async () => {
        if (writable && owes()) {
          keeping = false
          return report('Your last recording is not stored in the song yet, so its copy stays. The new one goes on without a copy: a crash would lose it.')
        }
        await dropRescue()
        keeping = true
        await keepPieces([[info, rescueKey()]])
      }),
      piece: (frame, channels, ...gaps) => enqueue(() => {
        const parts = channels.map((data, i) => [data, [rescueKey(), frame, i]])
        if (gaps.length) parts.push([gaps, [rescueKey(), 'gaps', frame]])
        return keepPieces(parts)
      }),
      notes: (number, part) => enqueue(() => keepPieces([[part, [rescueKey(), 'notes', number]]])),
      end: (before) => enqueue(() => dropRescue(before)),
      hold: (ids = [], over = true) => enqueue(() => {
        if (!owes()) [owed, owedOver] = [ids, over]
      }),
      read: () => enqueue(readRescue),
      sound: (channel) => enqueue(() => readSound(channel)),
    },

    project: () => enqueue(async () => {
      const whole = opened && opened.json === current ? opened.whole : await wholeOf(song, current)
      // It can be large, and only another tab can make it necessary.
      if (writable) opened = undefined
      return whole?.slice()
    }),

    /**
     * A song with keys in place of long settings needs `read(key)`, which gives their bytes. It is called at once, and only
     * for those that are not stored. `steps` are the undo steps that lead to this very song, empty for none. They are
     * written together with it.
     */
    saveProject(json, read, steps) {
      const bytes = json.slice()
      const keys = settingsOf(bytes)
      const texts = new Map([...keys].filter((key) => !isStored(key)).map((key) => [key, read(key)]))
      waiting.push(keys)
      const done = enqueue(() => save(bytes, texts, steps)).finally(() => waiting.splice(waiting.indexOf(keys), 1))
      if (steps) enqueue(() => taken !== steps && keepSteps(bytes, steps))
      return done
    },

    /**
     * Keeps what the database may not get any more when the page closes, which ends its writes. Waits for nothing. The next
     * page stores it. A song that is too large for this is saved as before. `read` and `steps` as
     * for `saveProject`.
     */
    leave(json, read, steps) {
      if (!writable || !navigator.locks || swaps || sameBytes(current, json)) return
      const left = join(json, new Map([...settingsOf(json)].filter((key) => !isStored(key)).map((key) => [key, read(key)])))
      if (left !== json && sameBytes(current, left)) return
      // Never both.
      dropLeft(song)
      try {
        localStorage.setItem(leftKey(song, isApart(left) ? LEFT_APART_KEY : LEFT_KEY), new TextDecoder().decode(left))
        leaveSteps(song, left, steps)
      } catch {
        dropLeft(song)
      }
    },

    /**
     * The undo steps that were kept with the open song as it is stored now: `{ json, there }`, where `there` has the ids of its
     * audio that is still stored. Undefined if there are none that fit.
     */
    steps: () => enqueue(() => readSteps().catch((error) => console.warn('The undo steps were not read', error))),

    /** Read a sample from the active project or preview a version without restoring it. */
    sample: async (id, version) => {
      if (version === undefined && held.has(id)) return held.get(id).sample
      return decoded(await enqueue(() => findSample(id, version)))
    },

    /**
     * A sample for the player, which needs the seconds `from` to `to` first: all of it, or a part of a long one as `getSamplePart` gives
     * it. The player asks for each only once, so what a file has just brought is let go of.
     */
    samplePart: async (id, from, to, block) => {
      const mine = held.get(id)?.sample ?? unsaved.get(id)
      const opened = mine ?? fresh.get(id)
      if (opened) {
        fresh.delete(id)
        const [{ length: frames }] = opened.channels
        const part = mine ? undefined : partOf({ rate: opened.rate, frames }, from, to, block)
        if (!part) return { at: 0, frames, ...opened }
        return { rate: opened.rate, frames, at: part.at, channels: opened.channels.map((data) => data.slice(part.at, part.at + part.count)) }
      }
      const record = await enqueue(() => {
        if (unsaved.has(id)) return unsaved.get(id)
        const key = history?.staged.get(id) ?? history?.links.get(id)
        if (key !== undefined) return transaction(db, 'readonly', (_, samples) => getSamplePart(samples, key, from, to, block))
      })
      const sample = await decoded(record)
      return sample && { at: 0, frames: sample.channels[0].length, ...sample }
    },

    /** Reads audio of the active project later, also once another one is open: a Map from id to a function that gives the
     * sample, or nothing if no song has the audio any more. */
    later(ids) {
      const readers = new Map()
      for (const id of ids) {
        const waiting = unsaved.get(id)
        const key = history?.staged.get(id) ?? history?.links.get(id)
        if (waiting) readers.set(id, async () => waiting)
        else if (key !== undefined) readers.set(id, async () => decoded(await enqueue(() => transaction(db, 'readonly', (_, samples) => getSample(samples, key)))))
      }
      return readers
    },

    /**
     * The audio of the active project as it is now, for an export that reads it bit by bit: `sample(id)` resolves to one of `ids`, or
     * to nothing if it is missing. `info(id)` and `range(id, from, count)` are as `sampleInfo` and `sampleRange`. Until `done()` it stays,
     * whatever happens to the song.
     */
    borrow(ids) {
      const found = new Map()
      const keys = []
      let over = false
      // In turn, so that audio which is just being stored counts too, and later saves find it borrowed.
      const ready = enqueue(() => {
        if (over) return
        for (const id of ids) {
          const waiting = unsaved.get(id) ?? held.get(id)?.sample
          const key = history?.staged.get(id) ?? history?.links.get(id)
          if (waiting) found.set(id, { waiting })
          else if (key !== undefined) {
            found.set(id, { key })
            keys.push(key)
            borrowed.set(key, (borrowed.get(key) ?? 0) + 1)
          }
        }
      })
      return {
        async sample(id) {
          await ready
          const { waiting, key } = found.get(id) ?? {}
          if (key === undefined) return waiting
          return decoded(await enqueue(() => transaction(db, 'readonly', (_, samples) => getSample(samples, key))))
        },
        async info(id) {
          await ready
          const { waiting, key } = found.get(id) ?? {}
          return key === undefined ? sampleInfoOf(waiting) : enqueue(() => infoOf(key))
        },
        async range(id, from, count) {
          await ready
          return rangeOf(() => found.get(id) ?? {}, from, count)
        },
        done() {
          over = true
          for (const key of keys.splice(0)) {
            if (borrowed.get(key) > 1) borrowed.set(key, borrowed.get(key) - 1)
            else borrowed.delete(key)
          }
        },
      }
    },

    /** Metadata of a sample in the active project or a version, without reading its audio pieces. */
    sampleInfo: (id, version) => enqueue(async () => {
      if (version === undefined && held.has(id)) return sampleInfoOf(held.get(id).sample)
      if (version === undefined && unsaved.has(id)) return sampleInfoOf(unsaved.get(id))
      const key = version === undefined
        ? history?.staged.get(id) ?? history?.links.get(id)
        : history?.versions.find((v) => v.id === version)?.links.get(id)
      if (key === undefined) return
      return infoOf(key)
    }),

    /** Read `[from, from + count)` frames of a sample, fetching only the stored pieces that overlap that range. */
    sampleRange: async (id, from, count, version) => {
      if (version === undefined && held.has(id)) return sliceSample(held.get(id).sample, from, count)
      return rangeOf(() => {
        if (version !== undefined) return { key: history?.versions.find((v) => v.id === version)?.links.get(id) }
        return unsaved.has(id) ? { waiting: unsaved.get(id) } : { key: history?.staged.get(id) ?? history?.links.get(id) }
      }, from, count)
    },

    /** Whether there is audio for an id in the active project, without reading it. */
    has: (id) => unsaved.has(id) || history.staged.has(id) || history.links.has(id),

    /** When the audio of the active project was recorded, as `[id, seconds]`, where its files said so. */
    recorded: () => [...history.links, ...history.staged].filter(([, key]) => history.recorded?.has(key)).map(([id, key]) => [id, history.recorded.get(key)]),

    /** Whether the open song has just this sound under an id, stored and recorded at the same time. Reads no more of it than it takes to tell. */
    async isSame(id, sample) {
      const key = history?.staged.get(id) ?? history?.links.get(id)
      if (key === undefined || (history.recorded?.get(key) ?? -1) !== (sample.recorded ?? -1)) return false
      const head = await enqueue(() => infoOf(key))
      if (!head || head.rate !== sample.rate || head.channels !== (sample.count ?? sample.channels.length) || head.frames !== (sample.frames ?? sample.channels[0].length)) return false
      // An old FLAC file without a list of its blocks.
      const whole = head.format && !head.ranged ? await decoded(await enqueue(() => transaction(db, 'readonly', (_, samples) => getSample(samples, key)))) : undefined
      for (let at = 0; at < head.frames; at += PIECE) {
        const stored = whole ? sliceSample(whole, at, PIECE) : await rangeOf(() => ({ key }), at, PIECE)
        const next = sample.read ? await sample.read(at, PIECE) : sliceSample(sample, at, PIECE)
        if (!stored || !(await sameAudio(stored, next))) return false
      }
      return true
    },

    /**
     * An import is staged separately until the matching project is saved. If the song has the same sound under the id `like`, as `isSame` says,
     * both ids get the one that is stored, and the result is true. It stays until neither needs it. One of `takeIn` is stored already.
     */
    putSample(id, sample, like) {
      const mine = turn
      if (swaps) arriving.set(id, sample)
      else fresh.delete(id)
      return enqueue(async () => {
        if (arriving.get(id) === sample) arriving.delete(id)
        // Another project has taken the place of its own, where the same id may be other audio.
        if (mine !== turn) return
        if (sample.key) return sample.keep(id, like && (history.staged.get(like) ?? history.links.get(like)))
        // A save in the meantime has stored it with the song.
        if (!like && held.get(id)?.kept && held.get(id).sample === sample && history.links.has(id)) return
        unsaved.set(id, sample)
        if (!writable) return
        try {
          const known = like && (history.staged.get(like) ?? history.links.get(like))
          if (known !== undefined) {
            await write((next) => { next.staged.set(id, known) })
            unsaved.delete(id)
            return true
          }
          const key = await write((next, versions, projects, samples) => stage(next, samples, id, sample))
          unsaved.delete(id)
          converter?.schedule([key])
        } catch (error) {
          report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this window.`, error)
        }
      })
    },

    /**
     * Audio that the app shows before it belongs to a song. It is read from memory, and stored in one go with the first saved
     * project that lists it. So an import that is cut off leaves nothing. Ends with `letGo`.
     */
    hold(id, sample) {
      if (!sample.key) return void held.set(id, { sample, kept: false })
      takes.delete(sample.key)
      history.staged.delete(sample.key)
      takes.set(id, { key: sample.key, of: song })
      stageTakes(history)
    },
    letGo(id) { held.delete(id) },

    /**
     * Stores a long recording while it is being decoded, as `{ rate, frames, count, recorded }` with `count` channels. `add(at, channels)` takes
     * its pieces of `PIECE` frames, in buffers of just that length. Then it can go to `hold`, `isSame` and `putSample` in place of
     * a sample: it has no `channels` but `read(at, count)`, which gives some. `drop()` deletes it unless `putSample` had it.
     */
    async takeIn({ rate, frames, count, recorded }) {
      const of = song
      let key, kept = false
      const put = (work) => enqueue(() => {
        if (!writable || of !== song) throw Error('the song cannot be changed')
        return work()
      })
      await put(async () => {
        key = audioKey({ revision: history.revision + 1 }, 'long')
        takes.set(key, { key, of })
        try {
          await write((next, versions, projects, samples) => {
            samples.put({ rate, frames, count }, key)
            if (recorded >= 0) (next.recorded ??= new Map()).set(key, recorded)
          })
        } catch (error) {
          takes.delete(key)
          throw error
        }
      })
      return {
        key, rate, frames, count,
        add: (at, channels) => put(() => insist(() => squeeze(() => transaction(db, 'readwrite', (_, samples) => { samples.put(channels, [key, at]) })))),
        read: (at, count) => rangeOf(() => ({ key }), at, count),
        /** Has the song keep it, or `known`, the key of the same sound, in its place. Only for work that has its turn in the queue. */
        async keep(id, known) {
          kept = true
          takes.delete(id)
          try {
            await write((next) => { next.staged.set(id, known ?? key) })
            if (known === undefined) converter?.schedule([key])
            return known !== undefined
          } catch (error) {
            takes.set(id, { key, of })
            report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this window.`, error)
          }
        },
        async drop() {
          if (kept) return
          for (const [id, take] of takes) if (take.key === key) takes.delete(id)
          await put(() => {
            // If this fails, the next save deletes it.
            for (const [id, other] of history.staged) if (other === key) history.staged.delete(id)
            return commit(() => {})
          }).catch((error) => console.warn('A recording that was not imported is deleted later', error))
        },
      }
    },

    /** Remembers that an import is under way, for the next page if this one closes. Returns a function that ends it. */
    importing(name) {
      if (!writable) return () => {}
      const key = importKey(song)
      try { localStorage.setItem(key, name) } catch {}
      return () => { try { localStorage.removeItem(key) } catch {} }
    },

    /** What the page before did not finish in this song: `{ name, lost }`, the import and the ids of audio that was not stored. */
    cutOff: () => cut,

    /**
     * Stage a sample from chunks without assembling the whole recording in memory. `readChunk(index, sample)` may read other
     * samples with `sample(id)`, because those of the store wait until this one is written.
     */
    putSampleChunks(id, { rate, sides, frames, chunkFrames, readChunk: chunk }) {
      const mine = turn
      const readChunk = (index) => chunk(index, async (other) => decoded(await findSample(other)))
      return enqueue(async () => {
        if (mine !== turn) return false
        if (!writable || !db) {
          const channels = await assemblePiece(sides, frames, chunkFrames, readChunk, 0, frames)
          unsaved.set(id, { rate, channels })
          return true
        }
        if (frames <= PIECE) {
          const channels = await assemblePiece(sides, frames, chunkFrames, readChunk, 0, frames)
          try {
            const key = await write((next, versions, projects, samples) => stage(next, samples, id, { rate, channels }))
            unsaved.delete(id)
            converter?.schedule([key])
          } catch (error) {
            unsaved.set(id, { rate, channels })
            report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this window.`, error)
          }
          return true
        }
        const key = audioKey({ revision: history.revision + 1 }, id)
        const written = []
        making = key
        try {
          for (let at = 0; at < frames; at += PIECE) {
            const piece = await assemblePiece(sides, frames, chunkFrames, readChunk, at, Math.min(PIECE, frames - at))
            await insist(() => squeeze(() => transaction(db, 'readwrite', (_, samples) => {
              samples.put(piece, [key, at])
            })))
            written.push(at)
          }
          await write((next, versions, projects, samples) => {
            samples.put({ rate, frames, count: sides }, key)
            next.staged.set(id, key)
            return key
          })
          unsaved.delete(id)
          return true
        } catch (error) {
          if (written.length) {
            await transaction(db, 'readwrite', (_, samples) => {
              for (const at of written) samples.delete([key, at])
            }).catch(() => {})
          }
          try {
            const channels = await assemblePiece(sides, frames, chunkFrames, readChunk, 0, frames)
            unsaved.set(id, { rate, channels })
          } catch {}
          report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this window.`, error)
          return unsaved.has(id)
        } finally {
          making = undefined
        }
      })
    },

    writable: () => writable,
    protect() { writable = false },

    /** The number of the open song. */
    song: () => song,

    /** Does `work`, which writes something beside the songs. If the disk is full, what can be made again gives way, as for a song. */
    squeeze,

    /**
     * The songs, the last changed first: `{ id, name, changed, seconds, bytes }`. `search` adds what the search needs. It is the
     * build of the app, which tries songs again that another build could not read.
     */
    songs: (search = false) => enqueue(async () => {
      if (!db) return []
      const { songs } = await readList()
      if (search && songs.length) {
        try {
          await transaction(db, 'readwrite', (projects) => indexRows(projects, songs, (id) => songKey(PROJECT_KEY, id), search))
        } catch (error) {
          report(`Some songs can only be found by name: ${explain(error)}.`)
        }
        for (const row of songs) if (row.search?.seconds !== undefined) row.seconds = row.search.seconds
      }
      return songs.sort((a, b) => b.changed - a.changed || b.id - a.id)
    }),

    /** The names of all folders of songs, in order. */
    folders: () => enqueue(async () => db ? foldersOf(await readList()) : []),

    /** Has `change(list)`, one of `web/song-folders.js`, put songs in folders or mark them. Their songs stay untouched, so another tab may have them open. */
    arrange: (change) => enqueue(async () => {
      if (!db) return false
      let changed = false
      await squeeze(() => transaction(db, 'readwrite', (projects) => {
        projects.get(SONGS_KEY).onsuccess = ({ target }) => {
          const list = target.result
          changed = !!list && change(list)
          if (changed) projects.put(list, SONGS_KEY)
        }
      })).catch((error) => { throw Error(`The folders stay as they were: ${explain(error)}.`) })
      return changed
    }),

    /**
     * Any song as it was last saved, `{ json, samples, links, missing }` with the keys of its recordings and the number of those
     * that are not there. With `includeRenders`, `samples` also has the stretched audio that is there; the app can make the rest
     * again, so `missing` leaves it out. Read at once, so that another tab cannot change it halfway. Undefined if there is no such
     * song.
     */
    wholeSong: (id, version, name, { includeRenders = false } = {}) => enqueue(async () => {
      let json, texts, recordings
      const links = new Map()
      const reads = new Map()
      await transaction(db, 'readonly', (projects, samples, versions) => {
        const text = version ? versions.get(versionKey(version, id)) : projects.get(songKey(PROJECT_KEY, id))
        projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
          json = text.result
          if (!json) return
          const row = version ? target.result?.versions.find((v) => v.id === version) : target.result
          texts = getSettings(samples, json, row?.links)
          recordings = savedSampleIds(json) ?? new Set()
          for (const sample of (includeRenders && savedAudioIds(json)) || recordings) {
            // Under its own number there could be a recording of the first song.
            if (row && !recordings.has(sample) && !row.links.has(sample)) continue
            links.set(sample, row?.links.get(sample) ?? sample)
            reads.set(sample, getSample(samples, links.get(sample)))
          }
        }
      })
      if (!json) return
      // One that cannot be read counts as missing, so that the rest of the song still gets out.
      const samples = await readable(reads)
      const whole = join(json, texts)
      return { json: name ? renamed(whole, name) : whole, samples, links, missing: [...recordings].filter((x) => !samples.has(x)).length }
    }),

    /** Inactive variants to include as ordinary songs in a backup. */
    backupVariants: (id) => enqueue(async () => {
      const index = await transaction(db, 'readonly', (projects) => projects.get(songKey(HISTORY_KEY, id)))
      return (index?.versions ?? []).filter((v) => v.variant).map(({ id, name, time, seconds }) => ({ id, name, changed: time, seconds }))
    }),

    /**
     * The versions of any song, newest first: `{ time, name, json, links, bytes }`. `links` has the key of each recording, for
     * `audio`, and `bytes` is what the version adds to its song and the versions before it in the list.
     * One that cannot be read has no `json`, so that a backup can say so.
     */
    versionsOf: (id) => enqueue(() => typeof id === 'number' ? readVersions(id) : []),

    /** The recordings with these keys, by key, without those that cannot be read. */
    audio: (keys) => enqueue(async () => {
      const reads = new Map()
      await transaction(db, 'readonly', (_, samples) => { for (const key of keys) reads.set(key, getSample(samples, key)) })
      return readable(reads)
    }),

    // Optional plugin audio stays with this song alone. References to local
    // renders use the ordinary evictable render cache, never a second PCM copy.
    pluginSounds: (id = song) => enqueue(async () => db && await transaction(db, 'readonly',
      (projects) => projects.get(songKey(PLUGINS_KEY, id)))),
    keepPluginSounds: (id, update) => enqueue(async () => {
      if (!db || !writable || id !== song) return
      await squeeze(() => transaction(db, 'readwrite', (projects) => {
        const key = songKey(PLUGINS_KEY, id)
        projects.get(key).onsuccess = ({ target }) => projects.put(update(target.result ?? []), key)
      })).catch((error) => { throw Error(`The finished sound of the plugins was not kept with the song: ${explain(error)}.`) })
    }),

    /** The saved JSON of any song. */
    readSong: (id) => enqueue(() => readWhole((done, projects) => {
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target: { result: history } }) => {
        projects.get(songKey(PROJECT_KEY, id)).onsuccess = ({ target }) => done(target.result, history?.links)
      }
    })),

    /** Leaves the open song as it was last saved and starts an empty one. */
    newSong: () => swap(async () => {
      if (db) return change(startSong)
      current = undefined
      history = blankHistory()
      unsaved.clear()
    }),

    /** Leaves the open song as it was last saved and opens another one. */
    openSong: (id) => swap(async () => {
      if (id === song) return
      await change(() => load(id))
      // Not worth failing for when the disk is full.
      await transaction(db, 'readwrite', (projects) => {
        projects.get(SONGS_KEY).onsuccess = ({ target }) => projects.put({ ...target.result, last: id }, SONGS_KEY)
      }).catch((error) => console.warn('The song is not remembered as the last one', error))
    }),

    /** Adds a copy as it was last saved, with its versions, whole or not at all. Both share their audio. */
    copySong: (id) => enqueue(() =>
      squeeze(() => transaction(db, 'readwrite', (projects, _, versions) => {
        projects.get(SONGS_KEY).onsuccess = ({ target }) => {
          const list = target.result
          const row = list?.songs.find((x) => x.id === id)
          if (!row) return
          const saved = projects.get(songKey(PROJECT_KEY, id))
          projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
            if (!saved.result || !target.result) return
            const to = list.next++
            const json = renamed(saved.result, `${row.name} copy`)
            const sounds = projects.get(songKey(PLUGINS_KEY, id))
            sounds.onsuccess = () => { if (sounds.result) projects.put(sounds.result, songKey(PLUGINS_KEY, to)) }
            projects.put(json, songKey(PROJECT_KEY, to))
            list.songs.push({ id: to, changed: now(), ...placeOf(row), ...describe(json, projects, to) })
            projects.put(list, SONGS_KEY)
            // The number of a version is a revision, so the copy goes on counting from there.
            const { links, revision, activeVariant, versions: waiting } = target.result
            const history = { ...blankHistory(), links, revision, ...(activeVariant !== undefined && { activeVariant }) }
            function next() {
              const version = waiting.shift()
              if (!version) return projects.put(history, songKey(HISTORY_KEY, to))
              versions.get(versionKey(version.id, id)).onsuccess = ({ target }) => {
                if (target.result) {
                  versions.put(target.result, versionKey(version.id, to))
                  history.versions.push(version)
                }
                next()
              }
            }
            next()
          }
        }
      })).catch((error) => { throw Error(`The song was not copied: ${explain(error)}.`) })),

    /** Renames a song that is not open here. False if another tab has it open. */
    renameSong: (id, name) => enqueue(() => id !== song && changeOther(id, (row, list, projects) => {
      projects.get(songKey(PROJECT_KEY, id)).onsuccess = ({ target }) => {
        if (!target.result) return
        projects.put(renamed(target.result, name), songKey(PROJECT_KEY, id))
        row.name = name
        projects.put(list, SONGS_KEY)
      }
    }).catch((error) => { throw Error(`The song keeps its old name: ${explain(error)}.`) })),

    /** Deletes a song that is not open here, with its versions and the audio no other song has. False as above. */
    deleteSong: (id) => enqueue(() => id !== song && changeOther(id, (row, list, projects, samples, versions) => {
      projects.get(songKey(HISTORY_KEY, id)).onsuccess = ({ target }) => {
        for (const version of target.result?.versions ?? []) versions.delete(versionKey(version.id, id))
        projects.delete(songKey(PROJECT_KEY, id))
        forgetIndex(projects, id)
        projects.delete(songKey(HISTORY_KEY, id))
        projects.delete(songKey(FLAC_KEY, id))
        projects.delete(songKey(PLUGINS_KEY, id))
        projects.delete(songKey(STEPS_KEY, id))
        if (id === FIRST) projects.delete(BACKUP_KEY)
        dropLeft(id)
        list.songs = list.songs.filter((x) => x !== row)
        projects.put(list, SONGS_KEY)
        collect(projects, samples, otherSongs(list, id), new Set(borrowed.keys()), songKey(RESCUE_KEY, id))
      }
    })),

    /**
     * Puts a project and all its audio in a song of its own, in one transaction: closing the page or running out of space
     * leaves nothing of it, and the song before stays open. `progress(done, total)` counts audio files. `latest()` gives the
     * song before as it is once the audio is stored, so that it keeps what was changed meanwhile. In a page that cannot
     * save, it all stays in memory.
     */
    openProject: (json, samples, progress = () => {}, latest = () => null, plugins, { restored = false } = {}) => swap(async () => {
      if (!db) {
        history = blankHistory()
        unsaved.clear()
        for (const [id, sample] of samples) unsaved.set(id, sample)
        return true
      }
      try {
        const [from, before, mine] = [song, current, writable]
        await change(async () => {
          await startSong()
          const audio = [...samples]
          if (!writable) {
            for (const [id, sample] of audio) unsaved.set(id, sample)
            return
          }
          await write((next, versions, projects, stored) => {
            if (restored) next.restored = true
            next.staged.clear()
            next.snapshot = undefined
            next.links = new Map(audio.map(([id]) => [id, audioKey(next, id)]))
            projects.put(json, songKey(PROJECT_KEY, song))
            if (plugins?.length) projects.put(plugins, songKey(PLUGINS_KEY, song))
            putSamples(stored, audio.map(([id, sample]) => [next.links.get(id), sample]), progress)
          }, undefined, json)
          current = json
          unsaved.clear()
          for (const [id, sample] of audio) fresh.set(id, sample)
          clearTimeout(forgetting)
          forgetting = setTimeout(() => fresh.clear(), FRESH_MS)
          forgetting.unref?.()
          last = now()
          // Without the right to write, another tab has that song.
          if (mine) await keepLate(from, before, latest())
          converter?.schedule(history.links.values())
        })
        dropLeft(song)
        return true
      } catch (error) {
        report(`The project file was not opened: ${explain(error)}. Your project has not changed.`)
        return false
      }
    }),

    /** What takes space in this browser, as `tally` in `web/song-space.js` has it, with the number of the `open` song. */
    async space() {
      if (!db) return { open: song, ...tally([], new Map()) }
      const list = await readList()
      const sizes = await weigh()
      const songs = []
      for (const { id, name } of [...list.songs].sort((a, b) => a.id - b.id)) {
        const json = await readProject(songKey(PROJECT_KEY, id))
        const audio = json ? readAudio(json) : null
        const old = await readProject(songKey(HISTORY_KEY, id))
        // From before versions: the ids are the keys.
        const history = old ?? { ...blankHistory(), links: new Map([...((audio && savedAudioIds(json)) ?? [])].map((x) => [x, x])) }
        const steps = await readProject(songKey(STEPS_KEY, id))
        if (audio && steps) addSteps(audio, steps.json, stepsFit(steps, json, history.links))
        songs.push({ id, name, history, audio, versions: await audioOfVersions(id, history) })
      }
      const found = tally(songs, new Map([...sizes].map(([key, { bytes }]) => [key, bytes])))
      for (const [i, row] of found.songs.entries()) row.alike = alikeIn(songs[i].history, sizes).reduce((sum, keys) => sum + keys.length, 0)
      return { open: song, ...found }
    },

    /**
     * Makes room in any song. `what` is `versions`, those without a name with the recordings that nothing else uses, or
     * `stretched`, the audio that can be made again from recordings that are there, or
     * `doubles`, recordings that are stored twice: every id stays and gets the one that is kept. The open song keeps what it plays. Fails
     * with a sentence for the user, changing nothing, if another tab has the song.
     */
    makeRoom: (id, what) => enqueue(() => clear(id, what)),

    /** Does `work` while no other tab shows the open song, or fails with a sentence for the user. */
    alone: (work) => (writable && navigator.locks ? alone(song, work) : Promise.reject(Error(IN_USE))),

    // Inactive variants are named versions. They share the same recording links and cannot be pruned.
    variants: () => enqueue(() => ({
      active: history.activeVariant ?? 'Original',
      others: history.versions.filter((v) => v.variant).map(({ id, name }) => ({ id, name })),
    })),
    tryVariant: (label) => enqueue(async () => {
      const name = label.trim()
      if (!writable || !current) throw Error('Save this song first.')
      const others = history.versions.filter((v) => v.variant)
      if (others.length >= 3) throw Error('Four variants are already in use.')
      if (!name || new TextEncoder().encode(name).length > 80) throw Error('Choose a short name for this variant.')
      const active = history.activeVariant ?? 'Original'
      if (active === name || others.some((v) => v.name === name)) throw Error('Choose a different name.')
      await commit((next, versions) => {
        keep(next, versions, song, current, now(), undefined, active)
        next.versions[0].variant = true
        next.activeVariant = name
        next.snapshot = undefined
      })
    }),
    switchVariant: (id) => swap(() => restore(id, true)),
    finishVariants: () => enqueue(async () => {
      if (!writable) throw Error('This song is read-only.')
      await commit((next) => {
        for (const v of next.versions) delete v.variant
        delete next.activeVariant
      })
    }),

    /** Newest first. Metadata only, without loading project JSON or audio. */
    versions: () => enqueue(() => history?.versions.filter((v) => !v.variant).map(({ links, since, ...info }) => info) ?? []),
    keepVersion: (name = '') => enqueue(() => writable && checkpoint(name.trim())),
    readVersion: (id) => enqueue(() => {
      const version = history?.versions.find((v) => v.id === id)
      if (!version) return
      return readWhole((done, _, versions) => {
        versions.get(versionKey(id, song)).onsuccess = ({ target }) => done(target.result, version.links)
      })
    }),

    /** Names a version, which pins it: it is never deleted to make room. Without a name it is thinned out like the others. */
    nameVersion: (id, name) => enqueue(async () => {
      if (!writable || !history.versions.some((v) => !v.variant && v.id === id)) return false
      try {
        await write((next) => { next.versions.find((v) => v.id === id).name = name.trim() }, id)
        return true
      } catch (error) {
        report(`Could not name the project version: ${explain(error)}.`, error)
        return false
      }
    }),

    /**
     * Adds a version from a backup to the open song and returns its number. `samples` has audio by sample. `shared` lists
     * audio that is stored already, as `[sample, version, other]`: what `other` is in that version, or in the song for 0.
     * Throws if there is no room, and then nothing of it is left. Nothing else is deleted for it.
     */
    addVersion: ({ time, name, json, samples, shared }) => enqueue(async () => {
      if (!writable) throw Error('this window cannot save')
      try {
        const id = await commit((next, versions, projects, stored) => {
          const links = new Map([...samples.keys()].map((sample) => [sample, audioKey(next, sample)]))
          putSamples(stored, [...samples].map(([sample, data]) => [links.get(sample), data]))
          for (const [sample, version, other] of shared) {
            const from = version ? next.versions.find((v) => v.id === version)?.links : next.links
            if (from?.has(other)) links.set(sample, from.get(other))
          }
          const id = next.revision
          versions.put(json, versionKey(id, song))
          // Its age counts from now. Otherwise the versions of an old backup would be thinned out at once.
          next.versions.push({ id, time, since: now(), name, ...summary(json), links })
          next.versions.sort((a, b) => b.time - a.time)
          return id
        })
        converter?.schedule(usedKeys(history))
        return id
      } catch (error) {
        throw Error(explain(error))
      }
    }),
    /** The version that leads back to the song as it was before the last `restoreVersion`. */
    leftVersion: () => enqueue(() => {
      const { time, name } = history?.versions.find((v) => v.id === left) ?? {}
      return time && { time, name }
    }),
    restoreVersion: (id) => swap(() => id !== undefined && restore(id)),
    deleteVersion: (id) => enqueue(async () => {
      if (!writable || !history.versions.some((v) => !v.variant && v.id === id)) return false
      try {
        await commit((next, versions) => remove(next, versions, [id], song))
        return true
      } catch (error) {
        report(`Could not delete the project version: ${explain(error)}.`, error)
        return false
      }
    }),
    /** Resolves once queued background FLAC conversions have finished. */
    settled: () => converter?.settled() ?? Promise.resolve(),
    /** Stops background FLAC conversion and frees its workers. */
    close: () => converter?.close(),
  }
}
