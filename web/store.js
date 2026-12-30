// The autosaved project and its decoded samples in IndexedDB. Only JSON and links go into a version.
import { startFlacConversion } from './flac-storage.js'
import { expiredVersions, summary } from './history.js'

const PROJECT_KEY = 'current'
const HISTORY_KEY = 'history'
const FLAC_KEY = 'flac-checked'
// The recording under way, among the samples: what it belongs to under this key, its sound under `[key, frame]`.
const RESCUE_KEY = 'rescue'
const INTERVAL = 10 * 60 * 1000
// Longer samples are stored in pieces of this many frames. Chromium refuses values over 127 MB.
const PIECE = 1 << 19
// Compressed samples larger than this are stored in pieces too, under `[key, 'flac', byteOffset]`.
const FLAC_PIECE = 32 * 1024 * 1024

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
      .catch((error) => resolve(error.name === 'SecurityError'))
  })
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bloodline', 2)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (!oldVersion) {
        request.result.createObjectStore('project')
        request.result.createObjectStore('samples')
      }
      request.result.createObjectStore('versions')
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
  if (!Array.isArray(samples) || !samples.every((sample) => Number.isSafeInteger(sample?.id) && sample.id > 0)) return null
  return new Set(samples.map((sample) => sample.id))
}

/** The ids of all audio a saved project plays: its samples, and what was made from them for another tempo or pitch. */
export function savedAudioIds(json) {
  const ids = savedSampleIds(json)
  if (ids) for (const { id } of JSON.parse(new TextDecoder().decode(json)).renders ?? []) ids.add(id)
  return ids
}

function sameBytes(a, b) {
  if (a?.length !== b.length) return false
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Pieces go under `[key, first frame]`, and what they belong to under the key. Calls `done` after the last request. */
function putSample(samples, key, sample, done) {
  const { rate, channels } = sample
  const frames = channels[0].length
  if (frames <= PIECE) {
    samples.put(sample, key).onsuccess = done
    return
  }
  samples.put({ rate, frames, count: channels.length }, key)
  let at = 0
  // One at a time, so that only one copy of a piece is in memory.
  const next = () => {
    if (at >= frames) return done?.()
    samples.put(channels.map((data) => data.slice(at, at + PIECE)), [key, at]).onsuccess = next
    at += PIECE
  }
  next()
}

/** Atomically replaces a raw entry (and any raw pieces) with a verified FLAC entry inside a readwrite transaction. */
function putFlac(samples, key, record, oldHead, done) {
  if (oldHead?.frames && !oldHead.format) {
    for (let at = 0; at < oldHead.frames; at += PIECE) samples.delete([key, at])
  }
  const { data, ...head } = record
  if (data.byteLength <= FLAC_PIECE) {
    samples.put(record, key).onsuccess = done
    return
  }
  samples.put({ ...head, bytes: data.byteLength, piece: FLAC_PIECE }, key)
  let at = 0
  const next = () => {
    if (at >= data.byteLength) return done?.()
    samples.put(data.slice(at, at + FLAC_PIECE), [key, 'flac', at]).onsuccess = next
    at += FLAC_PIECE
  }
  next()
}

/** Has the sample (or raw FLAC record) as its `result` when the transaction ends. */
function getSample(samples, key, rawOnly = false) {
  const found = {}
  samples.get(key).onsuccess = ({ target: { result: head } }) => {
    found.result = head
    if (head?.format === 'flac') {
      if (rawOnly || !head.bytes || !head.piece) return
      const count = Math.ceil(head.bytes / head.piece)
      const parts = new Array(count)
      let missing = false
      for (let i = 0, at = 0; i < count; i++, at += head.piece) {
        samples.get([key, 'flac', at]).onsuccess = ({ target }) => {
          if (!target.result) {
            missing = true
            found.result = undefined
            return
          }
          if (!missing) parts[i] = target.result
        }
      }
      found.result = { ...head, parts }
      return
    }
    if (!head?.frames) return
    const channels = Array.from({ length: head.count }, () => new Float32Array(head.frames))
    let missing = false
    for (let at = 0; at < head.frames; at += PIECE) {
      samples.get([key, at]).onsuccess = ({ target }) => {
        if (!target.result) {
          missing = true
          found.result = undefined
          return
        }
        if (!missing) channels.forEach((data, channel) => data.set(target.result[channel], at))
      }
    }
    found.result = { rate: head.rate, channels }
  }
  return found
}

function liveKeys(history) {
  const used = new Set([...history.links.values(), ...history.staged.values()])
  for (const version of history.versions) {
    for (const key of version.links.values()) used.add(key)
  }
  return used
}

function collect(samples, history) {
  const used = liveKeys(history)
  const keys = samples.getAllKeys()
  keys.onsuccess = () => {
    for (const key of keys.result) {
      const owner = Array.isArray(key) ? key[0] : key
      if (owner !== RESCUE_KEY && !used.has(owner)) samples.delete(key)
    }
  }
}

function remove(history, versions, ids) {
  for (const id of ids) versions.delete(id)
  history.versions = history.versions.filter((v) => !ids.includes(v.id))
  if (ids.includes(history.snapshot)) history.snapshot = undefined
}

// The snapshot id stays valid across unchanged autosaves. Naming one pins it in place.
function keep(history, versions, json, time, match, name = '') {
  if (!json) return false
  const existing = history.versions.find((v) => v.id === match)
  if (existing) {
    history.snapshot = existing.id
    if (name) existing.name = name
    return existing.id
  }
  const id = history.revision
  history.versions.unshift({ id, time, name, ...summary(json), links: history.links })
  versions.put(json, id)
  history.snapshot = id
  return id
}

function transaction(db, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['project', 'samples', 'versions'], mode)
    const result = run(tx.objectStore('project'), tx.objectStore('samples'), tx.objectStore('versions'), tx)
    tx.oncomplete = () => resolve(result?.result)
    tx.onabort = () => reject(tx.error)
  })
}

