// "Find similar": has workers describe the built-in sounds and the files of the person's folders, keeps that in this browser, and
// tells the app which are nearest to a sound. See "Similar sounds" in docs/architecture.md.
import { lend, pull } from './wasm.js'
import { workerFault } from './late.js'

// A new way to describe sounds needs a new number, or the old descriptions stay.
const DATABASE = 'bloodline-alike-2'
const OLD_DATABASE = 'bloodline-alike-1'
// Files read at the same time.
const READERS = 2
// Longer files are read as a whole too, and nobody looks for them this way.
const MOST_BYTES = 60 * 2 ** 20
// The worker looks at 30 seconds.
const LONGEST_S = 31
const NEWS_MS = 400
// Descriptions stored in one go.
const BATCH = 50

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** What this browser keeps for each file: `{ size, date, words }`, with `words` null for one that is silent or cannot be read. */
export function openDescriptions() {
  let opened
  const items = async (mode) => {
    opened ??= (() => {
      const request = indexedDB.open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('items')
      return done(request).then((database) => {
        indexedDB.deleteDatabase(OLD_DATABASE)
        return database
      })
    })()
    return (await opened).transaction('items', mode).objectStore('items')
  }
  return {
    async all() {
      const store = await items('readonly')
      const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())])
      return new Map(keys.map((key, i) => [key, values[i]]))
    },
    async put(entries) {
      const store = await items('readwrite')
      await Promise.all(entries.map(([key, value]) => done(store.put(value, key))))
    },
  }
}

/** Sends a worker one message after another, and resolves to what it answers. */
function talk(start) {
  let worker
  let last = Promise.resolve()
  return (message, moved = []) => {
    const answer = last.then(() => new Promise((resolve, reject) => {
      worker ??= start()
      worker.onmessage = ({ data }) => (data.error === undefined ? resolve(data.result) : reject(Error(data.error)))
      worker.onerror = (event) => {
        worker.terminate()
        worker = undefined
        reject(Error(workerFault(event)))
      }
      worker.postMessage(message, moved)
    }))
    last = answer.catch(() => {})
    return answer
  }
}

const range = ({ rate, channels }, from = 0, dur = LONGEST_S) => {
  const at = Math.round(from * rate)
  return { rate, channels: channels.map((data) => data.slice(at, at + Math.round(Math.min(dur, LONGEST_S) * rate))) }
}

/**
 * `folders` is what `createSampleFolders` gives, `read(id)` resolves to a recording of the project and `decode(file)` to the audio of a file.
 */
export function createSimilar({ ui, folders, read, decode, report, storage = openDescriptions(), start = () => new Worker(new URL('./similar-worker.js', import.meta.url), { type: 'module' }) }) {
  // One worker makes the built-in sounds, one hears the files and one compares, so that none waits for another.
  const [make, hear, rank] = [talk(start), talk(start), talk(start)]
  let current
  // The descriptions by the name of a sound, and for which turn of its folder each was compared with the file.
  let kept
  const checked = new Map()

  let fresh = []
  function flush() {
    if (!fresh.length) return
    const entries = fresh
    fresh = []
    // Without room they are made again next time.
    storage.put(entries).catch(() => {})
  }
  function keep(key, about) {
    kept.set(key, about)
    fresh.push([key, about])
    if (fresh.length >= BATCH) flush()
  }

  const describe = (sample) => hear({ sample }, sample.channels.map((data) => data.buffer))

  /** Describes a sound unless that is known. Returns whether its description has changed. */
  async function learn({ key, id, stereo, number, costly, turn }) {
    const known = kept.get(key)
    if (id !== undefined) {
      if (known) return false
      const words = await make({ request: { id, bpm: 120, semitones: 0, stereo } })
      keep(key, { words })
      return true
    }
    if (known && (costly || checked.get(key) === turn)) return false
    // For a folder of this computer that tells size and date without reading the file.
    const file = await folders.file(number)
    const about = { size: file.size, date: costly ? 0 : file.lastModified }
    if (known?.size === about.size && known.date === about.date) {
      checked.set(key, turn)
      return false
    }
    let words = null
    if (file.size <= MOST_BYTES) {
      const sample = await decode(file).catch(() => undefined)
      if (sample) words = await describe(range(sample))
    }
    keep(key, { ...about, words })
    checked.set(key, turn)
    return true
  }

  /** What the sound of a request is like. */
  async function wanted({ sound, sample, offset, dur, plan, bpm, beats }, all) {
    if (sound != null) {
      const one = all.find((each) => each.index === sound)
      if (!one) throw Error('it is no longer in the list')
      await learn(one)
      return kept.get(one.key).words
    }
    if (plan?.length) return make({ request: { plan, bpm, beats } })
    const audio = await read(sample)
    if (!audio) throw Error('its recording is missing')
    return describe(range(audio, offset, dur))
  }

  function stop() {
    current = undefined
    flush()
  }

  /** Request 400: starts the search that the app describes in `app_similar_ask`, or stops with 0. */
  async function search(turn) {
    stop()
    if (!turn) return
    const mine = current = {}
    const { exports: x, handle, wake } = ui()
    const { of, sounds, first } = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_similar_ask(handle, ptr, n))) || '{}')
    if (!of) return
    // `words` are how many sounds are known, how many there are, whether that is all, and the nearest by their numbers. `spots` has how
    // far each of those is, and how many octaves it is longer and brighter.
    const tell = (words = [], spots = []) => {
      if (current !== mine) return
      if (!lend(x, [Float64Array.from(words), Float64Array.from(spots)], (...parts) => x.app_similar_found(handle, turn, ...parts))) current = undefined
      wake()
    }
    try {
      const saved = kept ? undefined : await storage.all().catch(() => new Map())
      kept ??= saved
      const all = sounds.map((one) => ({ ...one, key: `built-in:${one.id}`, ready: true }))
      for (const file of await folders.files()) all.push({ index: first + file.number, ...file })
      const want = await wanted(of, all)
      if (current !== mine) return
      if (!want) throw Error('it is silent or could not be read')

      const others = all.filter((one) => one.index !== of.sound && (one.ready || kept.has(one.key)))
      others.forEach((one, at) => { one.at = at })
      let rows = others.filter((one) => kept.has(one.key)).map((one) => [one.at, kept.get(one.key).words])
      let heard = rows.length
      const send = async (ended) => {
        const found = await rank({ rows: rows.splice(0), want, most: 30 })
        tell([heard, others.length, ended ? 1 : 0, ...found.map(([at]) => others[at].index)], found.flatMap(([, ...spot]) => spot))
      }
      await rank({ count: others.length, rows: [] })
      await send(false)

      let told = Date.now()
      const work = async (queue) => {
        for (const one of queue) {
          if (current !== mine) return
          const news = !kept.has(one.key)
          // One that has gone or cannot be made stays out, and is tried again next time.
          const changed = await learn(one).catch(() => false)
          if (current !== mine) return
          if (news) heard++
          if (changed) rows.push([one.at, kept.get(one.key).words])
          if (rows.length && Date.now() - told >= NEWS_MS) {
            told = Date.now()
            await send(false)
          }
        }
      }
      const files = others.filter((one) => one.number !== undefined && one.ready).values()
      await Promise.all([work(others.filter((one) => one.id !== undefined)), ...Array.from({ length: READERS }, () => work(files))])
      if (current !== mine) return
      flush()
      await send(true)
    } catch (error) {
      if (current !== mine) return
      tell()
      report(`Nothing similar was looked for: ${error.message}.`)
    }
  }

  return { search, stop }
}
