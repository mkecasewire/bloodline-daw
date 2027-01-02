// Brings the samples of a song to the audio thread, what is heard next first.
import { CHUNK } from './wasm.js'

// Chunks on their way to the audio thread at once: few enough not to stall playback during large imports.
const IN_FLIGHT = 2
// While the song plays the audio thread takes in one for each block, however many wait. A sound card often asks for four blocks at once, and
// with fewer chunks than that some of them take in nothing, which makes a large song arrive half as fast.
const IN_FLIGHT_PLAYING = 4
// As many when the song would otherwise get there first.
const IN_FLIGHT_LATE = 8
// Samples are read ahead until this many bytes of them wait for their turn, so that a song is not in memory twice.
const MOST_WAITING = 128 * 1024 * 1024
// Play waits for the audio of this many seconds from where it starts. The rest arrives much faster than the song plays.
const SOON_S = 10
// This many seconds of a long recording are read first, so that all of them have a start before one is read whole.
const AHEAD_S = 30
// Frames around a clip that the engine may read as well if the clip does not lie on whole frames or plays at another speed.
const AROUND = 64
// The playhead may move this many seconds before the order is worked out again.
const STEP = 0.25
// When a sample is needed that no clip ahead plays, and one that only cells play. Both come after everything ahead.
const BEHIND = 1e9
const UNKNOWN = 1e12
// What became of a chunk. 0 is neither.
const SENT = 1, THERE = 2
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

/** The same for each chunk of a sample of `frames` at `rate`: when that chunk itself is heard next. */
export function chunksNeededAt(clips, frames, rate, now) {
  const due = new Float64Array(Math.ceil(frames / CHUNK)).fill(clips ? UNKNOWN : now)
  for (const { start, offset, dur, speed } of clips ?? []) {
    const from = offset * rate, to = (offset + dur * speed) * rate
    const whole = speed === 1 && [from, to].every((at) => Math.abs(at - Math.round(at)) < 1e-3)
    const [first, end] = whole ? [Math.round(from), Math.round(to)] : [from - AROUND, to + AROUND]
    for (let i = Math.max(0, Math.floor(first / CHUNK)); i < due.length && i * CHUNK < end; i++) {
      const begins = start + Math.max(0, i * CHUNK - from) / rate / speed
      const ends = start + Math.min(dur, ((i + 1) * CHUNK - from) / rate / speed)
      due[i] = Math.min(due[i], ends <= now ? BEHIND + begins : Math.max(begins, now))
    }
  }
  return due
}

/** The seconds `[from, to]` of a sample that are heard soon after `now`, or undefined if that is not known or none. */
export function heardSoon(clips, now) {
  let from = Infinity, to = 0
  for (const { start, offset, dur, speed } of clips ?? []) {
    if (start >= now + AHEAD_S || start + dur <= now) continue
    from = Math.min(from, offset + Math.max(0, now - start) * speed)
    to = Math.max(to, offset + Math.min(dur, now + AHEAD_S - start) * speed)
  }
  return to ? [from, to] : undefined
}

