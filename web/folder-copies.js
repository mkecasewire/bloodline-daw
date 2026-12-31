// Copies of the open song in a folder of the computer, and a reminder where a browser cannot write to one. See "Copies in a
// folder" in docs/architecture.md.
import { archive, crcUpdate, PROJECT_ENTRY, writeArchive } from './bundle.js'
import { desktopCopies, wording } from './desktop.js'
import { whyNotStored, written } from './song-space.js'

// A copy is made after this long without a change, but does not wait longer than that for a pause.
const REST_MS = 60_000
const LONGEST_WAIT_MS = 10 * 60_000
// Songs of more bytes than this are written at most every ten minutes.
const LARGE = 200e6
const LARGE_MS = 10 * 60_000
const KEEP = 3
// Some disks keep the time of a file in steps of two seconds.
const TIME_STEP_MS = 2000
// A file is read in pieces of this many bytes.
const PIECE = 1 << 20
const MOST_NAME_BYTES = 160
const REMIND_MS = 60 * 60_000
// A longer pause between two changes does not count as work.
const PAUSE_MS = 5 * 60_000
const LOCK = 'bloodline-folder-copies'

/** What the preferences show; the numbers of `app_folder_copies`. */
export const COPIES = { cannot: 0, off: 1, on: 2, ask: 3, failed: 4 }

/** Whether this browser can write to a folder. Renaming matters as much: without it a crash could leave half a file. */
export const canCopy = (page = globalThis) =>
  !!desktopCopies || !!(page.showDirectoryPicker && page.FileSystemFileHandle?.prototype.move && page.navigator?.locks && page.indexedDB)

/** A recording begins, or the folder changed: the copy is given up and made again later. */
class Later extends Error {}
/** Audio that the browser has lost. */
class Missing extends Error {}

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Keeps the folder and the list of files that were written there. The handle of a folder cannot be kept in `settings`. */
export function openCopyStore() {
  let opened
  async function items(mode) {
    opened ??= (() => {
      const request = indexedDB.open('bloodline-folder-copies', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('items')
      return done(request)
    })()
    return (await opened).transaction('items', mode).objectStore('items')
  }
  return {
    get: async (key) => done((await items('readonly')).get(key)),
    async set(key, value) {
      const store = await items('readwrite')
      store.put(value, key)
      // In words of its own, because here the disk with the folder is not the one that is full.
      await written(store.transaction).catch((error) => { throw Error(whyNotStored(error)) })
    },
  }
}

/** A sum over all bytes of a file. Throws `Later` as soon as `stop` says so. */
async function sumOf(file, stop) {
  let crc = 0xffffffff
  for (let at = 0; at < file.size; at += PIECE) {
    if (stop()) throw new Later()
    crc = crcUpdate(crc, new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()))
  }
  if (stop()) throw new Later()
  return (crc ^ 0xffffffff) >>> 0
}

const short = (name) => ([...name].length > 32 ? `${[...name].slice(0, 31).join('')}…` : name)

/** The name of a song for a file: nothing that a system refuses, and room for the time behind it. */
export function copyTitle(name) {
  const letters = [...name.toWellFormed().replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim().replace(/^\./, '_')]
  while (new TextEncoder().encode(letters.join('')).length > MOST_NAME_BYTES) letters.pop()
  return letters.join('') || 'Song'
}

