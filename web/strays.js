// Audio of an import whose song is not there yet. The app shows and plays it, in the song that is open until then.

/**
 * `importSample(name, sample, begun)` hands audio to the app and calls `begun(id)` before the app shows it. `cancel(id)` takes
 * it back, and is false if the open song uses it by now. `store` is the one of `store.js`.
 */
export function createStrays({ store, importSample, cancel, changed }) {
  const ids = new Set()

  return {
    /** Audio that the open song may use, but does not have to keep. */
    ids,

    /** Imports audio, adds it to `samples` and returns its id. It can be heard as soon as the app shows it. */
    async add(samples, name, sample) {
      let id
      try {
        await importSample(name, sample, (begun) => {
          id = begun
          store.hold(id, sample)
          ids.add(id)
          samples.set(id, sample)
        })
      } catch (error) {
        ids.delete(id)
        samples.delete(id)
        store.letGo(id)
        throw error
      }
      changed()
      return id
    },

    /** Takes back what no song has got. What the open song uses stays in it. */
    drop(samples) {
      for (const [id, sample] of samples) {
        if (ids.delete(id) && !cancel(id)) store.putSample(id, sample)
        store.letGo(id)
      }
    },

    /** Stores the audio with the open song, which has all of it now. `save()` is false if that failed. */
    async settle(samples, save) {
      for (const id of samples.keys()) ids.delete(id)
      if (await save()) return
      // One by one, some of it may still fit. The rest stays in memory. The store has said so.
      await Promise.all([...samples].map(([id, sample]) => store.putSample(id, sample)))
      await save()
    },
  }
}
