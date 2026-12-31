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
 * `load(id)` resolves to `{ rate, channels }` or undefined, `request(message, transfer)` to the audio thread's `{ ok }`.
 * `playhead()` is the place in the song in seconds, `makeRoom(id)` drops what nothing plays, and `readers` is how many
 * samples are read at the same time. `changed()` hears that a sample has arrived or is no longer wanted. `clock()` tells the
 * time in milliseconds.
 */
export function createUploads({ load, request, playhead, makeRoom, readers, changed = () => {}, clock = () => performance.now() }) {
  // Every sample that the audio thread has or gets, by its id.
  const entries = new Map()
  const waiting = new Set()
  const flying = []
  let reading = 0
  let held = 0
  let ordered = NaN
  let running = false

  const current = (entry) => entries.get(entry.id) === entry
  const left = (entry) => !!entry.sample && entry.next < entry.sample.channels[0].length
  const bytes = ({ channels }) => channels.length * channels[0].length * 4
  const place = (entry, now) => { entry.due = neededAt(entry.clips, entry.next / entry.rate, now) }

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
      load(entry.id).then((sample) => {
        if (!current(entry)) return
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
