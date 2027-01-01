// The built-in sounds: makes them, plays them and hands them to the project. See "Built-in sounds" in docs/architecture.md.
import { findSame } from './exchange.js'
import { usesFamilies } from './families.js'
import { renderPlayedLoop } from './played-loops.js'
import { alloc, lend, pull } from './wasm.js'
import { workerFault } from './late.js'

// The ids of sounds in the preview player go down from here. Below those of the ideas, and never in the project.
const FIRST_ID = -(2 ** 30)
// A loop of 16 beats at 120 BPM takes 3 MB.
const KEPT = 12

/** Makes a built-in sound or a playable loop as `{ rate, channels }`. */
export function renderBuiltin(x, request, rate) {
  if (request.plan) return renderPlayedLoop(x, request, rate)
  const { id, bpm, semitones, stereo } = request
  const name = new TextEncoder().encode(id)
  const frames = lend(x, [name], (...text) => x.bl_sound(...text, bpm, semitones, rate, 0, 0, 0, 0)) >>> 0
  if (!frames) throw Error('the engine refused it')
  const ptrs = []
  try {
    for (let i = 0; i < (stereo ? 2 : 1); i++) ptrs.push(alloc(x, frames * 4))
    const made = lend(x, [name], (...text) =>
      x.bl_sound(...text, bpm, semitones, rate, ptrs[0], frames, ptrs[1] ?? 0, stereo ? frames : 0))
    if (made >>> 0 !== frames) throw Error('the engine refused it')
    return { rate, channels: ptrs.map((ptr) => new Float32Array(x.memory.buffer, ptr, frames).slice()) }
  } finally {
    for (const ptr of ptrs) x.blood_free(ptr, frames * 4)
  }
}

const unfinishedKey = (song) => `bloodline.unfinished:${song}`

/** Notes for the next page what a closing one had not finished in a song, or that nothing is left: see `unfinished` of `createBuiltin`. */
export function noteUnfinished(song, { sounds, kits, coming = [] }) {
  try {
    if (kits.length || coming.length || Object.keys(sounds).length) localStorage.setItem(unfinishedKey(song), JSON.stringify({ sounds, kits, coming }))
    else localStorage.removeItem(unfinishedKey(song))
  } catch {}
}

/** What the page before had not placed in this song yet, for `app_sounds_finish`, or null. */
export function unfinishedSounds(song) {
  try {
    const { coming } = JSON.parse(localStorage.getItem(unfinishedKey(song))) ?? {}
    return Array.isArray(coming) && coming.length ? new TextEncoder().encode(JSON.stringify(coming)) : null
  } catch {
    return null
  }
}

/**
 * Makes the built-in sounds again that a song lists and the page before had not stored. `samples` is the list in the song, `has(id)`
 * says which are stored, and `keep(id, sample)` stores one. Resolves to the drum machines that waited for more.
 */
export async function makeUnfinished(song, { samples, has, make, keep }) {
  let note
  try {
    note = JSON.parse(localStorage.getItem(unfinishedKey(song)))
  } catch {}
  for (const { id, rate, channels, frames } of samples) {
    const asked = note?.sounds?.[id]
    if (!asked || has(id)) continue
    try {
      const sample = await make(asked.request, asked.rate)
      if (sample.rate === rate && sample.channels.length === channels && sample.channels[0].length === frames) keep(id, sample)
    } catch (error) {
      // The song then says that this one is gone.
      console.warn('A built-in sound could not be made again', error)
    }
  }
  return Array.isArray(note?.kits) ? note.kits.filter((x) => Number.isInteger(x) && x > 0 && x < 2 ** 32) : []
}

/** Returns `make(request, rate)`, which runs one sound after another in one worker. `loadEngine` resolves to the bytes of engine.wasm. */
export function createMaker(loadEngine, start = () => new Worker(new URL('./builtin-worker.js', import.meta.url), { type: 'module' })) {
  let worker = null
  // Whether its engine has the instruments of blood-sound.
  let families = false
  let last = Promise.resolve()

  async function run(request, rate) {
    // The worker needs the bytes only once, and again for the first loop that plays one of those.
    const more = !families && !!request.plan && usesFamilies(request.plan)
    const wasm = worker && !more ? undefined : await loadEngine(request.plan)
    worker ??= start()
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data.sample)
        worker.onerror = (event) => reject(Error(workerFault(event)))
        worker.postMessage({ wasm, request, rate })
        families ||= more
      })
    } catch (error) {
      worker.terminate()
      worker = null
      families = false
      throw error
    }
  }

  return (request, rate) => {
    const result = last.then(() => run(request, rate))
    last = result.catch(() => {})
    return result
  }
}

/**
 * `importSample(name, sample, begun)` gives the app audio, calls `begun(id)` first and resolves to its id, `cancel(id)` takes it back
 * and `keep(id, sample)` stores it. `samples()` lists the project's recordings and `read(id)` resolves to one. `select()` lets the preview player go
 * back to the chosen file. `make(request, rate)` resolves to the audio. A request with a `file` is for one of the person's own
 * folders, whose audio may bring `bpm`, `loop` and `phase`. `phrases` plays a request with a `track` on its instrument.
 */
