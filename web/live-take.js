// Notes played by hand during a take. See "Recording notes" in docs/architecture.md.

/** This much is added to the pitch of a hit that a held key repeated, which lies on the grid. */
export const REPEATED = 128
// How long a note waits at most until `keep` gets it.
const KEEP_MS = 250
const REST = { bend: 0, modulation: 0, pressure: 0 }

/**
 * Times the notes of a take from its first beat. `send(seconds, pitch, velocity, on, repeats)` gets each one, in seconds
 * from when the player heard that beat; notes of the count-in come before 0, and `repeats` are hits of a held key. `turn(seconds, bend, modulation, pressure)` gets the wheels and the pressure. `rate()` is the sample rate of the audio clock.
 * `lift(seconds, pitch, up)` hears of keys that go up while the pedal holds their notes.
 * `touch(seconds, pitch, what, value)` gets what one finger does: 0 its pitch, 1 its brightness, 2 its pressure.
 * `keep(events, seconds)` gets the same again, soon after, to store it: a list of `[what, seconds, a, b]` with 0 for a key
 * that goes up, 1 for one that goes down (pitch, velocity), both with `REPEATED` more for the pitch if a held key repeats, 2 for the wheels (bend, modulation), 3 for the pressure (pressure, 0), 4 to 6 for a finger (pitch, value), 7 for a key
 * under the pedal that goes up or down again (pitch, 1 or 0), 8 for keys that begin (1) or stop to erase, and 9 for a round that was taken back (its number from 1, or 0 for the last one); `seconds` is how far
 * the take was.
 */
export function createLiveTake({ rate, send, turn, touch, lift, now, keep }) {
  // The take under way: when its first beat is heard, and the notes that came before that was known.
  let take = null
  // Where the wheels are, which a take that begins has to know.
  let wheels = null

  // Where the wheels and the pressure are as far as `keep` knows. A take begins with them at rest.
  let kept = REST

  let fresh = []
  let timer = 0

  function hand() {
    clearTimeout(timer)
    timer = 0
    if (fresh.length) keep(fresh, Math.max(fresh.at(-1)[1], now() - take.from))
    fresh = []
  }

  // The fingers of the keys that are down.
  let fingers = new Map()

  function pass(from, { type, pitch, velocity, time, repeats, bend, brightness, modulation, pressure, up, on }) {
    const at = time - from
    if (type === 'lift') {
      fresh.push([7, at, pitch, up ? 1 : 0])
      timer ||= setTimeout(hand, KEEP_MS)
      return void lift(at, pitch, up)
    }
    if (type === 'back') {
      fresh.push(on < 0 ? [9, at, -1 - on, 0] : [8, at, on, 0])
      // A crash must not bring back what the person has just seen go.
      return hand()
    }
    if (type === 'finger') {
      const values = [bend, brightness, pressure]
      const before = fingers.get(pitch)
      fingers.set(pitch, values)
      values.forEach((value, what) => {
        if (value === (before?.[what] ?? 0)) return
        touch(at, pitch, what, value)
        fresh.push([4 + what, at, pitch, value])
      })
      timer ||= setTimeout(hand, KEEP_MS)
      return
    }
    if (type !== 'wheels') fingers.delete(pitch)
    const wheels = type === 'wheels'
    if (wheels) turn(at, bend, modulation, pressure)
    else send(at, pitch, velocity, type === 'on', ...(repeats ? [true] : []))
    if (!wheels) fresh.push([type === 'on' ? 1 : 0, at, repeats ? pitch + REPEATED : pitch, velocity ?? 0])
    else {
      if (bend !== kept.bend || modulation !== kept.modulation) fresh.push([2, at, bend, modulation])
      if (pressure !== kept.pressure) fresh.push([3, at, pressure, 0])
      kept = { bend, modulation, pressure }
    }
    timer ||= setTimeout(hand, KEEP_MS)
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
      kept = REST
      fingers = new Map()
      const mine = (take = { from: null, early: wheels ? [wheels] : [] })
      const { frame, latency } = await counted
      if (frame < 0) throw Error('The song could not start, so nothing was recorded.')
      if (take !== mine) return
      mine.from = (frame + latency) / rate()
      for (const note of mine.early.splice(0)) pass(mine.from, note)
    },

    /** Hears every note, as `onHeard` of live-play.js gives it. Without a take it does nothing. */
    note: hear,

    /** Hears every move of the wheels, as `onWheels` of live-play.js gives it. */
    wheels({ bend, modulation, pressure, time }) {
      wheels = { type: 'wheels', bend, modulation, pressure, time }
      hear(wheels)
    },

    /** Hears every move of a finger, as `onFinger` of live-play.js gives it. */
    finger: (moved) => hear({ type: 'finger', ...moved }),

    /** Hears of keys that the pedal holds, as `onLift` of live-play.js gives it. */
    lift: (key) => hear({ type: 'lift', ...key }),

    /** Keeps that keys begin (1) or stop (0) to erase, or that a round was taken back, which the app has done already: the last one (-1), or less than that by its number from 1. */
    back: (on) => hear({ type: 'back', on, time: now() }),

    /** Whether a take is under way. */
    active: () => !!take,

    end() {
      clearTimeout(timer)
      timer = 0
      fresh = []
      take = null
    },
  }
}

/**
 * The same for several tracks at once, each with what it needs of its own. `tracks()` gives those that a take which begins records. The functions
 * of `createLiveTake` get the track before all else, `keep` after it, and what is heard says of which `track` it is.
 */
export function createLiveTakes({ tracks, rate, now, send, turn, touch, lift, keep }) {
  const takes = new Map()
  let recorded = []

  function of(track) {
    if (!takes.has(track)) {
      const mine = (run) => (...rest) => run(track, ...rest)
      takes.set(track, createLiveTake({
        rate, now, send: mine(send), turn: mine(turn), touch: mine(touch), lift: mine(lift), keep: (events, seconds) => keep(events, seconds, track),
      }))
    }
    return takes.get(track)
  }

  return {
    async begin(counted) {
      for (const track of recorded) of(track).end()
      recorded = [...tracks()]
      await Promise.all(recorded.map((track) => of(track).begin(counted)))
    },
    note: (note) => of(note.track).note(note),
    wheels: (turned) => of(turned.track).wheels(turned),
    finger: (moved) => of(moved.track).finger(moved),
    lift: (key) => of(key.track).lift(key),
    /** Only the first of them erases. A round is taken back for all. */
    back: (on) => (on < 0 ? recorded : recorded.slice(0, 1)).forEach((track) => of(track).back(on)),
    /** Whether a take is under way, or one that records a track. */
    active: (track) => (track === undefined ? recorded.length > 0 : recorded.includes(track)),
    end() {
      for (const track of recorded) of(track).end()
      recorded = []
    },
  }
}
