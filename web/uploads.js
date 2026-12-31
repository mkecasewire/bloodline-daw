// Brings the samples of a song to the audio thread, what is heard next first.
import { CHUNK } from './wasm.js'

// Chunks on their way to the audio thread at once: few enough not to stall playback during large imports.
const IN_FLIGHT = 2
// As many when the song would otherwise get there first. The audio thread takes in one for each block.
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

/**
 * `load(id, soon)` resolves to `{ rate, channels }` or undefined. For `soon`, the seconds that are heard first, it may give only a
 * part that has them, as `{ rate, frames, at, channels }`: `at` is its first frame, a multiple of `CHUNK`, and `frames` counts the
 * whole sample. The rest is then asked for without `soon`. `request(message, transfer)` to the audio thread's `{ ok }`.
 * `playhead()` is the place in the song in seconds, `makeRoom(id)` drops what nothing plays, and `readers` is how many
 * samples are read at the same time. `changed()` hears that a sample has arrived, that what is heard soon has, or that one is no
 * longer wanted. `playing()` says whether the song plays. `clock()` tells the time in milliseconds.
 */
export function createUploads({ load, request, playhead, makeRoom, readers, changed = () => {}, playing = () => false, clock = () => performance.now() }) {
  // Every sample that the audio thread has or gets, by its id.
  const entries = new Map()
  const waiting = new Set()
  const flying = []
  let reading = 0
  let held = 0
  let ordered = NaN
  let running = false

  const current = (entry) => entries.get(entry.id) === entry
  // The chunk to send next, or -1 if none is left in what was read.
  const left = (entry) => !!entry.sample && entry.next >= 0
  const bytes = ({ channels }) => channels.length * channels[0].length * 4

  /** Works out which chunk of a sample comes next and when it is needed. */
  function place(entry, now) {
    entry.next = -1
    if (!entry.sent) return void (entry.due = neededAt(entry.clips, 0, now))
    entry.dues = chunksNeededAt(entry.clips, entry.frames, entry.rate, now)
    pick(entry)
  }

  function pick(entry) {
    const { sample, sent, dues } = entry
    const [first, end] = sample ? [sample.at / CHUNK, (sample.at + sample.channels[0].length) / CHUNK] : [0, sent.length]
    let next = -1
    for (let i = first; i < end; i++) if (!sent[i] && !(next >= 0 && dues[next] <= dues[i])) next = i
    entry.next = next
    entry.due = next < 0 ? UNKNOWN : dues[next]
  }

  /** Puts everything in order again if the playhead is somewhere else. */
  function order() {
    const now = playhead()
    if (Math.abs(now - ordered) < STEP) return
    ordered = now
    for (const entry of waiting) place(entry, now)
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
      const entry = next((x) => !x.reading)
      if (!entry || (held >= MOST_WAITING && !release(entry.due))) return
      entry.reading = true
      reading++
      load(entry.id, entry.sent ? undefined : heardSoon(entry.clips, ordered)).then((sample) => {
        if (!current(entry)) return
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
          // Only a part was read. The rest gets its turn like a sample that was not read yet.
          held -= bytes(sample)
          entry.sample = null
          entry.reading = false
          pick(entry)
        }
      }
      flying.push(written)
      const most = playing() && due < ordered + SOON_S ? IN_FLIGHT_LATE : IN_FLIGHT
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
    has: (id) => entries.has(id),
    ids: () => [...entries.keys()],
    /** Those that the audio thread does not have in full yet. */
    arriving: () => [...waiting].map(({ id }) => id),

    /**
     * The samples of the plan of which something is missing that is heard in the `seconds` after `at`, as `{ id, there }`, where
     * `there` grows with what arrives. Audio that was sent counts as missing until the audio thread has it.
     */
    missing(at, seconds = SOON_S) {
      const all = []
      for (const entry of waiting) {
        const { id, wanted, clips, sent, there, frames, rate } = entry
        if (!wanted) continue
        const dues = sent ? chunksNeededAt(clips, frames, rate, at) : [neededAt(clips, 0, at)]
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
        const entry = entries.get(id)
        if (entry) {
          entry.clips = clips
          entry.wanted = true
          entry.idle = undefined
        } else {
          add(id, clips).catch((error) => failed(error, id))
          entries.get(id).wanted = true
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
