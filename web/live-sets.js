// Finds all Ableton Live sets below a folder or on the computer, reads them one after the other and tells the app what is
// there and what is missing. See "Looking through many sets" in docs/architecture.md.
import { byFit, fit, foldersOf, placeIn, projectOf, secondsOf, unpackSet } from './live-set.js'
import { lend } from './wasm.js'

const AUDIO = /\.(wav|wave|bwf|aif|aiff|aifc|flac|mp3|ogg|oga|opus|m4a|m4b|mp4)$/i
// Live keeps `Backup/Song [2021-03-04 123456].als` beside `Song.als`.
const COPY = /^(.*) \[\d{4}-\d\d-\d\d \d{6}\]$/
const NEWS_MS = 150
// Rows in one message to the app.
const NEWS_ROWS = 500
// As many as the app takes.
const MAX_SETS = 20000
const MAX_DEPTH = 60
// A long list of files lets the page draw this often.
const TURN_MS = 100
// Two files differ if one plays this much longer, in seconds.
const SAME_SECONDS = 0.05
// Reading takes a second at most, so this one hangs.
const PATIENCE_MS = 60000
// A set that is smaller unpacked leaves little memory behind.
const BIG = 32 * 1024 * 1024
const MAX_FILE = 128 * 1024 * 1024
const FIRST_OUT = 1024 * 1024

const split = (path) => path.normalize('NFC').split(/[\\/]/).filter(Boolean)
const day = (time) => {
  const d = new Date(time)
  return time > 0 ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : ''
}

/** What a set holds, as `app_live_summary` says it. `make` returns the exports of a new app.wasm. `plugins` is JSON in bytes. */
export function createSummary(make) {
  let x
  return async (file, plugins) => {
    const xml = await unpackSet(file)
    x ??= make()
    try {
      const text = lend(x, [xml, plugins], (xmlAt, xmlSize, listAt, listSize) => {
        for (let size = FIRST_OUT; ; ) {
          const out = x.blood_alloc(size, 16) >>> 0
          if (!out) throw Error('there is not enough memory')
          const need = x.app_live_summary(xmlAt, xmlSize, listAt, listSize, out, size) >>> 0
          const text = need <= size ? new TextDecoder().decode(new Uint8Array(x.memory.buffer, out, need)) : ''
          x.blood_free(out, size)
          if (need <= size) return text
          size = need
        }
      })
      // The memory of a module never shrinks.
      if (xml.length > BIG) x = undefined
      return JSON.parse(text)
    } catch (error) {
      // What a trap leaves behind cannot be trusted.
      x = undefined
      throw error instanceof WebAssembly.RuntimeError ? Error('it is damaged or too large') : error
    }
  }
}

/** The audio files of all folders that were looked through, by name, so that thousands of questions need no reading. */
export class FileIndex {
  #byName = new Map()
  // The parts of each folder, which thousands of files share.
  #folders = new Map()

  /** `source` is a file, or a handle of one. */
  add(folder, name, source) {
    const key = name.normalize('NFC').toLowerCase()
    let own = this.#folders.get(folder)
    if (!own) this.#folders.set(folder, (own = foldersOf(folder)))
    const same = this.#byName.get(key)
    if (same) same.push({ folder, own, source })
    else this.#byName.set(key, [{ folder, own, source }])
  }

