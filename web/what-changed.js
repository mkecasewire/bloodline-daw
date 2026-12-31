// The song beside an earlier version or a song file: what changed, and one track of the other. See `app/what_changed.blood`.
import { savedSampleIds } from './store.js'
import { lend } from './wasm.js'

/** `readSong(file)` gives the checked `{ json, samples }` of a song file, and `offer(name, { json, samples })` opens the track chooser. */
export function createWhatChanged({ ui, store, readSong, offer }) {
  // Only the file is kept: its audio can be large, and most comparisons need none.
  let compared = null

  return {
    /** Shows what changed in a song file. The app says what is wrong with one that it refuses. */
    async compare(file) {
      const { json } = await readSong(file)
      const { exports, handle } = ui()
      if (lend(exports, [new TextEncoder().encode(file.name), json], (...args) => exports.app_compare_file(handle, ...args))) compared = file
      ui().wake()
    },

    /** Offers tracks of an earlier version, or of the compared file if `id` is 0, with the audio they had there. */
    async bring(id, json) {
      const ids = savedSampleIds(json)
      if (!id) {
        const { samples } = await readSong(compared)
        return offer(compared.name, { json, samples: new Map([...samples].filter(([sample]) => ids.has(sample))) })
      }
      const version = (await store.versions()).find((v) => v.id === id)
      if (!version) throw Error('This version is no longer here.')
      const samples = new Map()
      for (const sample of ids) {
        // The same number can mean another recording in the song as it is now.
        const audio = await store.sample(sample, id)
        if (audio) samples.set(sample, audio)
      }
      offer(version.name || new Date(version.time).toLocaleString(), { json, samples })
    },
  }
}
