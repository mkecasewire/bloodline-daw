// The recordings of copied instruments and effects, on their way into another song. The app keeps the copies; this remembers
// where the audio of the song they came from is, and brings it into the open one when they are pasted.
import { addTracks } from './exchange.js'

/**
 * `app` has `json()` and `place(pairs)` for `app_copied` and `app_copied_place`; `later(ids)` is that of the store, and `song(add)`
 * gives what `addTracks` needs.
 */
export function createCopied({ app, later, song, enqueue, status }) {
  let readers = new Map()
  const read = () => JSON.parse(new TextDecoder().decode(app.json()))

  return {
    /** Call it before another song opens. Audio is only read when it is needed. */
    leave() {
      const { abroad, samples } = read()
      if (!abroad) readers = later(samples.map(({ id }) => id))
    },

    /** Brings the recordings into the song. The app then pastes. */
    paste: () => enqueue(async () => {
      const { samples } = read()
      let refused = false
      status('Getting the recordings from the other song…')
      try {
        const audio = new Map()
        for (const { id } of samples) {
          const sample = await readers.get(id)?.().catch(() => null)
          if (sample) audio.set(id, sample)
        }
        const add = (json, pairs) => {
          const placed = app.place(pairs)
          refused = !placed
          return placed
        }
        await addTracks({ json: new TextEncoder().encode(JSON.stringify({ samples })), samples: audio }, song(add))
      } catch (error) {
        // The app says why it refuses, or has been asked for something else.
        if (!refused) throw Error(`Nothing was pasted. ${error.message}`)
      } finally {
        status('')
      }
    }),
  }
}
