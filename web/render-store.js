// Keeps tracks that ran through plugins, so that a song sounds the same without the companion app. This is a cache apart
// from the project: anything here can be made again, so it gives way when space runs low. Only the sound of a song that is
// open stays.

const MAX_BYTES = 2 ** 30
// So many results are remembered after they went to make room.
const MOST_GONE = 500
const GONE = 'removedSounds'

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const chunkKey = (key, index) => `${key}#${index}`
const isSame = (a) => (b) => a.song === b.song && a.track === b.track

/** The numbers of the songs that any tab shows, by the locks of `store.js`. */
export async function openSongs(locks = globalThis.navigator?.locks) {
  const { held = [] } = (await locks?.query?.().catch(() => {})) ?? {}
  return held.map(({ name }) => /^bloodline-(?:song|reader):(\d+)$/.exec(name)?.[1]).filter(Boolean).map(Number)
}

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

/**
 * `{ get, put, drop, wasRemoved, makeRoom, getProgress, putProgress, getChunk, putChunk, dropChunks, size, clear }` for cached sounds
 * and stretch chunks. None of them fails: without storage nothing is kept. `open()` resolves to the songs whose sound has to stay,
 * `settings` remembers what went, and `removed(owners)` hears of it when the disk was full. An owner is `{ song, track }`.
 */
export function openRenders({ most = MAX_BYTES, now = Date.now, open = openSongs, settings, removed = () => {} } = {}) {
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

  const gone = () => {
    const saved = settings?.get(GONE)
    return Array.isArray(saved) ? saved : []
  }
  function remember(keys, back) {
    if (!keys.length && !gone().includes(back)) return
    settings?.set(GONE, [...new Set([...gone(), ...keys])].filter((key) => key !== back).slice(-MOST_GONE))
  }

  const stays = (entry, songs) => !!entry.owners?.some(({ song }) => songs.includes(song))

  /** Deletes the oldest results over the limit, but none of the songs that are open, and adds the keys of finished sounds to `went`. */
  function evict(sounds, index, chunks, keepKey, bytesLimit, songs, went) {
    const [keys, entries] = [index.getAllKeys(), index.getAll()]
    entries.onsuccess = () => {
      const all = entries.result.map((entry, i) => ({ ...entry, key: keys.result[i] })).sort((a, b) => b.time - a.time)
      let total = 0
      for (const entry of all) {
        total += entry.bytes
        if (total <= bytesLimit || entry.key === keepKey || stays(entry, songs)) continue
        if (entry.chunk) chunks?.delete(entry.key)
        else {
          sounds.delete(entry.key)
          went.push(entry.key)
        }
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

  /** Deletes all but the finished sounds of the songs that are open. False if there was nothing to delete, or the browser refuses. */
  async function makeRoom() {
    const songs = await open()
    const [went, owners] = [[], []]
    let any = false
    try {
      await change(['sounds', 'index', 'chunks', 'progress'], (sounds, index, chunks, progress) => {
        const [keys, entries] = [index.getAllKeys(), index.getAll()]
        entries.onsuccess = () => {
          for (const [i, entry] of entries.result.entries()) {
            if (stays(entry, songs)) continue
            any = true
            index.delete(keys.result[i])
            if (entry.chunk) continue
            sounds.delete(keys.result[i])
            went.push(keys.result[i])
            for (const owner of entry.owners ?? []) if (!owners.some(isSame(owner))) owners.push(owner)
          }
        }
        chunks.clear()
        progress.clear()
      })
    } catch (error) {
      console.warn('Processed audio could not make room', error)
      return false
    }
    remember(went)
    if (owners.length) removed(owners)
    return any
  }

  return {
    /** A sound. `owner` is the track that plays it from now on. */
    async get(key, owner) {
      try {
        const sound = await done((await database()).transaction('sounds').objectStore('sounds').get(key))
        if (sound && owner) {
          await change(['index'], (index) => {
            const request = index.get(key)
            request.onsuccess = () => {
              const entry = request.result
              if (entry && !entry.owners?.some(isSame(owner))) index.put({ ...entry, owners: [...(entry.owners ?? []), owner] }, key)
            }
          }).catch((error) => console.warn('Processed audio got no owner', error))
        }
        return sound
      } catch (error) {
        console.warn('Processed audio could not be read', error)
      }
    },

    /** Keeps the sound of a track. False if there is no room, not even without the sounds of other songs. */
    async put(key, sound, owner) {
      const bytes = sound.channels.reduce((sum, data) => sum + data.byteLength, 0)
      if (bytes > most) return true
      const songs = await open()
      const write = async () => {
        const went = []
        await change(['sounds', 'index', 'chunks'], (sounds, index, chunks) => {
          sounds.put(sound, key)
          const request = index.get(key)
          request.onsuccess = () => {
            const others = (request.result?.owners ?? []).filter((one) => !owner || !isSame(owner)(one))
            index.put({ time: now(), bytes, owners: owner ? [...others, owner] : others }, key)
            evict(sounds, index, chunks, key, most, songs, went)
          }
        })
        remember(went, key)
        return true
      }
      try {
        return await write().catch(async (error) => {
          if (error?.name === 'QuotaExceededError' && (await makeRoom())) return write()
          throw error
        })
      } catch (error) {
        console.warn('Processed audio could not be kept', error)
        if (error?.name !== 'QuotaExceededError') return true
        remember([key])
        return false
      }
    },

    /** Whether this sound was here and went to make room, or found none. */
    wasRemoved: (key) => gone().includes(key),
    makeRoom,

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
        if (error?.name === 'QuotaExceededError') await makeRoom()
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
        const [songs, went] = [await open(), []]
        await change(['sounds', 'index', 'chunks'], (sounds, indexStore, chunks) => {
          chunks.put(channels, cKey)
          indexStore.put({ time: now(), bytes, chunk: true, owner: key }, cKey)
          evict(sounds, indexStore, chunks, cKey, most, songs, went)
        })
        remember(went)
        return true
      } catch (error) {
        console.warn('Stretch chunk could not be kept', error)
        if (error?.name === 'QuotaExceededError') await makeRoom()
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
      const keys = had ? await done((await database()).transaction('sounds').objectStore('sounds').getAllKeys()) : []
      await empty()
      remember(keys)
      return had
    },
  }
}
