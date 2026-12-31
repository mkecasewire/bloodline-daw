// The sounds a person keeps for all songs. The app holds the list and checks it; this stores it with its recordings in this
// browser, apart from the songs, and moves it to and from files. See "Own sounds" in docs/architecture.md.
import { wording } from './desktop.js'
import { needsConversion } from './audio.js'
import { addTracks, sameAudio } from './exchange.js'
import { packSounds, readSounds } from './sound-file.js'
import { planSamples, planSeconds } from './wasm.js'
import { convertChannels } from './wav.js'

// The ids of sounds in the preview player go down from here, below those of the built-in ones and never in the project.
const FIRST_ID = -(2 ** 31)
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

const explain = (error) => (error?.name === 'QuotaExceededError' ? wording('the browser has no storage space left for this site', 'Bloodline has no storage space left') : error?.message)

/** The list with other recordings in place of some, by id. A recording that this leaves twice is listed once. */
function rename(json, known) {
  const list = parse(json)
  if (!list.samples.some(({ id }) => known.has(id))) return json
  const name = (id) => known.get(id) ?? id
  for (const sound of list.sounds) for (const device of sound.devices) device.samples = device.samples.map(name)
  const samples = new Map()
  for (const item of list.samples) samples.set(name(item.id), { ...item, id: name(item.id) })
  return encode({ ...list, samples: [...samples.values()] })
}

const sameItem = (a, b) => ['name', 'rate', 'channels', 'frames'].every((key) => a[key] === b[key])

/**
 * Connects the sounds of the app to storage and files. `app` has `json()`, `fresh()`, `load(json)`, `chosen()`, `open(json)`,
 * `plan()`, `heard()` and `same(id, known)` for the `app_sounds` functions; `recording(id)` resolves to audio of the song;
 * `song(id)` gives what `addTracks` needs to bring the recordings of a sound into the song and place it. `make` runs
 * `render-worker.js`, `rate()` is that of the audio output, `engine()` resolves to the exports of an engine, `preview()` the preview player, and `select()` lets it go back to
 * the chosen file.
 */
