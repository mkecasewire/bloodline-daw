// Kits of the drum machine from a folder or from dropped files. The app chooses by the names and says which files it has to hear;
// this reads only those, and hands over the ones that end up on a pad. See "Kits from a folder" in docs/architecture.md.
import { findSame } from './exchange.js'
import { AUDIO_NAME, listAudio, readSound } from './gather.js'
import { lend, pull } from './wasm.js'

// As `KIT_MOST_FILES` in app/kit_from_folder.blood.
const MOST_FILES = 20000
// A larger file is no drum sound, and would take long to decode.
const MOST_BYTES = 40 * 2 ** 20
// The app listens to the beginning only.
const HEARD_S = 3

/**
 * `ui()` has the app. `recordings(id)` is that of `createSampleFolders`. `importSample(name, sample)` gives the app audio and resolves to
 * its id, `cancel(id)` takes it back and `keep(id, sample)` stores it. `samples()` lists the recordings of the song and `read(id)`
 * resolves to one. `song()` tells the open song from others. `queue(job)` runs a job when no song is being opened or changed for
 * another, and resolves after it.
 */
export function createFolderKits({ ui, recordings, decode, importSample, cancel, keep, samples, read, song, queue, report, status }) {
  // Every file that the app was told of, by its number there.
  const files = []
  let running

  /** Tells the app the names in a folder. It then asks with request 305 for what it needs. A folder can take long to list, and it is for the song that was open. */
  async function offer(listing, device) {
    const before = song()
    const found = await listing
    if (!found || song() !== before) return
    if (!found.length) return report('There are no audio files in it.')
    const { exports: x, handle, wake } = ui()
    const some = found.slice(0, MOST_FILES)
    const names = new TextEncoder().encode(JSON.stringify(some.map((file) => file.webkitRelativePath)))
    const first = files.length
    files.push(...some)
    if (!lend(x, [names], (...json) => x.app_kit_files(handle, device, first, ...json))) files.length = first
    wake()
  }

  async function hear(number, known) {
    const { exports: x, handle } = ui()
    let sample
    try {
      const file = await files[number].getFile()
      if (file.size <= MOST_BYTES) sample = (await readSound({ file, kind: 'audio' }, decode)).sample
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      // One that cannot be read is passed over: there are others.
    }
    if (sample) known.set(number, sample)
    const { rate, channels } = sample ?? { rate: 0, channels: [new Float32Array(0)] }
    const parts = [channels[0], channels[1] ?? new Float32Array(0)].map((channel) => channel.subarray(0, HEARD_S * rate))
    lend(x, parts, (...audio) => x.app_kit_heard(handle, number, rate, channels[0].length, ...audio))
  }

  async function bring(turn, wanted, known) {
    const { exports: x, handle } = ui()
    const made = new Map()
    const pairs = []
    let taken = false
    try {
      const before = samples()
      for (const number of wanted) {
        if (!known.has(number)) await hear(number, known)
        const sample = known.get(number)
        // Without it the app says that the kit could not be made.
        if (!sample) continue
        const same = await findSame(sample, { samples: () => before, read })
        const name = files[number].webkitRelativePath.split('/').pop().replace(/\.[^.]+$/, '')
        const id = same ?? await importSample(name, sample)
        if (!same) made.set(id, sample)
        pairs.push(number, id)
      }
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) throw error
      report(`The kit is not complete: ${error.message}.`)
    } finally {
      taken = !!lend(x, [Uint32Array.from(pairs)], (...list) => x.app_kit_place(handle, turn, ...list))
      // What the app did not use is gone by then, or is taken back here.
      const left = new Set(taken && made.size ? samples().map((one) => one.id) : [])
      for (const [id, sample] of made) {
        if (left.has(id)) keep(id, sample)
        else if (!taken) cancel(id)
      }
    }
  }

  async function run() {
    const known = new Map()
    let count = 0
    try {
      for (;;) {
        const { exports: x, handle, wake } = ui()
        const next = x.app_kit_next(handle)
        if (next >= 0) {
          status(`Listening to sound ${++count}…`)
          await hear(next, known)
          continue
        }
        const [turn, ...wanted] = pull(x, Float64Array, (...out) => x.app_kit_wants(handle, ...out))
        if (!turn) return
        await bring(turn, wanted, known)
        wake()
      }
    } finally {
      status('')
    }
  }

  return {
    /** Request 305: −1 reads what a kit needs, 0 has a folder chosen, and an id takes that folder of the list of sounds. */
    async open(id) {
      if (id >= 0) return offer(recordings(id), 0)
      // What the app wants meanwhile is found by the work under way.
      running ??= queue(run).finally(() => (running = undefined))
      return running
    },
    /** Takes a drop on a drum machine that is a folder or several sounds. False if it is something else. Call it inside the event. */
    drop(data, entries, dropped, point) {
      const { exports: x, handle } = ui()
      const folder = entries.length === 1 && entries[0].isDirectory
      if (!folder && (dropped.length < 2 || entries.some((entry) => entry.isDirectory) || !dropped.every((file) => AUDIO_NAME.test(file.name)))) return
      const device = x.app_kit_drop(handle, ...point, folder ? 1 : 0)
      return device ? offer(listAudio(data, MOST_FILES), device) : undefined
    },
  }
}
