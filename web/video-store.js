// Keeps the files of videos in the browser, so that a song finds its video again. It is apart from the song: a video is
// large and the person still has it, so it gives way when space runs low.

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

/** `{ get, put }` for files by key. Neither fails: `put` answers whether the file was kept. */
export function openVideos({ storage = navigator.storage, now = Date.now } = {}) {
  let opened
  const files = async (mode) => (await (opened ??= openDatabase())).transaction('files', mode).objectStore('files')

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
        const store = await files('readwrite')
        const [keys, entries] = await Promise.all([done(store.getAllKeys()), done(store.getAll())])
        const old = keys.map((key, i) => ({ key, time: entries[i].time })).filter((x) => x.key !== key).sort((a, b) => b.time - a.time)
        for (const { key } of old.slice(MOST - 1)) store.delete(key)
        if (!hasRoom(file.size, await storage.estimate())) return keys.includes(key)
        await done((await files('readwrite')).put({ file, time: now() }, key))
        return true
      } catch (error) {
        console.warn('A video could not be kept', error)
        return false
      }
    },
  }
}
