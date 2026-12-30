// The autosaved project and its decoded samples, in IndexedDB. A sample is `{ rate, channels: [Float32Array] }`.

const PROJECT_KEY = 'current'
// Frames per stored piece of a sample. Chromium refuses values over 127 MB, and storing even less than that in one go
// interrupts playback in Firefox.
const PIECE = 1 << 19

/** Whether this page is the only one that may write; other tabs would overwrite each other's samples. */
async function claimStorage() {
  if (!navigator.locks) return true
  return new Promise((resolve) => {
    // The wait covers a reload, where the old page lets go of the lock a moment after the new one starts.
    navigator.locks
      .request('bloodline-storage', { signal: AbortSignal.timeout(1000) }, () => {
        resolve(true)
        return new Promise(() => {})
      })
      // Where locks are refused, so is the database, and that gets its own message.
      .catch((error) => resolve(error.name !== 'TimeoutError'))
  })
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('project')
      request.result.createObjectStore('samples')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function explain(error) {
  return error?.name === 'QuotaExceededError' ? 'the browser has no storage space left for this site' : error?.message
}

/** The ids of the samples listed in a saved project, or null if it lists none in the expected form. */
export function savedSampleIds(json) {
  const { samples } = JSON.parse(new TextDecoder().decode(json))
  return Array.isArray(samples) ? new Set(samples.map((sample) => sample.id)) : null
}

/**
 * Stores a sample as pieces under `[id, first frame]` and, under its id, a record without audio. All in one
 * transaction, so there is never half a sample.
 */
function putPieces(samples, id, { rate, channels }) {
  const frames = channels[0].length
  let at = 0
  // One at a time, so that only one copy of a piece is in memory.
  const next = () => {
    if (at >= frames) return samples.put({ rate, frames, count: channels.length }, id)
    samples.put(channels.map((data) => data.slice(at, at + PIECE)), [id, at]).onsuccess = next
    at += PIECE
  }
  next()
}

/** Reads what `putPieces` stored, or a sample from before there were pieces, and hands it to `done`. */
function getPieces(samples, id, done) {
  samples.get(id).onsuccess = ({ target: { result: head } }) => {
    if (!head || head.channels) return done(head)
    const channels = Array.from({ length: head.count }, () => new Float32Array(head.frames))
    for (let at = 0; at < head.frames; at += PIECE) {
      samples.get([id, at]).onsuccess = ({ target }) => {
        channels.forEach((data, channel) => data.set(target.result[channel], at))
      }
    }
    done({ rate: head.rate, channels })
  }
}

/** Opens the storage. It never throws: problems go to `report` and the session then lives in memory only. */
export async function openStore(report) {
  // Samples that are not on disk, or not yet.
  const unsaved = new Map()
  let db = null
  const owner = await claimStorage()
  try {
    db = await openDatabase()
    db.onversionchange = () => db.close()
  } catch (error) {
    report(`This project cannot be saved in the browser: ${explain(error)}. It will be lost when you close the page.`)
  }
  let writable = !!db && owner
  let asked = false
  if (!owner) report('Bloodline is already open in another tab. Changes made in this one are not saved.')

  /** Runs `work(projects, samples, done)`. Resolves, once all of it is on disk, to what `done` was given. */
  function transact(mode, work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['project', 'samples'], mode)
      let result
      work(tx.objectStore('project'), tx.objectStore('samples'), (value) => (result = value))
      tx.oncomplete = () => resolve(result)
      // The reason is in the request that failed; after an early commit, Firefox does not repeat it here.
      let reason
      tx.onerror = ({ target }) => (reason ??= target.error)
      tx.onabort = () => reject(reason ?? tx.error ?? Error('the browser stopped the save'))
    })
  }

  return {
    /** The saved project as JSON bytes, or undefined. */
    async project() {
      if (!db) return undefined
      return transact('readonly', (projects, _, done) => {
        projects.get(PROJECT_KEY).onsuccess = ({ target }) => done(target.result)
      })
    },

    /** Saves the project and forgets the samples it no longer lists. Resolves to whether it is on disk. */
    async saveProject(json) {
      if (!writable) return false
      // Asks the browser not to evict the project when space runs low; some browsers answer no.
      if (!asked) navigator.storage?.persist?.().catch((error) => console.warn('Storage may be cleared by the browser', error))
      asked = true
      try {
        const listed = savedSampleIds(json)
        // Two transactions, so a closing page can finish the short one, but both created now: a sample added after
        // this point is not in `listed` and must not be seen by the clean-up. That one starts when the first has ended,
        // and does nothing if it failed: the project still on disk needs its samples.
        let saved = false
        const save = transact('readwrite', (projects) => {
          projects.put(json, PROJECT_KEY)
          // Otherwise the browser waits to hear from the page that this was all, and a closing page no longer answers.
          // But while a sample is on its way to disk, the project must not get there without it.
          if (!unsaved.size) projects.transaction.commit()
        }).then(() => (saved = true))
        const clean = transact('readwrite', (_, samples) => {
          const keys = samples.getAllKeys()
          keys.onsuccess = () => {
            if (!saved || !listed) return
            for (const key of keys.result) if (!listed.has(Array.isArray(key) ? key[0] : key)) samples.delete(key)
          }
        })
        await Promise.all([save, clean])
        return true
      } catch (error) {
        report(`Your last changes could not be saved: ${explain(error)}. Keep this page open, or export your mix.`)
        return false
      }
    },

    async sample(id) {
      if (unsaved.has(id) || !db) return unsaved.get(id)
      return transact('readonly', (_, samples, done) => getPieces(samples, id, done))
    },

    /** Keeps a sample; it stays in memory until it is safely on disk. */
    async putSample(id, sample) {
      unsaved.set(id, sample)
      if (!writable) return
      try {
        await transact('readwrite', (_, samples) => putPieces(samples, id, sample))
        if (unsaved.get(id) === sample) unsaved.delete(id)
      } catch (error) {
        report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this page.`)
      }
    },

    writable: () => writable,

    /** Stops saving so that a project this version cannot read stays on disk. `clear` starts again. */
    protect() {
      writable = false
    },

    /** Deletes everything, for a new project. */
    async clear() {
      unsaved.clear()
      writable = !!db && owner
      if (!writable) return
      try {
        await transact('readwrite', (projects, samples) => {
          projects.clear()
          samples.clear()
        })
      } catch (error) {
        report(`The old project could not be removed from storage: ${explain(error)}.`)
      }
    },
  }
}
