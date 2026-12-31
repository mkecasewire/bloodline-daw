// All songs in one file, and back. The file is a tar archive, so that it can be written from front to back and read without
// this app: each song is in it as an ordinary .bloodline file. See "Backups" in docs/architecture.md.
import { archive, deleteOldPacks, packFolder, PROJECT_ENTRY, unpackProject, writeArchive } from './bundle.js'

export const BACKUP_FILE = /\.bloodbackup$/i
const FORMAT = 1
const BLOCK = 512
const HEAD = 'bloodline-backup.json'
const SOUNDS = 'sounds.bloodsounds'
const SETTINGS = 'settings.json'
const END = 'end.json'
const MAX_JSON = 1024 * 1024
const MAX_ENTRIES = 100_000
// Sizes of the files when the browser cannot write to a place of the person's choice: from its private storage, or memory.
const PART_ON_DISK = 1024 ** 3
const PART_IN_MEMORY = 400 * 1024 ** 2

const encode = (value) => new TextEncoder().encode(JSON.stringify(value))
const decoder = new TextDecoder()

// What of the settings belongs to the person and not to this computer, and what each may be.
const PERSONAL = { theme: 'string', size: 'number', carryLanes: 'boolean', notesHeight: 'number' }

/** The settings that go into a backup, or that are taken from one. */
export function personal(settings) {
  return Object.fromEntries(Object.entries(PERSONAL).flatMap(([name, type]) => {
    const value = settings?.[name]
    return typeof value === type && (type !== 'number' || Number.isFinite(value)) && String(value).length < 100 ? [[name, value]] : []
  }))
}

function header(name, size, time) {
  const bytes = new Uint8Array(BLOCK)
  const text = (at, value) => bytes.set(new TextEncoder().encode(value), at)
  const octal = (at, digits, value) => text(at, value.toString(8).padStart(digits, '0'))
  text(0, name)
  octal(100, 7, 0o644)
  octal(108, 7, 0)
  octal(116, 7, 0)
  octal(124, 11, size)
  octal(136, 11, Math.floor(time / 1000))
  text(148, '        ')
  text(156, '0')
  text(257, 'ustar')
  text(263, '00')
  octal(148, 6, bytes.reduce((sum, byte) => sum + byte, 0))
  bytes[154] = 0
  return bytes
}

const padded = (size) => Math.ceil(size / BLOCK) * BLOCK

/** Writes entries one after another with `put(bytes, position)`. */
function createTar(put, time) {
  let at = 0
  async function add(name, size, write) {
    await put(header(name, size, time), at)
    await write((data, position) => put(data, at + BLOCK + position))
    const rest = padded(size) - size
    if (rest) await put(new Uint8Array(rest), at + BLOCK + size)
    at += BLOCK + padded(size)
  }
  return {
    size: () => at,
    json(name, value) {
      const bytes = encode(value)
      return add(name, bytes.length, (write) => write(bytes, 0))
    },
    blob: (name, blob) => add(name, blob.size, (write) => write(blob, 0)),
    archive(name, { entries, totalSize }) {
      return add(name, totalSize, (write) => writeArchive(entries, totalSize, write))
    },
    end: () => put(new Uint8Array(2 * BLOCK), at),
  }
}

/**
 * Writes all `songs` (the rows of the store) into files that `open(number)` gives: `{ most, put(bytes, position), close(),
 * abort() }`. A new one begins once the next song would make it larger than `most`. `read(id)` gives `{ json, samples }` of
 * a song, one at a time, or undefined if it is gone. `sounds` is a Blob or null. `progress(done)` counts songs. Stops when
 * `signal` is aborted. `templates` are rows with a name, and `template(id)` gives the file of one. Returns `{ files, saved,
 * missing, failed }`: `missing` counts recordings, `failed` names songs and templates.
 */
