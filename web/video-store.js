// Keeps the files of videos in the browser, so that a song finds its video again. It is apart from the song: a video is
// large and the person still has it, so it gives way when space runs low.
import { written } from './song-space.js'

// Songs and undo go back to an earlier video now and then.
const MOST = 3

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function openDatabase() {
  const request = indexedDB.open('bloodline-videos', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('files')
  return done(request)
}

/** Whether a file of this size leaves the songs at least as much room as it takes. */
export function hasRoom(size, { usage, quota } = {}) {
  return quota >= 0 && usage >= 0 && size * 2 <= quota - usage
}

/** `{ get, put, size, clear }` for files by key. The first three never fail: `put` answers whether the file was kept. */
export function openVideos({ storage = navigator.storage, now = Date.now } = {}) {
  let opened
  const files = async (mode) => (await (opened ??= openDatabase())).transaction('files', mode).objectStore('files')
  async function list() {
    const store = await files('readonly')
    const [keys, entries] = await Promise.all([done(store.getAllKeys()), done(store.getAll())])
    return keys.map((key, i) => ({ key, time: entries[i].time, size: entries[i].file?.size ?? 0 }))
  }

  return {
    async get(key) {
      try {
        const entry = await done((await files('readonly')).get(key))
        // The browser may have lost the file but not the entry.
        return entry && (await entry.file.slice(0, 1).arrayBuffer().then(() => entry.file, () => undefined))
      } catch (error) {
        console.warn('A video could not be read', error)
      }
    },

    async put(key, file) {
      try {
        const all = await list()
        const old = all.filter((x) => x.key !== key).sort((a, b) => b.time - a.time).slice(MOST - 1)
        const { usage, quota } = await storage.estimate()
        if (!hasRoom(file.size, { usage: Math.max(0, usage - old.reduce((sum, x) => sum + x.size, 0)), quota })) return all.some((x) => x.key === key)
        // The old ones go only together with the arrival of the new one.
        const store = await files('readwrite')
        for (const { key } of old) store.delete(key)
        store.put({ file, time: now() }, key)
        await written(store.transaction)
        return true
      } catch (error) {
        console.warn('A video could not be kept', error)
        return false
      }
    },

    /** How many bytes all of them take. */
    size: () => list().then((all) => all.reduce((sum, x) => sum + x.size, 0), () => 0),

    /** Deletes all of them. False if there were none. Fails if the browser refuses. */
    async clear() {
      if (!(await list()).length) return false
      const store = await files('readwrite')
      store.clear()
      await written(store.transaction)
      return true
    },
  }
}
