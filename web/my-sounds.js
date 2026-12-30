// The sounds a person keeps for all songs. The app holds the list and checks it; this stores it with its recordings in this
// browser, apart from the songs, and moves it to and from files. See "Own sounds" in docs/architecture.md.
import { pack, PROJECT_ENTRY, unpack } from './bundle.js'
import { addTracks } from './exchange.js'

export const SOUNDS_FILE = /\.bloodsounds$/i
const SOUNDS_ENTRY = 'sounds.json'
const LIST_KEY = 'list'

const parse = (json) => JSON.parse(new TextDecoder().decode(json))
const encode = (value) => new TextEncoder().encode(JSON.stringify(value))

function sameBytes(a, b) {
  return a?.length === b?.length && (a ?? []).every((byte, i) => byte === b[i])
}

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function openDatabase() {
  const request = indexedDB.open('bloodline-sounds', 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore('list')
    request.result.createObjectStore('audio')
  }
  return done(request)
}

/** The storage: the list as bytes of JSON, and samples `{ rate, channels }` by id. */
export function openSoundStore() {
  let opened
  const database = () => (opened ??= openDatabase())
  return {
    list: async () => done((await database()).transaction('list').objectStore('list').get(LIST_KEY)),
    audio: async (id) => done((await database()).transaction('audio').objectStore('audio').get(id)),

    /** Writes all of it or nothing. False if the stored list is not `before` any more. */
    async write(before, json, samples) {
      const listed = new Set(parse(json).samples.map(({ id }) => id))
      const tx = (await database()).transaction(['list', 'audio'], 'readwrite')
      const finished = new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      const [list, audio] = [tx.objectStore('list'), tx.objectStore('audio')]
      let current = true
      const stored = list.get(LIST_KEY)
      stored.onsuccess = () => {
        current = sameBytes(stored.result, before)
        if (!current) return
        list.put(json, LIST_KEY)
        for (const [id, sample] of samples) audio.put(sample, id)
        const keys = audio.getAllKeys()
        keys.onsuccess = () => {
          for (const id of keys.result) if (!listed.has(id)) audio.delete(id)
        }
      }
      await finished
      return current
    },
  }
}

const explain = (error) => (error?.name === 'QuotaExceededError' ? 'the browser has no storage space left for this site' : error?.message)

/**
 * Connects the sounds of the app to storage and files. `app` has `json()`, `fresh()` and `load(json, add)` for `app_sounds`,
 * `app_sounds_audio` and `app_sounds_load`; `recording(id)` resolves to audio of the song; `song(id)` gives what `addTracks` needs to bring the recordings of a sound into
 * the song and place it.
 */