export async function writeBackup({ songs, read, sounds, settings, templates = [], template, open, now = Date.now(), progress = () => {}, signal }) {
  const result = { files: 0, saved: 0, missing: 0, failed: [] }
  let file = null
  let tar
  let count = 0
  let kept = 0
  async function begin() {
    file = await open(++result.files)
    tar = createTar(file.put, now)
    count = 0
    kept = 0
    await tar.json(HEAD, { format: FORMAT, made: now })
  }
  async function finish() {
    await tar.json(END, { songs: count, templates: kept })
    await tar.end()
    await file.close()
    file = null
  }
  async function room(size) {
    if (!(count || kept) || tar.size() + size <= file.most) return
    await finish()
    await begin()
  }
  try {
    await begin()
    if (sounds) await tar.blob(SOUNDS, sounds)
    await tar.json(SETTINGS, personal(settings))
    for (const [i, row] of songs.entries()) {
      signal?.throwIfAborted()
      progress(i)
      const song = await read(row.id)
      let packed
      try {
        if (!song) throw Error('it is gone')
        packed = archive(PROJECT_ENTRY, song.json, song.samples)
      } catch (error) {
        result.failed.push(`${row.name} (${error.message.replace(/\.$/, '')})`)
        continue
      }
      await room(packed.totalSize)
      const { name, changed, seconds, bytes } = row
      await tar.json(`songs/${i + 1}.json`, { name, changed, seconds, bytes })
      await tar.archive(`songs/${i + 1}.bloodline`, packed)
      result.missing += song.missing
      result.saved++
      count++
    }
    for (const [i, { id, name }] of templates.entries()) {
      signal?.throwIfAborted()
      let blob
      try {
        blob = await template(id)
      } catch (error) {
        result.failed.push(`the template ${name} (${error.message.replace(/\.$/, '')})`)
        continue
      }
      await room(blob.size)
      await tar.json(`templates/${i + 1}.json`, { name })
      await tar.blob(`templates/${i + 1}.bloodline`, blob)
      kept++
    }
    signal?.throwIfAborted()
    await finish()
  } catch (error) {
    await file?.abort().catch(() => {})
    throw error
  }
  return result
}

const damaged = (what) => Error(`This backup is damaged (${what}).`)

function number(bytes, at, length) {
  const text = decoder.decode(bytes.subarray(at, at + length)).replace(/[\0 ]+$/, '').trim()
  return /^[0-7]+$/.test(text) ? parseInt(text, 8) : NaN
}

/**
 * Reads what a backup holds, without the songs themselves: `{ made, complete, songs, templates, sounds, settings }`. A song
 * is `{ name, changed, seconds, bytes, file }`, and `file` a part of the backup for `readSong`. A template is `{ name, file }`.
 * What comes after damage or the point where a file was cut off is missing, and then `complete` is false. Throws an Error to
 * show if it is none.
 */
