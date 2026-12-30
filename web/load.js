// How busy the audio thread is, and when something has to give way. `performance` does not exist there, but whole
// milliseconds of `Date.now` summed over a second are right on average.

// Part of the time a block lasts that rendering it may take.
const LIMIT = 0.85

/** `overloaded(action, frames)` runs `action`, which renders `frames`, and returns true after a second that was too busy. */
export function createLoad(rate, now = Date.now) {
  let busy = 0
  let frames = 0
  return {
    overloaded(action, count) {
      const start = now()
      action()
      // The clock of the computer may be set back.
      busy += Math.max(0, now() - start)
      frames += count
      if (frames < rate) return false
      const load = (busy * rate) / (frames * 1000)
      busy = frames = 0
      return load > LIMIT
    },
    /** Forgets the second that has begun. */
    reset() {
      busy = frames = 0
    },
  }
}