export function createMySounds({ app, recording, song, enqueue, status, report, download, storage = openSoundStore() }) {
  // The list in storage, and the one the app goes back to when a change cannot be stored.
  let stored
  let good
  let readable = false
  // Changes made before a failure build on what is gone, so they are dropped with it.
  let generation = 0
  let jobs = Promise.resolve()
  function next(job) {
    const result = jobs.then(job)
    jobs = result.catch(() => {})
    return result
  }

  function goBack(text) {
    generation++
    if (good) app.load(good, false)
    report(text)
  }

  /** Stores the app's list. `read(id)` gives the audio of a recording that is new in it. */
  function keep(read, lost) {
    const mine = generation
    const json = app.json()
    const fresh = app.fresh()
    // Read at once: the song may be replaced before it is this change's turn.
    const reads = []
    for (let i = 0; i < fresh.length; i += 2) reads.push([fresh[i], Promise.resolve(read(fresh[i + 1])).catch(() => null)])
    return next(async () => {
      if (mine !== generation) return
      if (!readable) return goBack('The sound was not kept, because the sounds of this browser cannot be read.')
      try {
        const samples = new Map()
        for (const [id, reading] of reads) {
          const sample = await reading
          if (sample) samples.set(id, sample)
        }
        const missing = reads.length - samples.size
        if (missing && !lost) return goBack('The sound was not saved: one of its recordings is missing from storage.')
        if (!(await storage.write(stored, json, samples))) {
          stored = await storage.list()
          good = stored
          return goBack('Your sounds were changed in another tab. They are up to date now, so try that again.')
        }
        stored = json
        good = json
        if (missing) lost(missing)
      } catch (error) {
        goBack(`Your sounds could not be stored: ${explain(error)}. The last change was taken back.`)
      }
    })
  }

  async function read(file) {
    const { json, samples } = await unpack(SOUNDS_ENTRY, file, PROJECT_ENTRY, 'This file holds a whole song, not sounds. Open it instead.')
    let listed
    try {
      listed = parse(json).samples
    } catch {}
    if (!Array.isArray(listed)) throw Error('It is damaged.')
    for (const item of listed) {
      const sample = samples.get(item?.id)
      if (!sample) continue
      const { rate, channels } = sample
      if (item.rate !== rate || item.channels !== channels.length || item.frames !== channels[0].length) throw Error('It is damaged (its audio does not match its sounds).')
    }
    return { json, samples }
  }

  function open(file) {
    enqueue(async () => {
      status(`Reading ${file.name}…`)
      let sounds
      try {
        sounds = await read(file)
      } catch (error) {
        throw Error(`${file.name} was not opened. ${error.message}`)
      } finally {
        status('')
      }
      // The app says what came in, or what is wrong with sounds it refuses.
      if (!app.load(sounds.json, true)) return
      await keep((id) => sounds.samples.get(id), (count) => report(`${file.name} lacks ${count} of its recordings, so parts of its sounds are silent.`))
    })
  }

  async function packAll() {
    const json = app.json()
    const samples = new Map()
    const { samples: listed } = parse(json)
    for (const { id } of listed) {
      const sample = await storage.audio(id)
      if (sample) samples.set(id, sample)
    }
    return { file: await pack(SOUNDS_ENTRY, json, samples), missing: listed.length - samples.size }
  }

  let picker
  return {
    /** Gives the app the stored sounds. */
    start: () => next(async () => {
      good = app.json()
      try {
        stored = await storage.list()
      } catch (error) {
        return report(`Your own sounds could not be read: ${explain(error)}. New ones cannot be kept.`)
      }
      generation++
      if (stored && !app.load(stored, false)) return report('Your own sounds could not be read. They are kept, but new ones cannot be saved.')
      if (stored) good = stored
      readable = true
    }),

    /** Stores a change made in the app, with recordings of the song. */
    keep: () => keep(recording),

    /** Brings the recordings of a sound into the song. The app then places the sound. */
    use: (id) => enqueue(async () => {
      await jobs
      const { sounds, samples } = parse(app.json())
      const sound = sounds.find((one) => one.id === id)
      if (!sound) return
      const wanted = new Set(sound.devices.flatMap((device) => device.samples))
      const listed = samples.filter((item) => wanted.has(item.id))
      status(`Getting the recordings of “${sound.name}”…`)
      let refused = false
      try {
        const audio = new Map()
        for (const item of listed) {
          const sample = await storage.audio(item.id).catch(() => null)
          if (sample) audio.set(item.id, sample)
        }
        status('')
        const target = song(id)
        const add = (json, pairs) => {
          const placed = target.add(json, pairs)
          refused = !placed
          return placed
        }
        await addTracks({ json: encode({ samples: listed }), samples: audio }, { ...target, add })
      } catch (error) {
        // The app says why it refuses, or has been asked for something else.
        if (!refused) {
          status('')
          throw Error(`“${sound.name}” was not used. ${error.message}`)
        }
      }
    }),

    /** All sounds for a backup, null without any. */
    async file() {
      await jobs
      return parse(app.json()).sounds.length ? (await packAll()).file : null
    },

    /** Saves all sounds to a file. */
    save: () => enqueue(async () => {
      await jobs
      const { file, missing } = await packAll()
      download(file, 'My sounds.bloodsounds')
      if (missing) report(`${missing} recordings of your sounds are missing from storage and could not be put into the file.`)
    }),

    /** Lets the person choose a file of sounds to add. */
    choose() {
      if (!picker) {
        picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.bloodsounds' })
        picker.addEventListener('change', () => {
          const [file] = picker.files
          picker.value = ''
          if (file) open(file)
        })
      }
      picker.click()
    },

    open,
  }
}