export async function readBackup(blob) {
  const found = { made: 0, complete: false, songs: [], templates: [], sounds: null, settings: {} }
  const rows = new Map()
  let at = 0
  const json = async (size) => {
    if (size > MAX_JSON) throw damaged('a list is too large')
    return JSON.parse(await blob.slice(at + BLOCK, at + BLOCK + size).text())
  }
  try {
    for (let i = 0; i < MAX_ENTRIES && at + BLOCK <= blob.size; i++) {
      const head = new Uint8Array(await blob.slice(at, at + BLOCK).arrayBuffer())
      if (head.every((byte) => !byte)) break
      const size = number(head, 124, 12)
      const sum = head.reduce((total, byte, place) => total + (place >= 148 && place < 156 ? 32 : byte), 0)
      if (number(head, 148, 8) !== sum || !Number.isSafeInteger(size)) throw damaged('a header')
      const name = decoder.decode(head.subarray(0, 100)).replace(/\0.*$/s, '')
      if (at === 0) {
        if (name !== HEAD) throw Error('This file is not a Bloodline backup.')
        const { format, made } = await json(size)
        if (format !== FORMAT) throw Error('This backup was made by a different version of Bloodline.')
        found.made = Number.isFinite(made) ? made : 0
      }
      // Cut off here.
      if (at + BLOCK + size > blob.size) break
      const file = blob.slice(at + BLOCK, at + BLOCK + size)
      const [, id, kind] = name.match(/^songs\/(\d+)\.(json|bloodline)$/) ?? []
      const [, template, part] = name.match(/^templates\/(\d+)\.(json|bloodline)$/) ?? []
      if (kind === 'json') rows.set(id, await json(size))
      else if (kind) {
        const row = rows.get(id) ?? {}
        const amount = (value) => (Number.isFinite(value) && value >= 0 ? value : 0)
        found.songs.push({ name: String(row.name ?? '').slice(0, 200) || 'Untitled', changed: amount(row.changed), seconds: amount(row.seconds), bytes: size, file })
      } else if (part === 'json') rows.set(`template ${template}`, await json(size))
      else if (part) found.templates.push({ name: String(rows.get(`template ${template}`)?.name ?? '').slice(0, 200) || 'Untitled', file })
      else if (name === SOUNDS) found.sounds = file
      else if (name === SETTINGS) found.settings = personal(await json(size))
      else if (name === END) {
        const { songs, templates = 0 } = await json(size)
        found.complete = songs === found.songs.length && templates === found.templates.length
      }
      at += BLOCK + padded(size)
    }
  } catch (error) {
    // Everything before the damage can still be used.
    if (!found.songs.length && !found.templates.length && !found.sounds) {
      throw error instanceof SyntaxError || at === 0 && /damaged/.test(error.message) ? Error('This file is not a Bloodline backup, or it is damaged.') : error
    }
  }
  if (!found.made && !found.songs.length) throw Error('This file is not a Bloodline backup, or it is damaged.')
  return found
}

/** One song of a backup, as `unpackProject` gives it. */
export const readSong = (song) => unpackProject(song.file)

/** A file of the person's choice, or null where the browser does not offer that. Call it while handling a click. */
export async function chooseFile(name) {
  if (!globalThis.showSaveFilePicker) return null
  const handle = await showSaveFilePicker({ suggestedName: `${name}.bloodbackup`, types: [{ description: 'Bloodline backup', accept: { 'application/x-tar': ['.bloodbackup'] } }] })
  return async () => ({ most: Infinity, ...writer(await handle.createWritable()) })
}

const writer = (writable) => ({
  put: (data, position) => writable.write({ type: 'write', position, data }),
  close: () => writable.close(),
  // The file as it was before stays: the browser puts the new one in its place only at the end.
  abort: () => writable.abort(),
})

/** Files that are made in the browser and then downloaded, for `open` of `writeBackup`. */
export function downloads(name, download) {
  const called = (number) => `${name}${number > 1 ? ` part ${number}` : ''}.bloodbackup`
  return async (number) => {
    try {
      const folder = await packFolder()
      await deleteOldPacks(folder)
      const id = `${crypto.randomUUID()}.tar`
      const handle = await folder.getFileHandle(id, { create: true })
      const file = writer(await handle.createWritable())
      return {
        ...file,
        most: PART_ON_DISK,
        async close() {
          await file.close()
          download(await handle.getFile(), called(number))
        },
        async abort() {
          await file.abort().catch(() => {})
          await folder.removeEntry(id)
        },
      }
    } catch (error) {
      console.warn('The backup is made in memory', error)
      const parts = []
      return {
        most: PART_IN_MEMORY,
        // A copy: the buffer of a chunk is used again.
        put: async (data, position) => void parts.push({ position, data: new Blob([data]) }),
        async close() {
          parts.sort((a, b) => a.position - b.position)
          const blob = new Blob(parts.map(({ data }) => data))
          // Chrome returns a Blob it had no room for and reports that only when it is read.
          await blob.slice(-1).arrayBuffer()
          download(blob, called(number))
        },
        abort: async () => void parts.splice(0),
      }
    }
  }
}

const DAY = 24 * 60 * 60 * 1000
const REMIND_AFTER = 14 * DAY

/** Whether to offer a backup: two weeks after the last one, or after the first song, if a song changed since. */
export function isDue({ last = 0, since = 0, remind = true } = {}, songs, now = Date.now()) {
  const from = last || since
  return remind && from > 0 && now - from >= REMIND_AFTER && songs.some((song) => song.changed > last)
}
