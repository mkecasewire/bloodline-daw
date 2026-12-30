// The song list is small. Project JSON, version snapshots and PCM stay in separate stores.
// A sample id belongs to a single song. Its link points to immutable PCM shared across songs.

import { beatSeconds, isTempo } from './tempo.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

function title(name) {
  if (typeof name !== 'string' || !name.trim()) throw Error('Give the song a name.')
  if (encoder.encode(name.trim()).length > 200) throw Error('The song name is too long.')
  return name.trim()
}

// The catalog name also goes into app_load. A delayed autosave must not undo a rename.
function named(json, name) {
  const saved = JSON.parse(decoder.decode(json))
  saved.project.name = name
  const bytes = encoder.encode(JSON.stringify(saved))
  if (bytes.length > 112 * 1024 * 1024) throw Error('The saved project would be too large.')
  return bytes
}

function describe(json) {
  const { project, samples } = JSON.parse(decoder.decode(json))
  const { clips, bpm } = project
  if (!Array.isArray(samples) || !Array.isArray(clips) || !isTempo(bpm)) {
    throw Error('Cannot read the saved song.')
  }
  const ids = new Set()
  for (const { id, frames, channels, rate } of samples) {
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id) || !Number.isSafeInteger(frames) ||
        frames <= 0 || (channels !== 1 && channels !== 2) || !Number.isFinite(rate) || rate <= 0) {
      throw Error('Invalid sample list.')
    }
    ids.add(id)
  }
  let seconds = 0
  for (const clip of clips) seconds = Math.max(seconds, beatSeconds(clip.start, bpm) + clip.dur)
  if (!Number.isFinite(seconds)) throw Error('Invalid song length.')
  return { name: project.name, seconds, samples }
}

function size(json, links) {
  const unique = new Map()
  for (const { key, bytes } of links.values()) unique.set(key, bytes)
  let total = json.byteLength
  for (const bytes of unique.values()) total += bytes
  return total
}

function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// This runs inside the version-change transaction. The live project moves together with its
// links, or the database keeps its old schema and contents. No request reads or rewrites PCM.
async function upgrade(db, tx, version, now) {
  const songs = db.createObjectStore('songs', { keyPath: 'id', autoIncrement: true })
  if (!version) {
    db.createObjectStore('project')
    db.createObjectStore('samples')
  }
  if (version < 2) db.createObjectStore('versions')
  if (!version) return
  const projects = tx.objectStore('project')
  const json = await read(projects.get('current'))
  if (!json) return
  const history = await read(projects.get('history'))
  const { name, seconds, samples } = describe(json)
  const links = new Map()
  for (const sample of samples) {
    const key = history ? history.links.get(sample.id) : sample.id
    if (key !== undefined) links.set(sample.id, { key, bytes: sample.frames * sample.channels * 4 })
  }
  const id = await read(songs.add({ name: title(name), seconds, changed: now(), bytes: size(json, links), links }))
  projects.put(json, id)
  projects.delete('current')
  if (history) {
    // Keep the existing snapshots and their links. Only the new song owns the current links now.
    history.links = new Map()
    projects.put(history, 'history')
  }
}

function abort(tx) {
  try { tx.abort() } catch { /* The browser already aborted the transaction. */ }
}

function connect(database, now) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 3)
    let failure
    request.onblocked = () => {
      failure = Error('Close other Bloodline tabs before upgrading your song library.')
      reject(failure)
    }
    request.onupgradeneeded = ({ oldVersion }) => {
      const tx = request.transaction
      if (failure) return tx.abort()
      upgrade(request.result, tx, oldVersion, now).catch((error) => {
        failure = error
        abort(tx)
      })
    }
    request.onerror = () => reject(failure ?? request.error)
    request.onsuccess = () => failure ? request.result.close() : resolve(request.result)
  })
}

