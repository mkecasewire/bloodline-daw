// How busy the audio thread is, and when something has to give way. `performance` does not exist there, but whole
// milliseconds of `Date.now` summed over a second are right on average.

// Part of the time a block lasts that rendering it may take.
const LIMIT = 0.85

/** `overloaded(action, frames)` runs `action`, which renders `frames`, and returns true after a second that was too busy. */
export function createLoad(rate, now = Date.now) {
  let busy = 0
  let frames = 0
  let last = -1
  return {
    /** The last complete second of rendering, as a fraction of the available time. */
    get last() { return last },
    overloaded(action, count) {
      const start = now()
      action()
      // The clock of the computer may be set back.
      busy += Math.max(0, now() - start)
      frames += count
      if (frames < rate) return false
      last = (busy * rate) / (frames * 1000)
      busy = frames = 0
      return last > LIMIT
    },
    /** Forgets the second that has begun. */
    reset() {
      busy = frames = 0
      last = -1
    },
  }
}

// The page reads the device's own counter. An expensive render or a late
// message from the worklet does not by itself mean there was a gap.
export function createGapLog() {
  let start, last
  const data = new Float32Array(5).fill(-1)
  return {
    get current() { return data },
    begin(context) {
      data.fill(-1)
      start = last = underruns(context)
      if (start != null) data[1] = 0
    },
    // A group of gaps first seen when the panel opens has no known position.
    read(context, position, load) {
      const now = underruns(context)
      data[0] = load
      if (now == null || start == null || now < last) data[1] = -1
      else {
        data[1] = now - start
        if (now > last && position != null) {
          data.copyWithin(3, 2, 4)
          data[2] = position
        }
      }
      last = now
      return data
    },
  }
}

function underruns(context) {
  return context?.playbackStats?.underrunEvents ?? context?.playoutStats?.fallbackFramesEvents
}