  /** The folder with the set of this file. Two copies could both be the one, so then there is none. */
  async #homeOf(set) {
    const right = []
    for (const entry of this.#byName.get(set.name.normalize('NFC').toLowerCase()) ?? []) {
      if ((await fileOf(entry.source).catch(() => undefined))?.size === set.size) right.push(entry.folder)
    }
    return right.length === 1 ? right[0] : undefined
  }

  /**
   * The file for each of `wanted`, or undefined. `set` is the file of the set. `onUnsure` gets a wanted file, the folder of one that
   * has only its name, and that file. With `onPlaced` the user chose this folder for the set: a file that lies at the right
   * place in it is then taken if nothing speaks against it, and `onPlaced` gets the wanted file.
   */
  async search(wanted, { set, onUnsure = () => {}, onPlaced } = {}) {
    const home = set && (await this.#homeOf(set))
    const others = new Map()
    const files = await Promise.all(wanted.map((file) => this.find(file, home, (place, other) => others.set(file, { place, other }))))
    if (onPlaced) await this.#takePlaced(wanted, files, others, onPlaced)
    for (const [file, { place, other }] of others) onUnsure(file, place, other)
    return files
  }

  /** Only a `Samples` folder was chosen, which does not say of which project it is. Most files must be there, and as long as they were. */
  async #takePlaced(wanted, files, others, onPlaced) {
    const projects = new Map()
    for (const [file, { place, other }] of others) {
      const own = foldersOf(place)
      const project = file.size ? undefined : placeIn(own, foldersOf(file.path).slice(0, -1))
      if (project === undefined) continue
      if (!projects.has(project)) projects.set(project, { below: `${project}/${own[0]}/`, taken: [] })
      const seconds = file.seconds && (await secondsOf(other))
      if (!seconds || Math.abs(seconds - file.seconds) < SAME_SECONDS) projects.get(project).taken.push(file)
    }
    if (projects.size !== 1) return
    const [{ below, taken }] = projects.values()
    const all = wanted.filter((file) => foldersOf(file.path).join('/').startsWith(below))
    if (taken.length * 2 <= all.length) return
    for (const file of taken) {
      files[wanted.indexOf(file)] = others.get(file).other
      others.delete(file)
      onPlaced(file)
    }
  }

  /** The file that fits best by `fit`, which also explains `home`. `onUnsure` gets the folder of one that has only the name, and it. */
  async find({ path, size, seconds }, home, onUnsure = () => {}) {
    const wanted = foldersOf(path)
    const own = home === undefined ? undefined : foldersOf(projectOf(home))
    const found = (this.#byName.get(wanted.pop()) ?? []).map((entry) => ({ entry, ...fit(entry.own, wanted, own) }))
    found.sort(byFit)
    // Among those that fit equally well the size decides, or how near they are, or the length.
    const equal = found.filter((one) => one.sure && one.matched === found[0].matched)
    if (equal.length > 1) for (const { entry } of equal) entry.size ??= (await fileOf(entry.source).catch(() => undefined))?.size
    let right = size && equal.length > 1 && equal.find(({ entry }) => entry.size === size)
    let nearest = equal.filter((one) => one.near === equal[0].near && one.entry.size !== undefined)
    const alike = () => nearest.every(({ entry }) => entry.size === nearest[0].entry.size)
    if (!right && !alike() && seconds) {
      const long = await Promise.all(nearest.map(async ({ entry }) => secondsOf(await fileOf(entry.source).catch(() => undefined))))
      nearest = nearest.filter((_, i) => Math.abs(long[i] - seconds) < SAME_SECONDS)
      right = nearest[0]
    }
    // Several libraries have a `Kicks/Kick 01.wav`: if they differ, only the user can say which one it is.
    const unclear = !right && equal.length > 1 && !(nearest.length && alike())
    for (const { entry, ...one } of right ? [right, ...found] : found) {
      const sure = one.sure && !unclear
      if (!sure && (!size || (entry.size ?? size) !== size)) continue
      const file = await fileOf(entry.source).catch(() => undefined)
      entry.size = file?.size
      if (file && (sure || file.size === size)) return file
    }
    for (const { entry } of found) {
      const file = await fileOf(entry.source).catch(() => undefined)
      if (!file) continue
      onUnsure(entry.folder, file)
      return
    }
  }
}

/**
 * Reads the names of all files, as `walk` or `listed` give them. `goOn` gets their number now and then, and says false to stop
 * with what is there.
 */