// Await only IndexedDB requests inside work. Completion of the last request does not mean
// the write committed. In particular, a full disk can still abort the transaction.
function transaction(db, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['songs', 'project', 'samples'], mode)
    let failure
    tx.onabort = () => reject(failure ?? tx.error ?? new DOMException('The save was interrupted.', 'AbortError'))
    const result = work(tx.objectStore('songs'), tx.objectStore('project'), tx.objectStore('samples'))
    result.catch((error) => {
      failure = error
      abort(tx)
    })
    tx.oncomplete = () => resolve(result)
  })
}

async function getSong(songs, id) {
  const song = await read(songs.get(id))
  if (!song) throw Error('This song no longer exists.')
  return song
}

// Only candidates dropped by this operation can be reclaimed. A legacy version may
// still use a recording that none of the current songs needs.
async function release(candidates, songs, project, samples) {
  if (!candidates.size) return
  for (const song of await read(songs.getAll())) {
    for (const { key } of song.links.values()) candidates.delete(key)
  }
  const history = await read(project.get('history'))
  if (history) {
    for (const key of history.staged.values()) candidates.delete(key)
    for (const v of history.versions) for (const key of v.links.values()) candidates.delete(key)
  }
  for (const key of candidates) samples.delete(key)
}

async function fingerprint({ rate, channels }) {
  const parts = ['pcm', rate]
  for (const channel of channels) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', channel))
    parts.push(Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join(''))
  }
  return parts.join(':')
}

async function claim(name) {
  // Without Web Locks, do not promise exclusive access.
  if (!navigator.locks) return
  return new Promise((resolve, reject) => {
    const held = navigator.locks.request(name, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve()
      return new Promise((release) => resolve(() => {
        release()
        return held
      }))
    })
    held.catch(reject)
  })
}

