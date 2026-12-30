// Notes played by hand during a take. See "Recording notes" in docs/architecture.md.

/**
 * Times the notes of a take from its first beat. `send(seconds, pitch, velocity, on)` gets each one, in seconds from
 * when the player heard that beat; notes of the count-in come before 0. `turn(seconds, bend, modulation)` gets the wheels. `rate()` is the sample rate of the audio clock.
 */
export function createLiveTake({ rate, send, turn }) {
  // The take under way: when its first beat is heard, and the notes that came before that was known.
  let take = null
  // Where the wheels are, which a take that begins has to know.
  let wheels = null

  function pass(from, { type, pitch, velocity, time, bend, modulation }) {
    if (type === 'wheels') turn(time - from, bend, modulation)
    else send(time - from, pitch, velocity, type === 'on')
  }

  function hear(event) {
    if (!take) return
    if (take.from === null) take.early.push(event)
    else pass(take.from, event)
  }

  return {
    /**
     * Begins a take. `counted` resolves to the context's `{ frame, latency }` of the song's first frame (see `count` in
     * audio.js). Resolves once the song is counted in; rejects if it cannot start.
     */
    async begin(counted) {
      const mine = (take = { from: null, early: wheels ? [wheels] : [] })
      const { frame, latency } = await counted
      if (frame < 0) throw Error('The song could not start, so nothing was recorded.')
      if (take !== mine) return
      mine.from = (frame + latency) / rate()
      for (const note of mine.early.splice(0)) pass(mine.from, note)
    },

    /** Hears every note, as `onNote` of live-play.js gives it. Without a take it does nothing. */
    note: hear,

    /** Hears every move of the wheels, as `onWheels` of live-play.js gives it. */
    wheels({ bend, modulation, time }) {
      wheels = { type: 'wheels', bend, modulation, time }
      hear(wheels)
    },

    end() {
      take = null
    },
  }
}