function stamp(time) {
  const d = new Date(time)
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`
}

/** The handle of a file, or nothing if there is none. Something else of that name, such as a folder, gives null. */
async function fileAt(folder, name) {
  try {
    return await folder.getFileHandle(name)
  } catch (error) {
    if (error.name === 'NotFoundError') return undefined
    if (error.name === 'TypeMismatchError') return null
    throw error
  }
}

/** A name that nothing in the folder has. Renaming would replace what has it without asking. */
async function freeName(folder, title, time) {
  for (let n = 1; ; n++) {
    const name = `${title} ${stamp(time)}${n > 1 ? ` (${n})` : ''}.bloodline`
    try {
      if ((await fileAt(folder, name)) === undefined) return name
    } catch (error) {
      // The system refuses the name itself.
      if (!(error instanceof TypeError) || title === 'Song') throw error
      title = 'Song'
    }
  }
}

/** Where the copy of a song is: in the chosen folder, or in the one in there that has the name of its folder in the list. */
const homeOf = async (folder, { inside }, options) => (inside ? folder.handle.getDirectoryHandle(inside, options) : folder.handle)

/** What `fileAt` gives for a copy; nothing if its folder is gone. */
async function copyAt(folder, one) {
  try {
    return await fileAt(await homeOf(folder, one), one.name)
  } catch (error) {
    if (error.name === 'NotFoundError' && one.inside || error.name === 'TypeMismatchError') return undefined
    throw error
  }
}

/**
 * `host` has `song()`, the number of the open song; `ready()`, whether it can be copied now; `recording()`; `take()`, which
 * gives `{ json, readers }` of the open song at once, `readers` being `store.later` of its audio; and `rows()`, the songs of the
 * store. `pick()` resolves to a folder. `tell(state, text)` fills the preferences, with one of COPIES. `warn(text)` shows one
 * sentence and takes it back when empty, and `ask(name)` offers to allow the folder again, or stops offering it without a name.
 */
export function createFolderCopies({ host, native = desktopCopies, pick, tell, warn, ask, storage = openCopyStore(), locks = navigator.locks, now = Date.now, later = setTimeout, cancel = clearTimeout }) {
  let on = false
  // Counts the choices of a folder. A copy that began before the last one is given up.
  let choice = 0
  // The changes that are in no copy yet: since when, and whether they are certain.
  let due
  let timer
  let jobs = Promise.resolve()
  let asked = false
  // The list of copies while the browser has no room to store it.
  let unstored

  const wait = (ms) => {
    cancel(timer)
    timer = later(() => due && enqueue(() => copy()), Math.max(0, ms))
  }
  function enqueue(job) {
    const result = jobs.then(job)
    jobs = result.catch(() => {})
    return result
  }
  const copies = async () => native ? (await native('status')).copies : unstored ?? (await storage.get('copies')) ?? []
  async function keep(list) {
    try {
      await storage.set('copies', list)
      unstored = undefined
    } catch {
      unstored = list
    }
  }
  // Without this note a file that a crash left behind stays in the folder, which harms nobody.
  const note = (value) => storage.set('writing', value).catch(() => {})

  /** Takes away what a page that ended in the middle left, or adds the copy that it had just finished. */
  async function tidy(folder) {
    const left = await storage.get('writing')
    if (!left || left.folder !== folder.id) return
    // Chrome writes beside the file until it is closed, and leaves that part too.
    await homeOf(folder, left).then((home) => home.removeEntry(`${left.part}.crswap`)).catch(() => {})
    if (await copyAt(folder, { inside: left.inside, name: left.part })) await (await homeOf(folder, left)).removeEntry(left.part)
    else if (left.copy) {
      const file = await (await copyAt(folder, left.copy))?.getFile()
      const list = await copies()
      const known = list.some(({ folder, inside, name }) => folder === left.folder && inside === left.inside && name === left.copy.name)
      if (file?.size === left.copy.size && !known) await keep([...list, { ...left.copy, modified: file.lastModified }])
    }
    await note(undefined)
  }

  const same = (a, b) => a.folder === b.folder && a.song === b.song && a.title === b.title && a.whole === b.whole

  /**
   * Keeps the newest copies of a song. Only a file that is still as it was written here is ever deleted. Its size and time alone do not
   * show that, so all of it is read before.
   */
  async function prune(folder, made, stop) {
    const list = await copies()
    const gone = new Set()
    let kept = 0
    for (const one of list.filter((x) => same(x, made)).sort((a, b) => b.time - a.time)) {
      try {
        const file = await (await copyAt(folder, one))?.getFile()
        const near = file && file.size === one.size && Math.abs(file.lastModified - one.modified) <= TIME_STEP_MS
        const sure = kept < KEEP && file?.lastModified === one.modified
        const ours = near && (sure || (await sumOf(file, stop)) === one.sum)
        if (ours && kept < KEEP) kept++
        else {
          if (ours) {
            // It may have been replaced while it was read.
            const still = await (await copyAt(folder, one))?.getFile()
            if (stop()) break
            if (still?.lastModified === file.lastModified && still.size === file.size) await (await homeOf(folder, one)).removeEntry(one.name)
          }
          gone.add(one)
        }
      } catch (error) {
        if (error instanceof Later) break
        // It is looked at again after the next copy.
        console.warn('An older copy could not be deleted', error)
      }
    }
    if (gone.size) await keep(list.filter((x) => !gone.has(x)))
  }

  /** Writes one file under a name of its own and renames it when all of it is there. */
  async function write(folder, { song, title, json, readers, time, inside }, lost, stop) {
    const { samples } = JSON.parse(new TextDecoder().decode(json))
    const read = (id, sides, frames) => async () => {
      const sample = await readers.get(id)?.().catch(() => {})
      if (sample?.channels.length !== sides || sample.channels[0].length !== frames) throw new Missing(id)
      return sample
    }
    const audio = new Map(samples.filter(({ id }) => !lost.has(id))
      .map(({ id, channels, frames }) => [id, { sides: channels, frames, read: read(id, channels, frames) }]))
    const { entries, totalSize } = archive(PROJECT_ENTRY, json, audio)
    if (native) {
      const token = await native('begin', { folder: folder.id, size: totalSize })
      try {
        await writeArchive(entries, totalSize, async (data, position) => {
          if (stop()) throw new Later()
          const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data
          for (let at = 0; at < bytes.length; at += PIECE) {
            if (stop()) throw new Later()
            await native('write', { token, position: position + at, bytes: bytes.slice(at, at + PIECE) })
          }
        })
        if (stop()) throw new Later()
        return await native('finish', { token, song, title, whole: !lost.size, time, stamp: stamp(time) })
      } catch (error) {
        await native('abort', { token }).catch(() => {})
        throw error
      }
    }
    const part = `bloodline-${crypto.randomUUID()}.part`
    // A file may have the name of the folder. The copy then lies beside it.
    const place = await homeOf(folder, { inside }, { create: true }).catch((error) => {
      if (error.name !== 'TypeMismatchError' && !(error instanceof TypeError)) throw error
      inside = undefined
      return folder.handle
    })
    const left = { folder: folder.id, ...(inside && { inside }), part }
    await note(left)
    let writable
    try {
      const handle = await place.getFileHandle(part, { create: true })
      writable = await handle.createWritable()
      await writeArchive(entries, totalSize, (data, position) => {
        if (stop()) throw new Later()
        return writable.write({ type: 'write', position, data })
      })
      await writable.close()
      writable = undefined
      const written = await handle.getFile()
      if (written.size !== totalSize) throw Error('the file came out too short')
      const sum = await sumOf(written, stop)
      const copy = { folder: folder.id, ...(inside && { inside }), song, title, whole: !lost.size, name: await freeName(place, title, time), size: totalSize, sum, time }
      await note({ ...left, copy })
      if ((await fileAt(place, copy.name)) !== undefined) throw Error('another program took its name')
      if (stop()) throw new Later()
      await handle.move(copy.name)
      const made = { ...copy, modified: (await handle.getFile()).lastModified }
      await keep([...(await copies()), made])
      await note(undefined)
      return made
    } catch (error) {
      await writable?.abort().catch(() => {})
      // If this fails, or the file has its new name already, `tidy` does the rest later.
      await place.removeEntry(part).then(() => note(undefined), () => {})
      throw error
    }
  }

  /** Which of the audio cannot be read, after a first file was missing. */
  async function findLost({ json, readers }, stop) {
    const lost = new Set()
    for (const { id, channels, frames } of JSON.parse(new TextDecoder().decode(json)).samples) {
      if (stop()) throw new Later()
      const sample = await readers.get(id)?.().catch(() => {})
      if (sample?.channels.length !== channels || sample.channels[0].length !== frames) lost.add(id)
    }
    return lost
  }

  const isEmpty = (json) => {
    const { project, samples } = JSON.parse(new TextDecoder().decode(json))
    return !project.tracks?.length && !samples.length
  }
  const naming = (json) => JSON.parse(new TextDecoder().decode(json)).project.name
  const taken = () => {
    const time = now()
    const { json, readers } = host.take()
    return { song: host.song(), title: copyTitle(naming(json)), json, readers, time }
  }

  function sayOn(folder, last) {
    const when = last && new Date(last.time).toLocaleTimeString([], { timeStyle: 'short' })
    tell(COPIES.on, `Songs that you work on are copied to “${short(folder.handle.name)}”.\n${last ? `Last copy: “${short(last.title)}” at ${when}.` : 'The first copy comes a minute after the last change.'}`)
  }

  function needAsk(folder) {
    tell(COPIES.ask, `No new copies: Bloodline has to be allowed to use\nthe folder “${short(folder.handle.name)}” again.`)
    if (!asked) ask(folder.handle.name)
    asked = true
  }

  /** The folder if it can be written to now. */
  async function usable() {
    const folder = native ? await native('status') : await storage.get('folder')
    on = !!folder?.on
    if (!on) return void tell(COPIES.off, '')
    if (native) return { id: folder.id, handle: { name: folder.name } }
    if ((await folder.handle.queryPermission({ mode: 'readwrite' })) === 'granted') return folder
    needAsk(folder)
  }

  /** Copies the open song, or one that was just left. */
  async function copy(left) {
    if (!on || (!left && !due)) return
    if (host.recording() || (!left && !host.ready())) return left ? undefined : wait(REST_MS)
    const mine = choice
    // One tab at a time writes and keeps the list.
    await locks.request(LOCK, async () => {
      let folder, song
      const stop = () => mine !== choice || host.recording()
      try {
        folder = await usable()
        if (!folder || mine !== choice) return
        if (!native) await tidy(folder).catch((error) => console.warn('What a crash left could not be removed yet', error))
        const before = (await copies()).filter((x) => x.folder === folder.id && x.song === (left?.song ?? host.song())).sort((a, b) => b.time - a.time)[0]
        if (before?.size > LARGE && now() - before.time < LARGE_MS) return left ? undefined : wait(before.time + LARGE_MS - now())
        if (!left) {
          if (!due) return
          if (!due.sure && !(await changedSince(before?.time ?? 0))) return void (due = undefined)
          // The song may have been changed or left while this waited.
          if (!due || !host.ready() || stop()) return wait(REST_MS)
        }
        song = left ?? taken()
        if (!left) due = undefined
        // An empty one would only push out what is worth more.
        if (isEmpty(song.json)) return
        const row = (await host.rows()).find(({ id }) => id === song.song)
        song.inside = row?.folder && copyTitle(row.folder)
        let made
        let lost = new Set()
        try {
          made = await write(folder, song, lost, stop)
        } catch (error) {
          if (!(error instanceof Missing)) throw error
          // One that was left may have been deleted since.
          if (left) return
          lost = await findLost(song, stop)
          made = await write(folder, song, lost, stop)
        }
        // The file is there and in the list. What is left can wait for the next copy, and another choice has said its own words.
        if (!native && !stop()) await prune(folder, made, stop)
        if (mine !== choice) return
        warn(lost.size ? `The copy of “${song.title}” is without ${lost.size} audio ${lost.size === 1 ? 'file' : 'files'} that ${native ? 'are missing' : 'this browser has lost'}. Complete copies from before stay in “${folder.handle.name}”.` : '')
        sayOn(folder, made)
      } catch (error) {
        const again = () => {
          if (!song || song.song === host.song()) due ??= { since: now(), sure: true }
        }
        if (error instanceof Later || mine !== choice) {
          if (!on) return
          again()
          return wait(REST_MS)
        }
        again()
        wait(LONGEST_WAIT_MS)
        await failed(error, folder, song)
      }
    })
  }

  async function changedSince(time) {
    const row = (await host.rows()).find(({ id }) => id === host.song())
    return !!row && row.changed >= time
  }

  /** Names what went wrong. The song itself is in the browser, and all earlier copies are still there. */
  async function failed(error, folder, song) {
    console.warn('A copy could not be written', error)
    if (native) {
      tell(COPIES.failed, `No new copy: ${error.message}.\nYour song is safe in Bloodline.`)
      return warn(`Your song is safe in Bloodline, but the copy failed because ${error.message}.`)
    }
    if (!folder) return warn(`The songs are not copied to your folder: ${error.message}.`)
    const allowed = await folder.handle.queryPermission({ mode: 'readwrite' }).catch(() => 'granted')
    if (allowed !== 'granted') return needAsk(folder)
    const [place, what] = [`“${short(folder.handle.name)}”`, song ? `“${short(song.title)}”` : 'The song']
    const why = error.name === 'QuotaExceededError' ? [`the disk with the folder ${place} is full`, 'Free some space there.']
      : error.name === 'NotFoundError' ? [`the folder ${place} was not found`, 'Connect its disk, or choose another folder.']
      : error.name === 'NotAllowedError' || error.name === 'NoModificationAllowedError' ? [`the folder ${place} cannot be written to`, 'Choose another folder.']
      : [`the folder ${place} gave an error (${error.message})`, 'Bloodline tries again.']
    tell(COPIES.failed, `No new copy: ${why[0]}.\n${why[1]}`)
    warn(`${what} was not copied: ${why[0]}. ${why[1]} The song is still ${wording('in this browser', 'saved here')}, and earlier copies stay.`)
  }

  /** Makes a copy soon, because the open song may have changed while no copy could be made. */
  function catchUp() {
    due ??= { since: now(), sure: false }
    wait(REST_MS)
  }

  return {
    async start() {
      const folder = await usable()
      if (!folder) return
      sayOn(folder, (await copies()).filter((x) => x.folder === folder.id).sort((a, b) => b.time - a.time)[0])
      catchUp()
    },

    /** Lets the person choose the folder. Call it right after a click. */
    async choose() {
      const handle = native ? await native('choose') : await pick()
      if (!handle) return
      if (!native) {
        const before = await storage.get('folder')
        const known = before && (await before.handle.isSameEntry(handle).catch(() => false))
        await storage.set('folder', { id: known ? before.id : crypto.randomUUID(), handle, on: true })
      }
      choice++
      on = true
      ask('')
      warn('')
      due = { since: now(), sure: false }
      sayOn({ handle })
      cancel(timer)
      await enqueue(() => copy())
    },

    /** Show the most recent copy of this song in the installed program. */
    async show(song = host.song()) {
      if (!await native('show', song)) throw Error('No copy of this song is in the current folder yet.')
    },

    // Check the bytes too. Another file can have the same name, and the original song can be gone.
    async original(file) {
      if (!native) return
      const possible = (await copies()).filter(copy => copy.name === file.name && copy.size === file.size)
      if (!possible.length) return
      const sum = await sumOf(file, () => false)
      const rows = await host.rows()
      const found = possible.find(copy => copy.sum === sum && rows.some(row => row.id === copy.song))
      if (!found) return
      const choice = await native('opening')
      if (choice === 0) return found.song
      if (choice === 2) return null
    },

    /** The handle of the browser folder, if there is one. */
    folder: async () => native ? undefined : (await storage.get('folder').catch(() => undefined))?.handle,

    /** Asks the browser for the folder again, or tries once more. Call it right after a click. */
    async again() {
      if (native) {
        if (!await usable()) return
        due ??= { since: now(), sure: true }
        return enqueue(() => copy())
      }
      const folder = await storage.get('folder')
      if (!folder?.on) return
      if ((await folder.handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return needAsk(folder)
      on = true
      ask('')
      due ??= { since: now(), sure: false }
      sayOn(folder)
      await enqueue(() => copy())
    },

    /** Copies no more. The files stay. */
    async stop() {
      choice++
      on = false
      due = undefined
      cancel(timer)
      if (native) await native('stop')
      else {
        const folder = await storage.get('folder')
        if (folder) await storage.set('folder', { ...folder, on: false })
      }
      ask('')
      warn('')
      tell(COPIES.off, '')
    },

    /** The open song was changed. */
    changed() {
      if (!on) return
      due ??= { since: now() }
      due.sure = true
      wait(Math.min(REST_MS, due.since + LONGEST_WAIT_MS - now()))
    },

    /** Call it when the open song is saved and another one is about to open. What was not copied yet is written while people work on. */
    leave() {
      cancel(timer)
      const last = on && due?.sure && !host.recording() && taken()
      due = undefined
      if (last) enqueue(() => copy(last))
    },

    /** Another song is open. */
    opened() {
      if (on) catchUp()
    },
  }
}

/**
 * Counts the time of work on each song in this tab since it was last saved to a file, and calls `remind` after an hour.
 * `storage` is `sessionStorage`, so that a reload does not begin again.
 */
export function createCopyReminder({ remind, storage, now = Date.now }) {
  let worked = {}
  let last = -Infinity
  try {
    worked = JSON.parse(storage.getItem('unsaved-work')) ?? {}
  } catch {}
  const keep = () => {
    try {
      storage.setItem('unsaved-work', JSON.stringify(worked))
    } catch {}
  }
  return {
    changed(song) {
      const time = now()
      if (time - last < PAUSE_MS) worked[song] = (worked[song] ?? 0) + time - last
      last = time
      if (worked[song] >= REMIND_MS) {
        worked[song] = 0
        remind()
      }
      keep()
    },
    saved(song) {
      worked[song] = 0
      keep()
    },
  }
}