/** Only the integrated app should use the default database. The test page has its own. */
export async function openProjects({ database = 'bloodline', now = Date.now } = {}) {
  const db = await connect(database, now)
  const handles = new Set()
  const lookup = (work) => transaction(db, 'readonly', work)
  const catalog = () => lookup(async (songs) => read(songs.getAll()))
  async function list() {
    const songs = await catalog()
    return songs.map(({ id, name, changed, seconds, bytes }) => ({ id, name, changed, seconds, bytes }))
      .sort((a, b) => b.changed - a.changed || b.id - a.id)
  }

  async function write(work) {
    try {
      return await transaction(db, 'readwrite', work)
    } catch (error) {
      if (error.name !== 'QuotaExceededError') throw error
      const largest = (await list()).sort((a, b) => b.bytes - a.bytes).slice(0, 3)
      const names = largest.map(({ name, bytes }) => {
        const amount = bytes < 1048576 ? bytes + ' bytes' : (bytes / 1048576).toFixed(1) + ' MiB'
        return name + ' (' + amount + ')'
      })
      const hint = names.length ? ' Largest songs: ' + names.join(', ') + '.' : ''
      throw new DOMException('There is not enough storage for this save.' + hint, 'QuotaExceededError')
    }
  }

  // A new import may match audio that predates content keys. Compare only legacy recordings
  // of the same size, lazily, outside the write transaction. Copies need no hashes or audio reads.
  const known = new Map()
  async function prepare(data, recordings) {
    const added = new Map()
    if (!recordings.size) return added
    const old = new Map()
    for (const song of await catalog()) {
      for (const { key, bytes } of song.links.values()) {
        if (!String(key).startsWith('pcm:')) old.set(key, bytes)
      }
    }
    for (const sample of data.samples) {
      const audio = recordings.get(sample.id)
      if (!audio) continue
      if (audio.rate !== sample.rate || audio.channels.length !== sample.channels ||
          !audio.channels.every((c) => c instanceof Float32Array && c.length === sample.frames)) {
        throw Error('Recording does not match the song.')
      }
      const hash = await fingerprint(audio)
      const bytes = sample.frames * sample.channels * 4
      let key = hash
      for (const [legacy, length] of old) {
        if (length !== bytes) continue
        if (!known.has(legacy)) {
          const pcm = await lookup(async (_, __, samples) => read(samples.get(legacy)))
          if (pcm) known.set(legacy, await fingerprint(pcm))
        }
        if (known.get(legacy) === hash) { key = legacy; break }
      }
      added.set(sample.id, { key, bytes, audio })
    }
    return added
  }

  async function open(id) {
    const unlock = await claim('bloodline-song:' + database + ':' + id)
    let song
    try {
      song = await lookup(async (songs) => getSong(songs, id))
    } catch (error) {
      await unlock?.()
      throw error
    }
    let closed = false, deleted = false, jobs = Promise.resolve()
    function enqueue(action, writing = false) {
      if (closed) return Promise.reject(Error('The song is closed.'))
      if (writing && !unlock) return Promise.reject(Error('This song is read-only. Close its other tab first.'))
      const result = jobs.then(() => {
        if (deleted) throw Error('The song is closed.')
        return action()
      })
      jobs = result.catch(() => {})
      return result
    }
    function close() {
      if (closed) return jobs
      closed = true
      handles.delete(close)
      jobs = jobs.then(unlock)
      return jobs
    }
    handles.add(close)
    return {
      writable: () => !closed && !!unlock,
      close,
      project: () => enqueue(async () => lookup(async (songs, project) => {
        song = await getSong(songs, id)
        return read(project.get(id))
      })),
      sample: (local) => enqueue(async () => {
        const link = song.links.get(local)
        if (link) return lookup(async (_, __, samples) => read(samples.get(link.key)))
      }),
      /** Pass only new or replaced recordings, by local id. Keep them immutable until the save resolves. */
      save(json, recordings = new Map()) {
        const saved = json.slice()
        return enqueue(async () => {
          const data = describe(saved)
          const bytes = data.name === song.name ? saved : named(saved, song.name)
          const added = await prepare(data, recordings)
          const links = new Map()
          for (const { id } of data.samples) {
            const link = added.get(id) ?? song.links.get(id)
            if (!link) throw Error('Missing recording ' + id + '.')
            links.set(id, { key: link.key, bytes: link.bytes })
          }
          const next = { ...song, links, seconds: data.seconds, changed: now(), bytes: size(bytes, links) }
          await write(async (songs, project, samples) => {
            for (const { key, audio } of added.values()) {
              if (await read(samples.getKey(key)) === undefined) samples.put(audio, key)
            }
            songs.put(next)
            project.put(bytes, id)
            const unused = new Set(Array.from(song.links.values(), (link) => link.key))
            for (const { key } of links.values()) unused.delete(key)
            await release(unused, songs, project, samples)
          })
          song = next
        }, true)
      },
      rename: (name) => enqueue(async () => {
        const next = { ...song, name: title(name), changed: now() }
        await write(async (songs, project) => {
          const json = await read(project.get(id))
          if (json) {
            const bytes = named(json, next.name)
            next.bytes = size(bytes, next.links)
            project.put(bytes, id)
          }
          songs.put(next)
        })
        song = next
      }, true),
      delete: () => enqueue(async () => {
        await write(async (songs, project, samples) => {
          songs.delete(id)
          project.delete(id)
          await release(new Set(Array.from(song.links.values(), (link) => link.key)), songs, project, samples)
        })
        deleted = true
        close()
      }, true),
    }
  }

  async function close() {
    await Promise.all(Array.from(handles, (release) => release()))
    db.close()
  }
  db.onversionchange = close
  return {
    list, open, close,
    create: (name) => write(async (songs) => read(songs.add({
      name: title(name), changed: now(), seconds: 0, bytes: 0, links: new Map(),
    }))),
    copy: (id, name) => write(async (songs, project) => {
      const { id: source, ...song } = await getSong(songs, id)
      const json = await read(project.get(source))
      song.name = title(name ?? song.name + ' copy')
      song.changed = now()
      const bytes = json && named(json, song.name)
      if (bytes) song.bytes = size(bytes, song.links)
      const next = await read(songs.add(song))
      if (bytes) project.put(bytes, next)
      return next
    }),
  }
}