export function createMySounds({ app, recording, song, enqueue, status, report, download, make, rate, engine, preview, select, storage = openSoundStore() }) {
  // The list in storage, and the one the app goes back to when a change cannot be stored.
  let stored
  let good
  let readable = false
  // Changes made before a failure build on what is gone, so they are dropped with it.
  let generation = 0
  // Recordings that turned out to be here already, by their id in changes made before that was known.
  const known = new Map()
  let jobs = Promise.resolve()
  function next(job) {
    const result = jobs.then(job)
    jobs = result.catch(() => {})
    return result
  }

  function goBack(text) {
    generation++
    known.clear()
    if (good) app.load(good)
    report(text)
  }

  /** Of the recordings in `samples`, those that are stored already or stand there twice: a Map of its id to the other. */
  async function findKnown(items, samples, fromFile = false) {
    const found = new Map()
    const candidates = stored ? parse(stored).samples : []
    for (const item of items) {
      const sample = samples.get(item.id)
      if (!sample) continue
      for (const other of candidates) {
        if (!sameItem(item, other)) continue
        // A file can reuse a library id for an unrelated take. Never compare that take with itself.
        const local = fromFile ? undefined : samples.get(other.id)
        const audio = local ?? (await storage.audio(other.id).catch(() => null))
        if (audio && (await sameAudio(sample, audio))) {
          found.set(item.id, other.id)
          break
        }
      }
      if (!fromFile && !found.has(item.id)) candidates.push(item)
    }
    return found
  }

  /** Stores the app's list. `read(id)` gives the audio of a recording that is new in it. */
  function keep(read, lost) {
    const mine = generation
    let json = app.json()
    const fresh = app.fresh()
    // Read at once: the song may be replaced before it is this change's turn.
    const reads = []
    for (let i = 0; i < fresh.length; i += 2) reads.push([fresh[i], Promise.resolve(read(fresh[i + 1])).catch(() => null)])
    return next(async () => {
      if (mine !== generation) return
      if (!readable) return goBack('The sound was not kept, because your saved sounds cannot be read.')
      try {
        const samples = new Map()
        for (const [id, reading] of reads) {
          const sample = await reading
          if (sample) samples.set(id, sample)
        }
        const missing = reads.length - samples.size
        if (missing && !lost) return goBack('The sound was not saved: one of its recordings is missing from storage.')
        const found = await findKnown(parse(json).samples, samples)
        for (const id of found.keys()) samples.delete(id)
        json = rename(json, new Map([...known, ...found]))
        if (!(await storage.write(stored, json, samples))) {
          stored = await storage.list()
          good = stored
          return goBack(wording('Your sounds were changed in another tab. They are up to date now, so try that again.', 'Your sounds changed elsewhere. Try again.'))
        }
        stored = json
        good = json
        for (const [id, other] of found) {
          known.set(id, other)
          app.same(id, other)
        }
        if (missing) lost(missing)
      } catch (error) {
        goBack(`Your sounds could not be stored: ${explain(error)}. The last change was taken back.`)
      }
    })
  }

  // The audio of the open file, by its ids there.
  let offer = null
  // The sound in the preview player.
  let heard = null
  // Changes with every press of Listen or Stop, so that a sound that is ready too late stays silent.
  let turn = 0
  let lastId = FIRST_ID

  function hush() {
    turn++
    if (!heard) return
    heard = null
    preview().stop()
    select()
  }

  function offerSounds(name, sounds, samples = new Map(), matches = []) {
    if (!app.open(encode({ name, sounds, matches }))) return
    hush()
    offer = samples
  }

  function open(file) {
    enqueue(async () => {
      status(`Reading ${file.name}…`)
      let read
      try {
        read = await readSounds(file)
      } catch (error) {
        throw Error(`${file.name} was not opened. ${error.message}`)
      } finally {
        status('')
      }
      // The app shows what is in it, or says why it cannot.
      await jobs
      const found = await findKnown(read.listed.values(), read.samples, true)
      offerSounds(file.name, read.sounds, read.samples, Array.from(found, ([incoming, stored]) => ({ incoming, stored })))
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
    return { file: await packSounds(json, samples), missing: listed.length - samples.size }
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
      if (stored && !app.load(stored)) return report('Your own sounds could not be read. They are kept, but new ones cannot be saved.')
      if (stored) good = stored
      readable = true
    }),

    /** The plugin of a single saved sound. The app checks stored and imported lists. */
    preset(index) {
      const sound = parse(app.json()).sounds[index]
      return sound && !sound.chain && sound.devices[0].plugin
    },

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

    /** The sounds here, as the app keeps them. */
    async list() {
      await jobs
      return parse(app.json()).sounds
    },

    /** Takes sounds away again, by id. False if that could not be stored. */
    async remove(ids) {
      await jobs
      const list = parse(app.json())
      const sounds = list.sounds.filter(({ id }) => !ids.includes(id))
      const used = new Set(sounds.flatMap((sound) => sound.devices.flatMap((device) => device.samples)))
      if (!app.load(encode({ ...list, sounds, samples: list.samples.filter(({ id }) => used.has(id)) }))) return false
      await keep(() => null)
      return !parse(app.json()).sounds.some(({ id }) => ids.includes(id))
    },

    /** Reads a file of sounds: how many it has, and `add()`, which adds those that are not here yet and gives their number, or -1. */
    async read(file) {
      const read = await readSounds(file)
      return {
        count: read.sounds.length,
        async add() {
          await jobs
          const found = await findKnown(read.listed.values(), read.samples, true)
          offer = null
          offerSounds('the settings', read.sounds, read.samples, Array.from(found, ([incoming, stored]) => ({ incoming, stored })))
          return offer ? app.add() : -1
        },
      }
    },

    /** Saves the sounds that the app has marked to a file, or all. */
    save: () => enqueue(async () => {
      await jobs
      const json = app.chosen()
      const samples = new Map()
      const { sounds, samples: listed } = parse(json)
      for (const { id } of listed) {
        const sample = await storage.audio(id)
        if (sample) samples.set(id, sample)
      }
      const name = sounds.length === 1 ? sounds[0].name.toWellFormed().replace(/[\p{Cc}<>:"/\\|?*]/gu, '_').replace(/^[. ]+|[. ]+$/g, '') : ''
      download(await packSounds(json, samples), `${name || 'My sounds'}.bloodsounds`)
      const missing = listed.length - samples.size
      if (missing) report(`${missing} recordings of your sounds are missing from storage and could not be put into the file.`)
    }),

    /** Stores the sounds that the app has added from the open file. */
    keepChosen() {
      const samples = offer
      hush()
      offer = null
      return keep((id) => samples?.get(id), (count) => report(`The file lacks ${count} of the recordings, so parts of its sounds are silent.`))
    },

    /** Plays what the app wants to be heard: a sound of the open file, or a pattern, which needs no recordings. */
    async hear() {
      hush()
      const mine = turn
      const plan = app.plan()
      if (!plan.length) return
      try {
        const at = rate()
        const samples = []
        for (const id of planSamples(plan)) {
          const sample = offer?.get(id)
          // The worker takes the audio with it, and the file still needs it.
          const channels = !sample ? [new Float32Array(1)]
            : needsConversion(sample, at) ? await convertChannels(await engine(), sample.channels, sample.rate, at) : sample.channels.map((data) => data.slice())
          samples.push([id, channels])
        }
        const job = { rate: at, plan, samples, first: 0, end: planSeconds(plan) }
        const { channels, error } = await make(job, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
        if (mine !== turn) return
        if (error) throw Error(error)
        heard = { id: --lastId, rate: at, channels }
        preview().select(heard.id)
        preview().play()
      } catch (error) {
        if (mine !== turn) return
        hush()
        app.heard()
        report(`The sound could not be played: ${error.message}.`)
      }
    },

    hush,

    /** Lets go of the open file. */
    forget() {
      hush()
      offer = null
    },

    /** The id of the sound in the preview player, or 0. */
    playing: () => heard?.id ?? 0,
    sample: (id) => (heard?.id === id ? heard : undefined),

    /** Takes what the preview player reports. False if the sound is not one of these. */
    onPreview(id, playing) {
      if (id >= FIRST_ID) return false
      if (heard?.id === id && !playing) {
        heard = null
        app.heard()
      }
      return true
    },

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

    offer: offerSounds,

    /** The app opened a list of its own, whose sounds have no recordings. */
    offered() {
      hush()
      offer = new Map()
    },

    open,
  }
}
