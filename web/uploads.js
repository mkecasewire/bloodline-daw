// Brings the samples of a song to the audio thread, what is heard next first.
import { CHUNK } from './wasm.js'

// Chunks on their way to the audio thread at once: few enough not to stall playback during large imports.
const IN_FLIGHT = 2
// Samples are read ahead until this many bytes of them wait for their turn, so that a song is not in memory twice.
const MOST_WAITING = 128 * 1024 * 1024
// The playhead may move this many seconds before the order is worked out again.
const STEP = 0.25
// When a sample is needed that no clip ahead plays, and one that only cells play. Both come after everything ahead.
const BEHIND = 1e9
const UNKNOWN = 1e12
// How long the audio thread keeps a sample that the song no longer uses, so that undo brings it back at once. What still sounds
// then, as the old window of a launcher cell, it keeps until that ends; see `web/worklet.js`.
const KEEP_MS = 30_000
/** Frames per resident piece for long recordings streamed in parts. */
export const PIECE_FRAMES = 262_144
/** Recordings longer than this many seconds stream in pieces when `info` and `readRange` are provided. */
export const LONG_SECONDS = 300
/** Maximum total audio bytes kept resident across paged recordings at once. */
export const MAX_RESIDENT_BYTES = 64 * 1024 * 1024

/**
 * When the audio from second `at` of a sample on is heard next, in seconds of the song. `clips` are its places in the
 * song: `{ start, offset, dur, speed }`. Without any, as for the sample of an instrument, it is needed at once.
 */
export function neededAt(clips, at, now) {
  if (!clips) return now
  let first = UNKNOWN
  for (const { start, offset, dur, speed } of clips) {
    if (at >= offset + dur * speed) continue
    const due = start + Math.max(0, at - offset) / speed
    first = Math.min(first, start + dur <= now ? BEHIND + start : Math.max(due, now))
  }
  return first
}

/**
 * Orders piece indices to keep resident for a long recording:
 * (1) playhead + lookahead, (2) loop range, (3) clip starts.
 */
export function neededPieces(clips, pieceFrames, rate, totalFrames, playhead, loop = null) {
  return [...piecePriorities(clips, pieceFrames, rate, totalFrames, playhead, loop).keys()]
}

// The same priority must mean the same thing across all recordings sharing the budget.
const PLAYING = 0, AHEAD = 1, LOOP = 2, START = 3
function piecePriorities(clips, pieceFrames, rate, totalFrames, playhead, loop) {
  const order = new Map()
  if (!(totalFrames > 0) || !(pieceFrames > 0) || !(rate > 0)) return order
  const numPieces = Math.ceil(totalFrames / pieceFrames)
  if (!clips?.length) {
    for (let i = 0; i < numPieces; i++) order.set(i, START)
    return order
  }
  const index = frame => Math.floor(Math.max(0, Math.min(totalFrames - 1, frame)) / pieceFrames)
  const addRange = (fromFrame, toFrame, priority) => {
    const last = index(toFrame)
    for (let p = index(fromFrame); p <= last; p++) if (!order.has(p)) order.set(p, priority)
  }

  for (const { start, offset, dur, speed } of clips) {
    if (playhead >= start && playhead < start + dur) {
      order.set(index((offset + (playhead - start) * speed) * rate), PLAYING)
    }
  }
  const lookahead = pieceFrames / rate
  // 1. Playhead + lookahead
  for (const { start, offset, dur, speed } of clips) {
    if (playhead >= start && playhead < start + dur) {
      const from = (offset + (playhead - start) * speed) * rate
      const to = (offset + Math.min(dur, playhead - start + lookahead) * speed) * rate
      addRange(from, Math.max(from, to), AHEAD)
    } else if (start > playhead && start <= playhead + lookahead) {
      addRange(offset * rate, offset * rate, AHEAD)
    }
  }
  // 2. Loop range
  if (loop && loop.end > loop.start) {
    for (const { start, offset, dur, speed } of clips) {
      const fromSong = Math.max(start, loop.start)
      const toSong = Math.min(start + dur, loop.end)
      if (toSong <= fromSong) continue
      const from = (offset + (fromSong - start) * speed) * rate
      const to = (offset + (toSong - start) * speed) * rate - 1
      addRange(from, Math.max(from, to), LOOP)
    }
  }
  // 3. Clip starts
  const byStart = [...clips].sort((a, b) => a.start - b.start)
  for (const { offset } of byStart) {
    addRange(offset * rate, offset * rate, START)
  }
  return order
}

