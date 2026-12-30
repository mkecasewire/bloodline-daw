// Keeps tracks that ran through plugins, so that a song sounds the same without the companion app. This is a cache apart
// from the project: anything here can be made again, so it gives way when space runs low.

const MAX_BYTES = 2 ** 30

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function openDatabase() {
  const request = indexedDB.open('bloodline-processed', 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore('sounds')
    request.result.createObjectStore('index')
  }
  return done(request)
}

/** `{ get, put, drop, size, clear }` for sounds `{ rate, seconds, channels }` by key. None of them fails: without storage nothing is kept. */
export function openRenders({ most = MAX_BYTES, now = Date.now } = {}) {
  let opened
  const database = () => (opened ??= openDatabase())

  async function change(run) {
    const tx = (await database()).transaction(['sounds', 'index'], 'readwrite')
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
    run(tx.objectStore('sounds'), tx.objectStore('index'))
    await finished
  }

  return {
    async get(key) {
      try {
        return await done((await database()).transaction('sounds').objectStore('sounds').get(key))
      } catch (error) {
        console.warn('Processed audio could not be read', error)
      }
    },

    async put(key, sound) {
      const bytes = sound.channels.reduce((sum, data) => sum + data.byteLength, 0)
      if (bytes > most) return
      try {
        await change((sounds, index) => {
          sounds.put(sound, key)
          index.put({ time: now(), bytes }, key)
          const [keys, entries] = [index.getAllKeys(), index.getAll()]
          entries.onsuccess = () => {
            const all = entries.result.map((entry, i) => ({ ...entry, key: keys.result[i] })).sort((a, b) => b.time - a.time)
            let total = 0
            for (const entry of all) {
              total += entry.bytes
              if (total <= most || entry.key === key) continue
              sounds.delete(entry.key)
              index.delete(entry.key)
            }
          }
        })
      } catch (error) {
        console.warn('Processed audio could not be kept', error)
        // The project needs the space more.
        if (error?.name === 'QuotaExceededError') await change((sounds, index) => (sounds.clear(), index.clear())).catch(() => {})
      }
    },

    /** How many bytes all of them take. */
    async size() {
      try {
        const entries = await done((await database()).transaction('index').objectStore('index').getAll())
        return entries.reduce((sum, { bytes }) => sum + bytes, 0)
      } catch (error) {
        console.warn('Processed audio could not be counted', error)
        return 0
      }
    },

    /** Deletes all of them. Fails if the browser refuses. */
    clear: () => change((sounds, index) => (sounds.clear(), index.clear())),

    async drop(key) {
      await change((sounds, index) => (sounds.delete(key), index.delete(key))).catch(() => {})
    },
  }
}
