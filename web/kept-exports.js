// The last exports of each song, kept in this browser to compare the mix with. Apart from the projects and their backups.
import { clockOf } from './plugin-clock.js'
import { nearlyFull } from './song-space.js'
import { mixPlan } from './wasm.js'

/** Exports kept for one song. */
export const KEPT = 3
/** Bytes for the exports of all songs together. */
export const LIMIT = 200e6
/** Longer songs are not kept: reading them back takes too much memory. */
export const LONGEST_S = 20 * 60

const small = { opus: true, mp3: true, aac: true }

/** Reads all entries, after adding and removing some in the same step. */
async function database(add = null, gone = []) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline-exports', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', add || gone.length ? 'readwrite' : 'readonly')
      const files = tx.objectStore('files')
      for (const id of gone) files.delete(id)
      if (add) files.put(add)
      const all = files.getAll()
      tx.oncomplete = () => resolve(all.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/** An export as Opus, or as MP3 where the browser has no Opus. A file that is small already stays as it is. */
export async function shrink({ blob, format }, { decode, encode }) {
  if (small[format]) return blob
  const { rate, channels: [left, right = left] } = await decode(blob)
  const mix = { blocks: [[left, right]], frames: left.length, peak: 1 }
  return encode(mix, rate, { format: 'opus', bitrate: 192000 }).catch(() => encode(mix, rate, { format: 'mp3', bitrate: 192000 }))
}

/** The tempo of a whole plan with its changes, as one text to compare. */
export const tempoOf = (plan) => JSON.stringify(clockOf(mixPlan(plan))?.paces.map(({ beat, bpm, rise }) => [beat, bpm, rise]) ?? [[0, plan[1], 0]])

/** `estimate` answers like `navigator.storage.estimate`. An entry is `{ id, song, name, date, file, tempo }`. */
export function createKeptExports({ store = database, estimate = () => navigator.storage?.estimate?.(), now = Date.now } = {}) {
  const newest = (rows) => rows.sort((a, b) => b.date - a.date)

  return {
    /** The exports of a song, the newest first. */
    list: async (song) => newest((await store()).filter((x) => x.song === song)),

    /** Keeps one more. The oldest of the song goes when there are too many, and then the oldest of all songs. */
    async keep(song, name, file, tempo) {
      if (!file.size || file.size > LIMIT || nearlyFull(await estimate())) return false
      const rows = newest(await store())
      const old = rows.filter((x) => x.song === song).slice(KEPT - 1)
      let sum = file.size
      for (const x of rows) {
        if (old.includes(x)) continue
        if (sum + x.file.size > LIMIT) old.push(x)
        else sum += x.file.size
      }
      await store({ id: crypto.randomUUID(), song, name, date: Math.max(now(), (rows[0]?.date ?? 0) + 1), file, tempo }, old.map((x) => x.id))
      return true
    },

    remove: (id) => store(null, [id]),

    /** Forgets all exports of a song that is deleted. */
    async forget(song) {
      const gone = (await store()).filter((x) => x.song === song)
      if (gone.length) await store(null, gone.map((x) => x.id))
    },
  }
}