export function createBuiltin({ ui, rate, preview, select, importSample, cancel, keep, samples, read, report, status, make, phrases }) {
  let lastId = FIRST_ID
  // What the preview player has.
  let heard = null
  // Changes with every press of Play or Stop, so that a sound that is ready too late stays silent.
  let turn = 0
  // What the audio was made from that the app has and the store does not have yet, by id.
  const storing = new Map()
  // The sounds made last, by what was asked for.
  const made = new Map()

  function ask(wish) {
    const { exports: x, handle } = ui()
    return new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_builtin_request(handle, wish, ptr, n)))
  }

  function state(seconds, playing) {
    const { exports: x, handle, wake } = ui()
    x.app_builtin_state(handle, seconds, playing ? 1 : 0)
    wake()
  }

  /** The audio of a request. Two that ask for the same one share it. */
  function audio(text) {
    const { name: _, ...request } = JSON.parse(text)
    // A file may be long, and may change.
    if (request.file !== undefined) return make(request, rate())
    const key = JSON.stringify([request, rate()])
    const known = made.get(key)
    if (known) {
      made.delete(key)
      made.set(key, known)
      return known
    }
    const sample = make(request, rate())
    made.set(key, sample)
    sample.catch(() => made.delete(key))
    if (made.size > KEPT) made.delete(made.keys().next().value)
    return sample
  }

  function silence() {
    if (!heard) return
    heard = null
    preview().stop()
    select()
  }

  async function place(wish) {
    const { exports: x, handle, wake } = ui()
    let name = 'The sound'
    try {
      for (let text; (text = ask(wish)); ) {
        name = JSON.parse(text).name
        status(`${JSON.parse(text).file === undefined ? 'Making' : 'Reading'} ${name}…`)
        const sample = await audio(text)
        const known = await findSame(sample, { samples, read })
        const { file, name: _, ...request } = JSON.parse(text)
        // A file of the person's own cannot be read again without asking.
        const begun = (id) => file === undefined && storing.set(id, { request, rate: sample.rate })
        const id = known ?? await importSample(name, sample, begun)
        // The tempo of the song may have changed meanwhile, or another song may be open.
        const wanted = ask(wish) === text
        if (wanted && !known) {
          const { bpm, repeats } = JSON.parse(text)
          const tempo = sample.bpm ?? (repeats ? bpm : 0)
          if (tempo) x.app_import_tempo(handle, id, tempo)
        }
        status('')
        if (wanted && x.app_builtin_place(handle, wish, id)) {
          if (!known) Promise.resolve(keep(id, sample)).finally(() => storing.delete(id))
          wake()
          return
        }
        if (!known) {
          storing.delete(id)
          cancel(id)
        }
        // Undo or "Remove unused" can take a known one away; then it is made again.
        if (wanted && !known) throw Error('the project refused it')
      }
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      x.app_builtin_place(handle, wish, 0)
      report(`${name} was not added: ${error.message}.`)
    } finally {
      status('')
    }
  }

  return {
    /** The id of the sound in the preview player, or 0. */
    playing: () => heard?.id ?? 0,
    sample: (id) => (heard?.id === id ? heard : undefined),
    async hear() {
      const mine = ++turn
      const text = ask(0)
      if (!text) return
      phrases?.stop()
      if (JSON.parse(text).track) {
        silence()
        return phrases.start(JSON.parse(text), (seconds) => state(seconds, true))
      }
      try {
        const sample = audio(text)
        // A loop of chords can take two seconds.
        const { file } = JSON.parse(text)
        const slow = setTimeout(() => status(file === undefined ? 'Making the sound…' : 'Reading the file…'), 200)
        await sample.finally(() => {
          clearTimeout(slow)
          status('')
        })
        if (mine !== turn) return
        const made = await sample
        heard = { ...made, id: --lastId, loop: made.loop ?? (JSON.parse(text).repeats || JSON.parse(text).place) }
        preview().select(heard.id)
        preview().play()
      } catch (error) {
        if (mine !== turn) return
        silence()
        state(0, false)
        const { file, name } = JSON.parse(text)
        report(`${file === undefined ? 'The sound could not be made' : `“${name}” could not be played`}: ${error.message}.`)
      }
    },
    hush() {
      turn++
      phrases?.stop()
      silence()
    },
    place,
    /**
     * What a page that closes now does not finish: `{ sounds, kits, coming }`, what the audio was made from by id, the drum machines
     * that wait, and the sounds that are not placed yet.
     */
    unfinished() {
      const { exports: x, handle } = ui()
      const coming = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, n) => x.app_sounds_coming(handle, ptr, n))) || '[]')
      return { sounds: Object.fromEntries(storing), kits: [...pull(x, Uint32Array, (ptr, n) => x.app_kits_coming(handle, ptr, n))], coming }
    },
    /** Takes what the preview player reports. False if the sound is not one of these. */
    onPreview(id, seconds, playing) {
      if (id > FIRST_ID) return false
      if (heard?.id !== id) return true
      const length = heard.channels[0].length / heard.rate
      if (!playing) {
        // The player goes back to the chosen file.
        heard = null
        state(0, false)
        return true
      }
      state(heard.loop ? seconds % length : Math.min(seconds, length), true)
      return true
    },
  }
}