export async function indexOf(files, goOn = () => true) {
  const index = new FileIndex()
  let count = 0
  let next = performance.now()
  try {
    for await (const { folder, name, source } of files) {
      // What Live and macOS keep beside a recording.
      if (/\.asd$/i.test(name) || name.startsWith('._')) continue
      index.add(folder, name, source)
      count++
      if (performance.now() < next) continue
      if (!goOn(count)) break
      await new Promise((resolve) => setTimeout(resolve))
      next = performance.now() + TURN_MS
    }
  } catch (error) {
    throw Error(`The folder could not be read: ${error.message}`)
  }
  return index
}

const fileOf = async (source) => (source.getFile ? source.getFile() : source)

/** Every file below a folder handle as `{ folder, name, source }`. A folder inside that cannot be read is left out. */
export async function* walk(root) {
  const open = [[root, root.name || '', 0]]
  while (open.length) {
    const [handle, folder, depth] = open.pop()
    try {
      for await (const entry of handle.values()) {
        if (entry.kind === 'file') yield { folder, name: entry.name, source: entry }
        else if (depth < MAX_DEPTH) open.push([entry, `${folder}/${entry.name}`, depth + 1])
      }
    } catch (error) {
      if (handle === root) throw error
      if (!(error instanceof DOMException) && !error?.name?.endsWith('Error')) throw error
    }
  }
}

/** The same for browsers that hand over a list of all files. */
export function* listed(files) {
  for (const file of files) {
    const names = (file.webkitRelativePath || file.name).split('/')
    yield { folder: names.slice(0, -1).join('/'), name: file.name, source: file }
  }
}

/** Where a file would be if the folder of its project was moved as a whole, also under another name. */
function movedWith(path, folder) {
  const names = path.split(/[\\/]/)
  const last = names.lastIndexOf(split(folder).at(-1))
  const at = last >= 0 ? last : names.lastIndexOf('Samples') - 1
  return at >= 0 && at < names.length - 1 ? [folder, ...names.slice(at + 1)].join('/') : undefined
}

/**
 * `send` gets news for `app_live_sets`. `companion()` is the companion app, if it is there, and `plugins()` its plugins as
 * JSON in bytes. `onAsk` is called while the companion asks the user. `start` makes a worker that reads sets, `parallel` says how many at once.
 */