/** The places with those that a playhead at `now` reaches after the end of the loop: its clips once more, a loop later. */
function withLoop(clips, now, loop) {
  if (!clips || !loop || loop.end <= loop.start || now >= loop.end) return clips
  const again = []
  for (const { start, offset, dur, speed } of clips) {
    const from = Math.max(start, loop.start), to = Math.min(start + dur, loop.end)
    if (from < to) again.push({ start: from + loop.end - loop.start, offset: offset + (from - start) * speed, dur: to - from, speed })
  }
  return [...clips, ...again]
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
 * `load(id, soon)` resolves to `{ rate, channels }` or undefined. For `soon`, the seconds that are heard first, it may give only a
 * part that has them, as `{ rate, frames, at, channels }`: `at` is its first frame, a multiple of `CHUNK`, and `frames` counts the
 * whole sample. The rest is then asked for without `soon`. `request(message, transfer)` to the audio thread's `{ ok }`.
 * `playhead()` is the place in the song in seconds, `loop()` its loop as `{ start, end }` or null, `makeRoom(id)` drops what nothing plays, and `readers` is how many
 * samples are read at the same time. `changed()` hears that a sample has arrived, that what is heard soon has, or that one is no
 * longer wanted. `playing()` says whether the song plays. `clock()` tells the time in milliseconds. Optional `info(id)` and `readRange(id, from, count)` stream recordings longer than `LONG_SECONDS`
 * in pieces without loading the full file into memory, and shorter ones in parts, so that nothing is read again for its rest.
 */
export function createUploads({
  load,
  request,
  playhead,
  makeRoom,
  readers,
  changed = () => {},
  playing = () => false,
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
  // The chunk to send next, or -1 if none is left in what was read.
  const left = (entry) => !!entry.sample && entry.next >= 0
  const bytes = ({ channels }) => channels.length * channels[0].length * 4

  /** Works out which chunk of a sample comes next and when it is needed. */
  function place(entry, now) {
    entry.next = -1
    const clips = withLoop(entry.clips, now, loop())
    if (!entry.sent) return void (entry.due = neededAt(clips, 0, now))
    entry.dues = chunksNeededAt(clips, entry.frames, entry.rate, now)
    pick(entry)
    // After a jump the part in memory may be the wrong one. It gives way to the one that is heard soon.
    const { sample, sent, dues } = entry
    if (!sample || sample.channels[0].length >= entry.frames || entry.due <= now + SOON_S) return
    if (dues.some((due, i) => !sent[i] && due <= now + SOON_S)) letGo(entry)
  }

  /** Forgets what was read of a sample. What is left of it gets its turn like a sample that was not read yet. */
  function letGo(entry) {
    held -= bytes(entry.sample)
    entry.sample = null
    entry.reading = false
    pick(entry)
  }

  /**
   * What to read next of a recording that the store gives in parts: what has not been sent from the chunk that is needed first on. If that is
   * heard soon, only as much as a start, so that no other one waits for it.
   */
  async function readPart(entry, { frames, rate }) {
    const sent = entry.sent ?? new Uint8Array(Math.ceil(frames / CHUNK))
    const dues = chunksNeededAt(withLoop(entry.clips, ordered, loop()), frames, rate, ordered)
    let first = -1
    for (let i = 0; i < sent.length; i++) if (!sent[i] && !(first >= 0 && dues[first] <= dues[i])) first = i
    const most = dues[first] <= ordered + SOON_S ? Math.ceil((AHEAD_S * rate) / CHUNK) : sent.length
    let end = first + 1
    while (end < sent.length && end - first < most && !sent[end]) end++
    const at = first * CHUNK
    const count = Math.min(frames, end * CHUNK) - at
    const sample = await readRange(entry.id, at, count)
    return sample?.channels[0]?.length === count ? { rate, frames, at, channels: sample.channels } : undefined
  }

  function pick(entry) {
    const { sample, sent, dues } = entry
    const [first, end] = sample ? [sample.at / CHUNK, (sample.at + sample.channels[0].length) / CHUNK] : [0, sent.length]
    let next = -1
    for (let i = first; i < end; i++) if (!sent[i] && !(next >= 0 && dues[next] <= dues[i])) next = i
    entry.next = next
    entry.due = next < 0 ? UNKNOWN : dues[next]
  }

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
      else {
        entry.lost = true
        changed()
        entry.report(error, entry.id)
      }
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
    entry.lost = !!error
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
      const whole = () => load(entry.id, entry.sent ? undefined : heardSoon(withLoop(entry.clips, ordered, loop()), ordered))
      const loadEntry = info && readRange && timeline(entry.clips)
        ? Promise.resolve(entry.meta ?? info(entry.id)).then((meta) => {
          if (!current(entry)) return
          entry.meta = meta
          // The rest of one that was read in part is no question of pages any more.
          if (!entry.sent && meta && timeline(entry.clips) && meta.frames > LONG_SECONDS * meta.rate) {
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
          // The start of a file that was just opened is still in memory, which only `load` knows. FLAC is never read twice for its rest.
          const long = meta && timeline(entry.clips) && meta.frames > 2 * AHEAD_S * meta.rate
          return long && (entry.sent ? meta.frames === entry.frames : meta.format) ? readPart(entry, meta) : whole()
        })
        : whole()
      loadEntry.then((sample) => {
        if (!current(entry) || entry.paged) return
        if (!sample) return settle(entry, Object.assign(Error('it is missing from storage, so its clips are silent'), { missing: true }))
        entry.sample = { at: 0, ...sample }
        entry.rate = sample.rate
        entry.frames = sample.frames ?? sample.channels[0].length
        entry.sent ??= new Uint8Array(Math.ceil(entry.frames / CHUNK))
        held += bytes(sample)
        place(entry, ordered)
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
    const { sample: { channels }, frames } = entry
    const ask = (force = false) => request({ type: 'begin', id: entry.id, channels: channels.length, frames, force })
    if ((await ask()).ok || !current(entry)) return
    makeRoom(entry.id)
    const { ok } = await ask(true)
    if (!current(entry)) return
    if (!ok) throw Error('the project holds too much audio')
    // What was sent meanwhile had no place.
    entry.sent.fill(0)
    entry.there = 0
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
      const { sample, next: number, due } = entry
      const from = number * CHUNK - sample.at
      const parts = sample.channels.map((data) => data.slice(from, from + CHUNK))
      entry.sent[number] = SENT
      pick(entry)
      const written = request({ type: 'write', id: entry.id, at: number * CHUNK, parts }, parts.map((data) => data.buffer))
      written.then(({ ok }) => {
        if (!ok || !current(entry) || entry.sent[number] !== SENT) return
        entry.sent[number] = THERE
        entry.there++
        // The last chunk that Play waited for.
        if (due <= ordered + SOON_S && !(entry.due <= ordered + SOON_S)) changed()
      })
      if (entry.next < 0) {
        if (entry.sent.every(Boolean)) {
          Promise.all([entry.begun, written]).then(() => {
            if (!current(entry) || !entry.sample || left(entry)) return
            settle(entry)
            read()
          }, () => {})
        } else {
          // Only a part was read.
          letGo(entry)
        }
      }
      flying.push(written)
      const most = !playing() ? IN_FLIGHT : due < ordered + SOON_S ? IN_FLIGHT_LATE : IN_FLIGHT_PLAYING
      while (flying.length >= most) await flying.shift()
    }
    running = false
  }

  /** Has the audio thread get a sample. Resolves when it has all of it. */
  function add(id, clips) {
    const entry = { id, clips, next: -1, there: 0, sample: null }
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
    /** Those of the last plan that cannot be had. */
    lost: () => [...entries.values()].filter(({ lost, wanted, idle }) => lost && wanted && idle === undefined).map(({ id }) => id),

    /**
     * The samples of the plan of which something is missing that is heard in the `seconds` after `at`, also past the end of the loop, as `{ id, there }`, where
     * `there` grows with what arrives. Audio that was sent counts as missing until the audio thread has it.
     */
    missing(at, seconds = SOON_S) {
      const all = []
      for (const entry of waiting) {
        const { id, wanted, idle, clips, sent, there, frames, rate } = entry
        if (!wanted || idle !== undefined) continue
        const places = withLoop(clips, at, loop())
        const dues = sent ? chunksNeededAt(places, frames, rate, at) : [neededAt(places, 0, at)]
        if (dues.some((due, i) => due <= at + seconds && sent?.[i] !== THERE)) all.push({ id, there })
      }
      return all
    },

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
