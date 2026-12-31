// Keeps tracks that ran through plugins, so that a song sounds the same without the companion app. This is a cache apart
// from the project: anything here can be made again, so it gives way when space runs low.

const MAX_BYTES = 2 ** 30

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const chunkKey = (key, index) => `${key}#${index}`

function openDatabase() {
  const request = indexedDB.open('bloodline-processed', 2)
  request.onupgradeneeded = () => {
    const db = request.result
    if (!db.objectStoreNames.contains('sounds')) db.createObjectStore('sounds')
    if (!db.objectStoreNames.contains('index')) db.createObjectStore('index')
    if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks')
    if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress')
  }
  return done(request)
}

/** `{ get, put, drop, getProgress, putProgress, getChunk, putChunk, dropChunks, size, clear }` for cached sounds and stretch chunks. None of them fails: without storage nothing is kept. */
export function openRenders({ most = MAX_BYTES, now = Date.now } = {}) {
  let opened
  const database = () => (opened ??= openDatabase())

  async function change(stores, run) {
    const tx = (await database()).transaction(stores, 'readwrite')
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
    run(...stores.map((name) => tx.objectStore(name)))
    await finished
  }

  function evict(sounds, index, chunks, keepKey, bytesLimit) {
    const [keys, entries] = [index.getAllKeys(), index.getAll()]
    entries.onsuccess = () => {
      const all = entries.result.map((entry, i) => ({ ...entry, key: keys.result[i] })).sort((a, b) => b.time - a.time)
      let total = 0
      for (const entry of all) {
        total += entry.bytes
        if (total <= bytesLimit || entry.key === keepKey) continue
        if (entry.chunk) chunks?.delete(entry.key)
        else sounds.delete(entry.key)
        index.delete(entry.key)
      }
    }
  }

  const empty = () =>
    change(['sounds', 'index', 'chunks', 'progress'], (sounds, index, chunks, progress) => {
      sounds.clear()
      index.clear()
      chunks.clear()
      progress.clear()
    })
  const clearAll = () => empty().catch(() => {})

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
        await change(['sounds', 'index', 'chunks'], (sounds, index, chunks) => {
          sounds.put(sound, key)
          index.put({ time: now(), bytes }, key)
          evict(sounds, index, chunks, key, most)
        })
      } catch (error) {
        console.warn('Processed audio could not be kept', error)
        // The project needs the space more.
        if (error?.name === 'QuotaExceededError') await clearAll()
      }
    },

    async drop(key) {
      await change(['sounds', 'index'], (sounds, index) => (sounds.delete(key), index.delete(key))).catch(() => {})
    },

    async getProgress(key) {
      try {
        return await done((await database()).transaction('progress').objectStore('progress').get(key))
      } catch (error) {
        console.warn('Stretch progress could not be read', error)
      }
    },

    async putProgress(key, meta) {
      try {
        await change(['progress'], (progress) => {
          progress.put(meta, key)
        })
        return true
      } catch (error) {
        console.warn('Stretch progress could not be kept', error)
        if (error?.name === 'QuotaExceededError') await clearAll()
        return false
      }
    },

    async getChunk(key, index) {
      try {
        return await done((await database()).transaction('chunks').objectStore('chunks').get(chunkKey(key, index)))
      } catch (error) {
        console.warn('Stretch chunk could not be read', error)
      }
    },

    async putChunk(key, index, channels) {
      const bytes = channels.reduce((sum, data) => sum + data.byteLength, 0)
      if (bytes > most) return false
      const cKey = chunkKey(key, index)
      try {
        await change(['sounds', 'index', 'chunks'], (sounds, indexStore, chunks) => {
          chunks.put(channels, cKey)
          indexStore.put({ time: now(), bytes, chunk: true, owner: key }, cKey)
          evict(sounds, indexStore, chunks, cKey, most)
        })
        return true
      } catch (error) {
        console.warn('Stretch chunk could not be kept', error)
        if (error?.name === 'QuotaExceededError') await clearAll()
        return false
      }
    },

    async dropChunks(key) {
      try {
        await change(['progress', 'index', 'chunks'], (progress, indexStore, chunks) => {
          progress.delete(key)
          const [keys, entries] = [indexStore.getAllKeys(), indexStore.getAll()]
          entries.onsuccess = () => {
            for (let i = 0; i < entries.result.length; i++) {
              if (entries.result[i]?.owner === key) {
                const cKey = keys.result[i]
                chunks.delete(cKey)
                indexStore.delete(cKey)
              }
            }
          }
        })
      } catch (error) {
        console.warn('Stretch chunks could not be dropped', error)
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

    /** Deletes all of them. False if there were none. Fails if the browser refuses. */
    async clear() {
      const had = (await this.size()) > 0
      await empty()
      return had
    },
  }
}
