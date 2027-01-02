// Plays a few notes on a track while somebody looks for a sound. The app writes them with `app_sound_phrase`.

/**
 * `read()` gives the track (negative for notes that are to go past its effects on notes), the seconds to wait, and rows of start and length in seconds, pitch and velocity by their start.
 * `play(track, pitch, velocity, on)` starts or ends a note.
 */
export function createPhrase({ read, play, now = () => performance.now(), later = setTimeout, cancel = clearTimeout }) {
  let track = 0
  let timer
  const sounding = new Set()

  function stop() {
    cancel(timer)
    for (const pitch of sounding) play(track, pitch, 0, false)
    sounding.clear()
  }

  return {
    stop,

    /** Plays the phrase from its beginning, in place of the one that plays. */
    start() {
      stop()
      const [on, wait, ...rows] = read()
      if (!on) return
      track = on
      const events = []
      for (let i = 0; i + 3 < rows.length; i += 4) {
        const [start, length, pitch, velocity] = rows.slice(i, i + 4)
        events.push({ at: start + length, pitch, velocity: 0 }, { at: start, pitch, velocity })
      }
      // A note that ends when the same one begins again ends first.
      events.sort((a, b) => a.at - b.at || a.velocity - b.velocity)
      const begin = now() + wait * 1000
      const next = () => {
        while (events.length && begin + events[0].at * 1000 <= now()) {
          const { pitch, velocity } = events.shift()
          if (velocity) sounding.add(pitch)
          else if (!sounding.delete(pitch)) continue
          play(track, pitch, velocity, velocity > 0)
        }
        if (events.length) timer = later(next, Math.max(1, begin + events[0].at * 1000 - now()))
      }
      next()
    },
  }
}
