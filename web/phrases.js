// Hearing a phrase of the list of sounds. See "Phrases" in docs/architecture.md.

// Behind by more than this, as after the page was in the background, it goes on from now.
const LATE_MS = 250
const REPORT_MS = 50

/**
 * Plays phrases round and round with the instrument of a track, like a hand on its keys. `play(track, pitch, velocity, on)`
 * makes the sound and `beat()` is where the playing song is, in beats, or 0 at rest: a phrase joins the song there.
 */
export function createPhrasePlayer({ play, beat, now = () => performance.now(), later = setTimeout, cancel = clearTimeout }) {
  let timer
  let track = 0
  const held = new Set()

  function release() {
    for (const pitch of held) play(track, pitch, 0, false)
    held.clear()
  }

  function stop() {
    cancel(timer)
    release()
  }

  return {
    stop,

    /** Starts `{ track, bpm, beats, notes }` in place of the one before. `onTime(seconds)` hears where it is. */
    start(phrase, onTime) {
      stop()
      track = phrase.track
      const ms = 60000 / phrase.bpm
      // Ends come before starts, so that a key can be struck again at once.
      const events = phrase.notes
        .flatMap(({ start, length, pitch, velocity }) => [
          { at: start, pitch, velocity, on: true },
          { at: Math.min(start + length, phrase.beats), pitch, velocity: 0, on: false },
        ])
        .sort((a, b) => a.at - b.at || a.on - b.on)
      const from = beat() % phrase.beats
      // When the round under way began, and the next event in it.
      let begun = now() - from * ms
      let next = events.findIndex(({ at }) => at >= from - 0.001)
      if (next < 0) next = events.length
      let reported = -Infinity

      function run() {
        const time = now()
        for (;;) {
          if (next === events.length) {
            next = 0
            begun += phrase.beats * ms
          }
          const { at, pitch, velocity, on } = events[next]
          const due = begun + at * ms
          if (due > time) break
          if (time - due > LATE_MS) {
            release()
            begun += time - due
          }
          if (on || held.has(pitch)) play(track, pitch, velocity, on)
          if (on) held.add(pitch)
          else held.delete(pitch)
          next++
        }
        if (time - reported >= REPORT_MS) {
          reported = time
          const length = phrase.beats * ms
          onTime(((time - begun + length) % length) / 1000)
        }
        timer = later(run, Math.min(REPORT_MS, begun + events[next].at * ms - now()))
      }
      run()
    },
  }
}