/**
 * `load(id)` resolves to `{ rate, channels }` or undefined, `request(message, transfer)` to the audio thread's `{ ok }`.
 * `playhead()` is the place in the song in seconds, `makeRoom(id)` drops what nothing plays, and `readers` is how many
 * samples are read at the same time. `changed()` hears that a sample has arrived or is no longer wanted. `clock()` tells the
 * time in milliseconds. Optional `info(id)` and `readRange(id, from, count)` stream recordings longer than `LONG_SECONDS`
 * in pieces without loading the full file into memory.
 */
export function createUploads({
  load,
  request,
  playhead,
  makeRoom,
  readers,
  changed = () => {},
  clock = () => performance.now(),
  info = null,
  readRange = null,
  loop = () => null,
  pieceFrames = PIECE_FRAMES,
  maxResidentBytes = MAX_RESIDENT_BYTES,
}) {
  // Every sample that the audio thread has or gets, by its id.
  const entries = new Map()
  const waiting = new Set()
  const flying = []
  let reading = 0
  let held = 0
  let ordered = NaN
  let running = false

  const timeline = clips => clips?.length && clips.every(clip => clip.speed > 0)
  const current = (entry) => entries.get(entry.id) === entry
  const left = (entry) => !!entry.sample && entry.next < entry.sample.channels[0].length
  const bytes = ({ channels }) => channels.length * channels[0].length * 4
  const place = (entry, now) => { entry.due = neededAt(entry.clips, entry.next / entry.rate, now) }

  const pieceLength = (entry, piece) => Math.max(0, Math.min(entry.pieceFrames, entry.frames - piece * entry.pieceFrames))
  const pieceBytes = (entry, piece) => entry.channels * pieceLength(entry, piece) * 4

  function residentBytes() {
    let total = 0
    for (const entry of entries.values()) {
      if (!entry.paged) continue
      if (entry.uploadingPiece != null) total += pieceBytes(entry, entry.uploadingPiece)
      for (const piece of entry.resident) total += pieceBytes(entry, piece)
    }
    return total
  }

  const priorities = (entry, now, currentLoop) =>
    piecePriorities(entry.clips, entry.pieceFrames, entry.rate, entry.frames, now, currentLoop)

  function nextPiece(entry, now, currentLoop) {
    for (const [piece, priority] of priorities(entry, now, currentLoop)) {
      if (!entry.resident.has(piece)) return { entry, piece, priority }
    }
  }

  async function evictFor(candidate, piece, priority) {
    let excess = residentBytes() + pieceBytes(candidate, piece) - maxResidentBytes
    const victims = []
    if (excess > 0) {
      const now = playhead()
      const currentLoop = loop()
      for (const entry of entries.values()) {
        if (!entry.paged || !entry.resident.size) continue
        const rank = entry.idle === undefined ? priorities(entry, now, currentLoop) : null
        for (const piece of entry.resident) {
          const score = rank?.get(piece) ?? Infinity
          // Only yield to a more urgent piece. Playing pieces have the highest priority.
          if (score > priority) victims.push({ entry, piece, score })
        }
      }
      victims.sort((a, b) => b.score - a.score || a.entry.lastUsed - b.entry.lastUsed)
      let count = 0
      for (const victim of victims) {
        excess -= pieceBytes(victim.entry, victim.piece)
        count++
        if (excess <= 0) break
      }
      if (excess > 0) return false
      victims.length = count
    }

    // Reserve the space before yielding. A refused request must never count against another uploader.
    candidate.uploadingPiece = piece
    if (victims.length) await Promise.all(victims.map(({ entry, piece }) => {
      entry.resident.delete(piece)
      return request({ type: 'dropPiece', id: entry.id, piece })
    }))
    return true
  }

  async function uploadPiece(entry, piece, priority) {
    try {
      if (!await evictFor(entry, piece, priority)) return false
      if (!current(entry)) return false
      const from = piece * entry.pieceFrames
      const count = pieceLength(entry, piece)
      const data = await readRange(entry.id, from, count)
      if (!current(entry)) return false
      if (!data || data.channels.length !== entry.channels || data.channels.some(ch => ch.length !== count)) {
        throw Error('a piece is missing from storage, so its clips are silent')
      }
      for (let at = 0; at < count; at += CHUNK) {
        const parts = data.channels.map((ch) => ch.slice(at, at + CHUNK))
        const { ok } = await request({ type: 'writePiece', id: entry.id, piece, at, parts }, parts.map((d) => d.buffer))
        if (!current(entry)) return false
        if (!ok) throw Error('the project holds too much audio')
      }
      const { ok } = await request({ type: 'readyPiece', id: entry.id, piece })
      if (!current(entry)) return false
      if (!ok) throw Error('the project holds too much audio')
      entry.resident.add(piece)
      entry.lastUsed = clock()
      changed()
      return true
    } finally {
      if (entry.uploadingPiece === piece) entry.uploadingPiece = null
    }
  }

  async function pumpPaged(entry, next) {
    if (!entry.paged || entry.pumping || entry.failed || !current(entry)) return
    entry.pumping = true
    try {
      await entry.begun
      for (;;) {
        if (!current(entry) || entry.idle !== undefined) return
        next ??= nextPiece(entry, playhead(), loop())
        if (!next) {
          if (waiting.has(entry)) settle(entry)
          return
        }
        const ok = await uploadPiece(entry, next.piece, next.priority)
        next = null
        if (!ok) return
        if (waiting.has(entry)) settle(entry)
        // Read the latest position again: the transport may have moved while the piece was in flight.
      }
    } catch (error) {
      if (!current(entry)) return
      entry.failed = true
      if (waiting.has(entry)) settle(entry, error)
      else entry.report(error, entry.id)
    } finally {
      entry.pumping = false
    }
  }

  /** Puts everything in order again if the playhead is somewhere else. */
  function order() {
    const now = playhead()
    if (Math.abs(now - ordered) < STEP) return
    ordered = now
    for (const entry of waiting) place(entry, now)
    if (info && readRange) {
      // Reserve available slots for playback before dormant recordings can start another read.
      const currentLoop = loop()
      const pending = []
      for (const entry of entries.values()) {
        if (!entry.paged || entry.pumping || entry.failed || entry.idle !== undefined) continue
        const next = nextPiece(entry, now, currentLoop)
        if (next) pending.push(next)
      }
      pending.sort((a, b) => a.priority - b.priority)
      for (const next of pending) pumpPaged(next.entry, next)
    }
  }

  function next(fits) {
    let first
    for (const entry of waiting) if (fits(entry) && !(first?.due <= entry.due)) first = entry
    return first
  }

  function settle(entry, error) {
    if (entry.sample) held -= bytes(entry.sample)
    entry.sample = null
    waiting.delete(entry)
    if (error) entry.reject(error)
    else entry.resolve()
    changed()
  }

  /**
   * Gives back the memory of the sample needed last, if that is much later than `due`. It is read again for its rest.
   * Half its length is late enough: a sample whose next chunk was sent is not read anew for each chunk.
   */
  function release(due) {
    let last
    for (const entry of waiting) if (left(entry) && !(last?.due >= entry.due)) last = entry
    if (!last) return false
    const { rate, channels } = last.sample
    if (last.due <= due + channels[0].length / rate / 2) return false
    held -= bytes(last.sample)
    last.sample = null
    last.reading = false
    return true
  }

  function read() {
    order()
    while (reading < readers) {
      const entry = next((x) => !x.reading && !x.paged)
      if (!entry || (held >= MOST_WAITING && !release(entry.due))) return
      entry.reading = true
      reading++
      const loadEntry = info && readRange && timeline(entry.clips)
        ? info(entry.id).then((meta) => {
          if (!current(entry)) return
          if (meta && timeline(entry.clips) && meta.frames > LONG_SECONDS * meta.rate) {
            entry.paged = true
            entry.rate = meta.rate
            entry.channels = meta.channels
            entry.frames = meta.frames
            entry.pieceFrames = pieceFrames
            entry.resident = new Set()
            entry.uploadingPiece = null
            entry.pumping = false
            entry.lastUsed = clock()
            entry.begun = request({ type: 'beginPaged', id: entry.id, channels: meta.channels, frames: meta.frames, pieceFrames })
              .then(({ ok }) => {
                if (!current(entry)) return
                if (!ok) throw Error('the project holds too much audio')
              })
            pumpPaged(entry)
            return
          }
          return load(entry.id)
        })
        : load(entry.id)
      loadEntry.then((sample) => {
        if (!current(entry) || entry.paged) return
        if (!sample) return settle(entry, Object.assign(Error('it is missing from storage, so its clips are silent'), { missing: true }))
        entry.sample = sample
        entry.rate = sample.rate
        held += bytes(sample)
      }).catch((error) => { if (current(entry)) settle(entry, error) }).finally(() => {
        reading--
        read()
        run()
      })
    }
  }

  /**
   * Room for a sample may come from others that the song does not use. They are sent again when a plan needs them. The second
   * time those give way too that only still sound, because the song comes first.
   */
  async function begin(entry) {
    const { channels } = entry.sample
    const ask = (force = false) => request({ type: 'begin', id: entry.id, channels: channels.length, frames: channels[0].length, force })
    if ((await ask()).ok || !current(entry)) return
    makeRoom(entry.id)
    const { ok } = await ask(true)
    if (!current(entry)) return
    if (!ok) throw Error('the project holds too much audio')
    // What was sent meanwhile had no place.
    entry.next = 0
    place(entry, playhead())
    run()
  }

  async function run() {
    if (running) return
    running = true
    for (;;) {
      order()
      read()
      const entry = next(left)
      if (!entry) break
      entry.begun ??= begin(entry)
      // Handled together with the last chunk, or here if it comes before that.
      entry.begun.catch((error) => { if (current(entry)) settle(entry, error) })
      const { sample, next: at } = entry
      const parts = sample.channels.map((data) => data.slice(at, at + CHUNK))
      entry.next += CHUNK
      const written = request({ type: 'write', id: entry.id, at, parts }, parts.map((data) => data.buffer))
      if (entry.next >= sample.channels[0].length) {
        Promise.all([entry.begun, written]).then(() => {
          if (!current(entry) || !entry.sample || left(entry)) return
          settle(entry)
          read()
        }, () => {})
      } else place(entry, ordered)
      flying.push(written)
      while (flying.length >= IN_FLIGHT) await flying.shift()
    }
    running = false
  }

  /** Has the audio thread get a sample. Resolves when it has all of it. */
  function add(id, clips) {
    const entry = { id, clips, next: 0, rate: 1, sample: null }
    entry.done = new Promise((resolve, reject) => Object.assign(entry, { resolve, reject }))
    entries.set(id, entry)
    waiting.add(entry)
    place(entry, playhead())
    return entry.done
  }

  return {
    /** Refill the playhead window even after all initial uploads settled. A seek can cross a boundary within STEP. */
    advance(force = false) {
      if (force) ordered = NaN
      order()
    },
    has: (id) => entries.has(id),
    ids: () => [...entries.keys()],
    /** Those that the audio thread does not have in full yet. */
    arriving: () => [...waiting].map(({ id }) => id),

    /**
     * The samples of a new plan, each with its clips or with none if it is needed at once. `failed(error, id)` hears of each
     * that cannot be had. Resolves when all without clips have arrived or failed.
     */
    want(samples, failed) {
      const soon = []
      for (const [id, entry] of entries) if (entry.wanted && !samples.has(id)) entry.idle ??= clock()
      for (const [id, clips] of samples) {
        let entry = entries.get(id)
        if (entry?.paged && (!timeline(clips) || entry.failed)) {
          // A later plan may use this recording in the launcher. A contiguous begin replaces its sparse channels.
          entries.delete(id)
          settle(entry)
          entry = undefined
        }
        if (entry) {
          entry.clips = clips
          entry.wanted = true
          entry.idle = undefined
        } else {
          add(id, clips).catch((error) => failed(error, id))
          entries.get(id).wanted = true
          entries.get(id).report = failed
        }
        if (!clips) soon.push(entries.get(id).done.catch(() => {}))
      }
      ordered = NaN
      read()
      run()
      return Promise.all(soon)
    },

    /**
     * One sample before a plan needs it. If it is gone before it was read, for example by undo, and no plan has asked for it,
     * that is no fault. It is then forgotten, so that a plan can ask for it once it is back.
     */
    provide(id) {
      const done = add(id)
      const entry = entries.get(id)
      read()
      return done.catch((error) => {
        if (entry.wanted || !error.missing) throw error
        if (current(entry)) entries.delete(id)
      })
    },

    /** Those that plans have used, but none for a while. One that was provided and still waits for its plan is not among them. */
    unused: () => [...entries.values()].filter(({ idle }) => clock() - idle >= KEEP_MS).map(({ id }) => id),

    /** Forgets a sample. What is on its way does no harm. */
    drop(id) {
      const entry = entries.get(id)
      if (!entry) return false
      entries.delete(id)
      settle(entry)
      read()
      return true
    },

    clear() {
      for (const entry of entries.values()) settle(entry)
      entries.clear()
    },
  }
}