/** Opens storage. The optional clock returns milliseconds since the epoch. */
export async function openStore(report, now = Date.now, { flac } = {}) {
  const owner = await claimStorage()
  let db, current, history
  let checked = new Set()
  try {
    db = await openDatabase()
    db.onversionchange = () => db.close()
    await transaction(db, 'readonly', (projects) => {
      const saved = projects.get(PROJECT_KEY)
      saved.onsuccess = () => { current = saved.result }
      const index = projects.get(HISTORY_KEY)
      index.onsuccess = () => { history = index.result }
      const done = projects.get(FLAC_KEY)
      done.onsuccess = () => { if (Array.isArray(done.result)) checked = new Set(done.result) }
    })
  } catch (error) {
    db = null
    report(`This project cannot be saved in the browser: ${explain(error)}. It will be lost when you close the page.`, error)
  }
  let writable = !!db && owner
  let asked = false
  if (!owner) report('Bloodline is already open in another tab. Changes made in this one are not saved.')
  // The original store used numeric ids directly. Leave its PCM in place and do
  // not collect anything if we cannot tell which files the old project needs.
  let unreadable = false
  if (!history) {
    history = { revision: 0, links: new Map(), staged: new Map(), versions: [] }
    if (current) {
      try {
        const ids = savedAudioIds(current)
        if (!ids) throw Error('Invalid sample list')
        for (const id of ids) history.links.set(id, id)
        summary(current)
      } catch {
        unreadable = true
        writable = false
      }
    }
  }

  // A transaction sees either the entire change or none of it. Check the revision
  // under the write lock too, for browsers without Web Locks and stale tabs.
  async function commit(change) {
    let next, result, failure
    try {
      await transaction(db, 'readwrite', (projects, samples, versions, tx) => {
        const index = projects.get(HISTORY_KEY)
        index.onsuccess = () => {
          try {
            if ((index.result?.revision ?? 0) !== history.revision) {
              writable = false
              throw Error('Another tab changed this project. Reload before saving.')
            }
            next = index.result ?? structuredClone(history)
            // Staging belongs to the importing page, never to a subsequent session.
            next.staged = new Map(history.staged)
            next.revision++
            result = change(next, versions, projects, samples)
            projects.put(next, HISTORY_KEY)
            collect(samples, next)
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
      })
    } catch (error) {
      throw failure ?? error
    }
    history = next
    return result
  }

  // Space from an aborted transaction is not reclaimed. Commit each eviction
  // separately before retrying, always keeping the current audio and restore target.
  async function write(change, target) {
    for (;;) {
      try {
        return await commit(change)
      } catch (error) {
        if (error?.name !== 'QuotaExceededError') throw error
        const oldest = history.versions.findLast((v) => !v.name && v.id !== target)
        if (!oldest) throw error
        await commit((next, versions) => remove(next, versions, [oldest.id]))
        report('Storage is running low. Removed the oldest unnamed project version.')
      }
    }
  }

  // Undo can take us back to the previous checkpoint, even after several
  // autosaves. Compare both the bytes and the recordings behind the sample ids.
  async function matchingSnapshot() {
    if (!current || history.snapshot) return history.snapshot
    const latest = history.versions[0]
    if (!latest || latest.links.size !== history.links.size) return
    for (const [id, key] of history.links) if (latest.links.get(id) !== key) return
    if (sameBytes(await readVersion(latest.id), current)) return latest.id
  }

  let last = now()
  async function checkpoint(name) {
    const time = now()
    try {
      const match = await matchingSnapshot()
      const id = await write((next, versions) => {
        remove(next, versions, expiredVersions(next.versions, time))
        return keep(next, versions, current, time, match, name)
      })
      last = time
      return id
    } catch (error) {
      report(`Could not keep a project version: ${explain(error)}.`, error)
      return false
    }
  }
  // With an exclusive lock we can reclaim unfinished imports. Otherwise another
  // writer may still need them, so wait for an actual edit to check the revision.
  const staged = history.staged.size
  history.staged.clear()
  const needsOpeningSave = staged || (current && !history.snapshot) || expiredVersions(history.versions, last).length
  if (writable && needsOpeningSave && (!staged || navigator.locks)) await checkpoint('')

  // The host can call putSample, saveProject and clear without awaiting them.
  // Keep their order even when a write needs a second transaction to recover space.
  let jobs = Promise.resolve()
  function enqueue(job) {
    const result = jobs.then(job)
    jobs = result.catch(() => {})
    return result
  }
  const unsaved = new Map()
  function stage(next, samples, id, sample) {
    const key = `audio:${next.revision}:${id}`
    putSample(samples, key, sample)
    next.staged.set(id, key)
    return key
  }

  function prunedChecked(add) {
    const live = liveKeys(history)
    const next = new Set()
    for (const k of checked) if (live.has(k)) next.add(k)
    if (add !== undefined && live.has(add)) next.add(add)
    return next
  }

  // Background FLAC conversion: replaces a live raw entry only after bit-for-bit verification.
  const converter = flac && startFlacConversion({
    flac,
    checked,
    isLive: (key) => liveKeys(history).has(key),
    canWrite: () => writable && !!db,
    readRaw: (key) => transaction(db, 'readonly', (_, samples) => getSample(samples, key, true)),
    async swapToFlac(key, encoded) {
      try {
        await enqueue(async () => {
          if (!writable || !db || !liveKeys(history).has(key)) return
          let swapped = false
          const nextChecked = prunedChecked(key)
          await transaction(db, 'readwrite', (projects, samples, _, tx) => {
            const index = projects.get(HISTORY_KEY)
            index.onsuccess = () => {
              if ((index.result?.revision ?? 0) !== history.revision) {
                writable = false
                tx.abort()
                return
              }
              const current = samples.get(key)
              current.onsuccess = () => {
                const head = current.result
                if (!head || head.format === 'flac') return
                putFlac(samples, key, encoded, head, () => {
                  projects.put([...nextChecked], FLAC_KEY)
                  swapped = true
                })
              }
            }
          })
          if (swapped) {
            checked.clear()
            for (const k of nextChecked) checked.add(k)
          }
        })
      } catch {
        // Aborted or out of quota during swap: the transaction rolled back, leaving raw audio intact.
      }
    },
    async markChecked(key) {
      checked.add(key)
      try {
        await enqueue(async () => {
          if (!writable || !db) return
          const nextChecked = prunedChecked(key)
          await transaction(db, 'readwrite', (projects, _, __, tx) => {
            const index = projects.get(HISTORY_KEY)
            index.onsuccess = () => {
              if ((index.result?.revision ?? 0) !== history.revision) {
                writable = false
                tx.abort()
                return
              }
              projects.put([...nextChecked], FLAC_KEY)
            }
          })
          checked.clear()
          for (const k of nextChecked) checked.add(k)
        })
      } catch {
        // Best-effort cache; raw audio stays untouched.
      }
    },
  })
  converter?.schedule(liveKeys(history))

  async function save(json) {
    if (!writable) return false
    if (!asked) navigator.storage?.persist?.().catch((error) => console.warn('Storage may be cleared by the browser', error))
    asked = true
    try {
      const listed = savedAudioIds(json)
      if (!listed) throw Error('Invalid sample list')
      const changed = !sameBytes(current, json)
      const first = !current
      if (changed || history.staged.size || unsaved.size) {
        const added = await write((next, versions, projects, samples) => {
          const links = new Map()
          const stagedKeys = []
          for (const id of listed) {
            if (unsaved.has(id)) stagedKeys.push(stage(next, samples, id, unsaved.get(id)))
            const key = next.staged.get(id) ?? next.links.get(id)
            if (key !== undefined) links.set(id, key)
            if (next.staged.has(id)) next.snapshot = undefined
          }
          next.links = links
          next.staged.clear()
          if (changed) next.snapshot = undefined
          projects.put(json, PROJECT_KEY)
          return stagedKeys
        })
        current = json
        unsaved.clear()
        if (added.length) converter?.schedule(added)
      }
      // Saving the live project must still succeed if there is no room for a copy.
      if (first) last = now()
      if (now() - last >= INTERVAL && !history.snapshot) await checkpoint('')
      return true
    } catch (error) {
      report(`Your last changes could not be saved: ${explain(error)}. Keep this page open, or export your mix.`, error)
      return false
    }
  }

  // Save the outgoing project, then replace the bytes and links together.
  async function replace(id) {
    if (!writable) return false
    const restoring = id !== undefined
    try {
      const json = restoring ? await readVersion(id) : undefined
      if (restoring && !json) return false
      const time = now()
      const match = await matchingSnapshot()
      await write((next, versions, projects) => {
        if (!unreadable) keep(next, versions, current, time, match)
        next.staged.clear()
        next.links = restoring ? next.versions.find((v) => v.id === id).links : new Map()
        next.snapshot = id
        if (restoring) projects.put(json, PROJECT_KEY)
        else projects.delete(PROJECT_KEY)
      }, id)
      current = json
      unreadable = false
      unsaved.clear()
      last = time
      if (restoring) converter?.schedule(history.links.values())
      return true
    } catch (error) {
      report(`Could not replace the saved project: ${explain(error)}.`, error)
      return false
    }
  }

  function readVersion(id) {
    if (!history?.versions.some((v) => v.id === id)) return
    return transaction(db, 'readonly', (_, samples, versions) => versions.get(id))
  }

  // The recording under way. Each write stands alone, because the project does not know about it yet.
  let keeping = false
  async function keepPiece(value, key) {
    if (!writable || !keeping) return
    try {
      await transaction(db, 'readwrite', (_, samples) => { samples.put(value, key) })
    } catch (error) {
      keeping = false
      report(`The recording goes on, but a crash would lose it: ${explain(error)}.`, error)
    }
  }

  function dropRescue() {
    keeping = false
    if (!writable) return
    return transaction(db, 'readwrite', (_, samples) => {
      const keys = samples.getAllKeys()
      keys.onsuccess = () => {
        for (const key of keys.result) if (key === RESCUE_KEY || key[0] === RESCUE_KEY) samples.delete(key)
      }
    }).catch((error) => console.warn('An old recording was not cleared.', error))
  }

  async function readRescue() {
    if (!writable) return
    const found = { pieces: [] }
    await transaction(db, 'readonly', (_, samples) => {
      samples.get(RESCUE_KEY).onsuccess = ({ target }) => { found.info = target.result }
      const keys = samples.getAllKeys()
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (!Array.isArray(key) || key[0] !== RESCUE_KEY) continue
          samples.get(key).onsuccess = ({ target }) => found.pieces.push({ at: key[1], channels: target.result })
        }
      }
    })
    const { info, pieces } = found
    if (!info || !pieces.length) return
    pieces.sort((a, b) => a.at - b.at)
    const from = pieces[0].at
    const last = pieces.at(-1)
    const channels = pieces[0].channels.map(() => new Float32Array(last.at + last.channels[0].length - from))
    for (const piece of pieces) channels.forEach((data, i) => data.set(piece.channels[i], piece.at - from))
    return { ...info, from, channels }
  }

  return {
    /**
     * Keeps a recording while it is made, so that a crash or a reload does not lose it. `begin(info)` replaces the one
     * before, `piece(frame, channels)` adds sound, and `end()` forgets it all, once the project has the recording.
     * `read()` gives what an earlier page left, as `{ ...info, from, channels }`, or undefined.
     */
    rescue: {
      begin: (info) => enqueue(async () => {
        await dropRescue()
        keeping = true
        await keepPiece(info, RESCUE_KEY)
      }),
      piece: (frame, channels) => enqueue(() => keepPiece(channels, [RESCUE_KEY, frame])),
      end: () => enqueue(dropRescue),
      read: () => enqueue(readRescue),
    },

    project: () => enqueue(() => current?.slice()),
    saveProject(json) {
      const bytes = json.slice()
      return enqueue(() => save(bytes))
    },

    /** Read a sample from the active project or preview a version without restoring it. */
    sample: async (id, version) => {
      const record = await enqueue(() => {
        if (version === undefined && unsaved.has(id)) return unsaved.get(id)
        const key = version === undefined
          ? history?.staged.get(id) ?? history?.links.get(id)
          : history?.versions.find((v) => v.id === version)?.links.get(id)
        if (key === undefined) return
        return transaction(db, 'readonly', (_, samples) => getSample(samples, key))
      })
      if (!record || record.format !== 'flac') return record
      if (!flac) throw Error('Cannot read FLAC audio without a FLAC decoder')
      return flac.decode(record)
    },

    /** Whether there is audio for an id in the active project, without reading it. */
    has: (id) => unsaved.has(id) || history.staged.has(id) || history.links.has(id),

    /** An import is staged separately until the matching project is saved. */
    putSample: (id, sample) => enqueue(async () => {
      unsaved.set(id, sample)
      if (!writable) return
      try {
        const key = await write((next, versions, projects, samples) => stage(next, samples, id, sample))
        unsaved.delete(id)
        converter?.schedule([key])
      } catch (error) {
        report(`An audio file could not be saved: ${explain(error)}. It will be missing after you close this page.`, error)
      }
    }),

    writable: () => writable,
    protect() { writable = false },
    clear: () => enqueue(async () => {
      writable = !!db && owner
      if (!writable) unsaved.clear()
      // The host has already switched to a blank project. If the backup fails,
      // do not let its next automatic save overwrite the old song.
      writable = await replace()
      return writable
    }),

    /**
     * Replaces the project and all its audio in one transaction: closing the page or running out of space leaves the old
     * project. `progress(done, total)` counts audio files. In a page that cannot save, it all stays in memory.
     */
    openProject: (json, samples, progress = () => {}) => enqueue(async () => {
      const before = writable
      writable = !!db && owner
      if (!writable) {
        history.links = new Map()
        history.staged = new Map()
        unsaved.clear()
        for (const [id, sample] of samples) unsaved.set(id, sample)
        return true
      }
      try {
        const time = now()
        const match = await matchingSnapshot()
        const audio = [...samples]
        await write((next, versions, projects, stored) => {
          if (!unreadable) keep(next, versions, current, time, match)
          next.staged.clear()
          next.snapshot = undefined
          // New keys, because the old project may use the same ids.
          next.links = new Map(audio.map(([id]) => [id, `audio:${next.revision}:${id}`]))
          projects.put(json, PROJECT_KEY)
          // One after another, so that the browser copies only one at a time.
          function put(done) {
            progress(done, audio.length)
            if (done === audio.length) return
            const [id, sample] = audio[done]
            putSample(stored, next.links.get(id), sample, () => put(done + 1))
          }
          put(0)
        })
        current = json
        unreadable = false
        unsaved.clear()
        last = time
        converter?.schedule(history.links.values())
        return true
      } catch (error) {
        writable &&= before
        report(`The project file was not opened: ${explain(error)}. Your project has not changed.`)
        return false
      }
    }),

    /** Newest first. Metadata only, without loading project JSON or audio. */
    versions: () => enqueue(() => history?.versions.map(({ links, ...info }) => info) ?? []),
    keepVersion: (name = '') => enqueue(() => writable && checkpoint(name.trim())),
    readVersion: (id) => enqueue(() => readVersion(id)),
    restoreVersion: (id) => enqueue(() => id !== undefined && replace(id)),
    deleteVersion: (id) => enqueue(async () => {
      if (!writable || !history.versions.some((v) => v.id === id)) return false
      try {
        await commit((next, versions) => remove(next, versions, [id]))
        return true
      } catch (error) {
        report(`Could not delete the project version: ${explain(error)}.`, error)
        return false
      }
    }),
    /** Resolves once queued background FLAC conversions have finished. */
    settled: () => converter?.settled() ?? Promise.resolve(),
    /** Stops background FLAC conversion and frees its workers. */
    close: () => converter?.close(),
  }
}