export function createLiveSets({ send, onAsk, companion = () => undefined, plugins = () => new Uint8Array(0), start = () => new Worker(new URL('./live-sets-worker.js', import.meta.url), { type: 'module' }), parallel = Math.min(3, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) >> 1)), patience = PATIENCE_MS }) {
  const index = new FileIndex()
  const rows = []
  const queue = []
  // Sets by folder, name, size and day, with the look that found them: a folder may be looked through twice.
  const known = new Map()
  // By the path without the date: the set itself, and its copies.
  const originals = new Map()
  const copies = new Map()
  let withCopies = false
  // Which files are there, by path and size.
  let there = new Map()

  let looks = 0
  let looking = 0
  let places = 0
  let onComputer = false
  let again = false
  let stopped = false
  let goOn = () => {}
  let gate = Promise.resolve()
  const workers = new Set()
  // Workers without a set to read, while more may come: a new one has to load the app first.
  const idle = []
  let reading = 0

  const changed = new Set()
  let timer
  function news() {
    timer ??= setTimeout(() => {
      timer = undefined
      const some = [...changed].sort((a, b) => a - b).slice(0, NEWS_ROWS)
      for (const at of some) changed.delete(at)
      send({ rows: some.map((at) => ({ at, row: rows[at].row })), waiting: queue.length + reading, looking: looking > 0, stopped, places })
      if (changed.size) news()
    }, NEWS_MS)
  }
  const tell = (entry) => {
    changed.add(entry.at)
    news()
  }

  function addRow(found, copy) {
    if (rows.length >= MAX_SETS) return
    const { folder, name, time } = found
    const entry = { ...found, at: rows.length, files: [], row: { name, folder, time, day: day(time), copies: 0, copy } }
    rows.push(entry)
    queue.push(entry)
    tell(entry)
    read()
    return entry
  }

  function addSet(found, look) {
    const names = split(found.folder)
    const same = `${names.at(-1)}/${found.name}|${found.size}|${Math.floor(found.time / 1000)}`
    if ((known.get(same) ?? look) !== look) return
    known.set(same, look)
    const original = names.at(-1)?.toLowerCase() === 'backup' && COPY.exec(found.name)?.[1]
    if (original) {
      const key = `${names.slice(0, -1).join('/')}/${original}`.toLowerCase()
      if (!copies.has(key)) copies.set(key, [])
      copies.get(key).push(found)
      const entry = originals.get(key)
      if (entry) {
        entry.row.copies++
        tell(entry)
      }
      if (withCopies) addRow(found, true)
      found.listed = withCopies
      return
    }
    const key = `${names.join('/')}/${found.name}`.toLowerCase()
    const entry = addRow(found, false)
    if (!entry) return
    entry.row.copies = copies.get(key)?.length ?? 0
    originals.set(key, entry)
  }

  /** Where only copies are left, the newest stands for the set. */
  function promoteCopies() {
    for (const [key, all] of copies) {
      if (originals.has(key)) continue
      const newest = all.reduce((a, b) => (b.time > a.time ? b : a))
      const entry = rows.find((one) => one.source === newest.source) ?? addRow(newest, false)
      if (!entry) return
      newest.listed = true
      entry.row.copy = false
      entry.row.copies = all.length - 1
      originals.set(key, entry)
      tell(entry)
    }
  }

  async function look(files) {
    const mine = ++looks
    looking++
    news()
    try {
      for await (const { folder, name, source } of files) {
        if (stopped) await gate
        if (name.startsWith('._')) continue
        if (/\.als$/i.test(name)) {
          const file = await fileOf(source).catch(() => undefined)
          if (file) addSet({ folder, name: name.slice(0, -4), size: file.size, time: file.lastModified, source }, mine)
        } else if (AUDIO.test(name)) index.add(folder, name, source)
      }
    } finally {
      looking--
      places++
      promoteCopies()
      rest()
      checkAgain()
      news()
    }
  }

  async function lookOnComputer() {
    const app = companion()
    if (!app?.sets || onComputer) return
    const mine = ++looks
    onComputer = true
    looking++
    news()
    try {
      await app.findSets((files) => {
        for (const { path, size, time } of files) {
          const at = path.lastIndexOf('/')
          addSet({ folder: path.slice(0, at), name: path.slice(at + 1, -4), size, time, source: onDisk(path, size) }, mine)
        }
      }, onAsk)
      places++
    } finally {
      onComputer = false
      looking--
      promoteCopies()
      rest()
      news()
    }
  }

  const onDisk = (path, size) => ({
    path,
    async getFile() {
      if (size > MAX_FILE) throw Error('the set is too large')
      const app = companion()
      if (!app) throw Error('the companion app is not running')
      const file = await app.file(path)
      return new File([await file.arrayBuffer()], file.name)
    },
  })

  /** A search for the import of one set: beside the set if it was moved with its files, then in all folders. */
  const searchFor = (from) => (wanted, { set, onUnsure = () => {} } = {}) => {
    const same = from ? [from] : rows.filter((one) => set && `${one.name}.als` === set.name && one.size === set.size)
    // Two copies of the set could both be the one.
    const entry = same.length === 1 ? same[0] : undefined
    return Promise.all(
      wanted.map(async (file) => {
        const app = entry?.source.path && companion()
        const path = app?.files && movedWith(file.path, projectOf(entry.folder))
        return (path && (await app.file(path).catch(() => undefined))) || index.find(file, entry?.folder, (place, other) => onUnsure(file, place, other))
      }),
    )
  }

  function isThere(file, entry) {
    const app = companion()
    const key = `${file.size} ${file.path} ${entry.folder}`
    if (!there.has(key)) {
      const search = async () => (app?.files && !!(await app.file(file.path).catch(() => undefined))) || !!(await searchFor(entry)([file]))[0]
      there.set(key, search())
    }
    return there.get(key)
  }

  async function check(entry) {
    const found = await Promise.all(entry.files.map((file) => isThere(file, entry)))
    entry.row.there = found.filter(Boolean).length
    entry.row.missing = found.length - entry.row.there
    tell(entry)
  }

  /** What was missing may lie in the folder that came last. */
  function checkAgain() {
    there = new Map()
    for (const entry of rows) if (entry.row.missing) check(entry)
  }

  /** Reads sets until none is waiting. Each reader has a worker of its own. */
  async function reader() {
    let worker = idle.pop()
    const end = () => {
      worker?.terminate()
      workers.delete(worker)
      worker = undefined
    }
    while (!stopped && queue.length) {
      const entry = queue.shift()
      let answer
      try {
        const file = await fileOf(entry.source)
        if (!worker) workers.add((worker = start()))
        answer = await ask(worker, { file, plugins: plugins() })
      } catch (error) {
        answer = { why: error.message || 'the file could not be opened', broken: true }
      }
      if (answer.stopped) {
        queue.unshift(entry)
        break
      }
      if (answer.broken) end()
      const { files = [], plugins: missing, ...rest } = answer.summary ?? { why: answer.why }
      entry.files = files
      Object.assign(entry.row, rest, missing && { plugins: missing })
      await check(entry)
      entry.row.read = true
      tell(entry)
    }
    if (stopped || !worker) return end()
    idle.push(worker)
    rest()
  }

  /** Lets go of the workers once no set can come. */
  function rest() {
    if (looking || queue.length) return
    for (const worker of idle.splice(0)) {
      worker.terminate()
      workers.delete(worker)
    }
  }

  function ask(worker, message) {
    return new Promise((resolve) => {
      const late = setTimeout(() => resolve({ why: 'reading it takes too long', broken: true }), patience)
      const done = (answer) => {
        clearTimeout(late)
        resolve(answer)
      }
      worker.onmessage = ({ data }) => done(data)
      worker.onerror = (event) => {
        event.preventDefault?.()
        done({ why: 'it is damaged or too large', broken: true })
      }
      worker.stop = () => done({ stopped: true })
      worker.postMessage(message)
    })
  }

  function read() {
    while (!stopped && reading < parallel && queue.length) {
      reading++
      reader().finally(() => {
        reading--
        news()
        if (queue.length && !stopped) read()
      })
    }
  }

  return {
    /** Looks through files as `walk` or `listed` give them. */
    look,
    lookOnComputer,
    /** Stops looking and reading, or goes on where it was. */
    async stop(on) {
      if (on === stopped) return
      stopped = on
      news()
      if (on) {
        gate = new Promise((resolve) => (goOn = resolve))
        // The companion starts from the beginning later, which finds nothing twice.
        again = onComputer
        if (onComputer) companion()?.stopSets().catch(() => {})
        for (const worker of workers) worker.stop?.()
        for (const worker of idle.splice(0)) worker.terminate(), workers.delete(worker)
        return
      }
      goOn()
      read()
      if (again) return lookOnComputer()
    },
    /** Lists the copies that Live saved as well. */
    readCopies() {
      if (withCopies) return
      withCopies = true
      for (const all of copies.values()) for (const found of all) if (!found.listed) (found.listed = true), addRow(found, true)
      news()
    },
    /** The file of a row, and where to look for its recordings. */
    async open(at) {
      const entry = rows[at]
      if (!entry) return
      const file = await fileOf(entry.source)
      return { file, search: searchFor(entry) }
    },
    /** Looks in all folders for recordings. */
    search: searchFor(),
  }
}
