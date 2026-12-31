// Where in the song a key was played while practising, also in a count-in and just after the song has stopped for one.

/** A key is late for the end of a round for at most this long, in seconds. */
const LATE_S = 0.3

export function createPractised() {
  // The last report of the song while it ran, and where a count-in leads to: a second of the song and when that is heard.
  let ran = null
  let begins = null
  return {
    /** Hears each report of the engine. `wait` is how long a count-in still goes on, in seconds. */
    song({ time, position, playing, wait = 0 }) {
      if (!playing) begins = null
      else if (wait > 0) begins = { position, time: time + wait }
      else {
        ran = { position, time }
        begins = null
      }
    },
    /** For a key at `time`, a second `at` of the song and how much later the key was; null if it belongs to no round. */
    place(time) {
      const from = ran && time - ran.time < LATE_S ? ran : begins
      return from && { at: from.position, ahead: time - from.time }
    },
  }
}
