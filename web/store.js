// The autosaved project and its decoded samples, in IndexedDB. A sample is `{ rate, channels: [Float32Array] }`.

const PROJECT_KEY = 'current'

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
      .catch(() => resolve(false))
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

  function transact(mode, work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['project', 'samples'], mode)
      const request = work(tx.objectStore('project'), tx.objectStore('samples'))
      tx.oncomplete = () => resolve(request?.result)
      tx.onabort = () => reject(tx.error ?? Error('the browser stopped the save'))
    })
  }

  return {
    /** The saved project as JSON bytes, or undefined. */
    async project() {
      return db ? transact('readonly', (projects) => projects.get(PROJECT_KEY)) : undefined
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
        // this point is not in `listed` and must not be seen by the clean-up.
        const save = transact('readwrite', (projects) => projects.put(json, PROJECT_KEY))
        const clean = transact('readwrite', (_, samples) => {
          const keys = samples.getAllKeys()
          keys.onsuccess = () => {
            for (const id of keys.result) if (listed && !listed.has(id)) samples.delete(id)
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
      return unsaved.get(id) ?? (db ? transact('readonly', (_, samples) => samples.get(id)) : undefined)
    },

    /** Keeps a sample; it stays in memory until it is safely on disk. */
    async putSample(id, sample) {
      unsaved.set(id, sample)
      if (!writable) return
      try {
        await transact('readwrite', (_, samples) => samples.put(sample, id))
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
