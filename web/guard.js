// Fades the sound for the speakers out when it is suddenly far too loud, for ears and speakers. Only the worklet has it, right before
// the output, so no export, recording or meter knows of it.

// +12 dBFS.
const LIMIT = 4
// So long it may be louder than that, in seconds.
const SHORT = 0.01
// The loud moments of a deep tone are at most this far apart. After a longer pause the next one counts from the start.
const PAUSE = 0.0125
const FADE = 0.005

export function createGuard(rate) {
  const short = Math.floor(SHORT * rate)
  const pause = Math.ceil(PAUSE * rate)
  const step = 1 / Math.floor(FADE * rate)
  let on = true
  let held = false
  let gain = 1
  // Frames since the sound became too loud, 0 while it is not, and since it last was.
  let loud = 0
  let since = 0

  const release = () => {
    held = false
    loud = 0
  }

  // A comparison with NaN is false, so that is not fine either.
  const fine = (x) => x <= LIMIT && x >= -LIMIT

  /** Goes through the block frame by frame. True if the sound has to go. */
  function tooLoud(left, right, from) {
    for (let i = from; i < left.length; i++) {
      if (loud) {
        loud++
        if (++since > pause) loud = 0
      }
      if (fine(left[i]) && fine(right[i])) continue
      loud ||= 1
      since = 0
      if (loud > short || !Number.isFinite(left[i]) || !Number.isFinite(right[i])) {
        // The guard can trip again partway through a fade back in.
        if (gain < 1) fade(left, right, 0, false, i)
        return fade(left, right, i, true)
      }
    }
    return false
  }

  /** Goes on fading from a frame, out if `out`. Always true. */
  function fade(left, right, from, out, end = left.length) {
    held = out
    for (let i = from; i < end; i++) {
      gain = held ? Math.max(0, gain - step) : Math.min(1, gain + step)
      left[i] = gain && Number.isFinite(left[i]) ? left[i] * gain : 0
      right[i] = gain && Number.isFinite(right[i]) ? right[i] * gain : 0
    }
    return true
  }

  return {
    /** Off lets everything through. */
    set(wanted) {
      on = wanted
      if (!on) release()
    },

    /** Brings the sound back. */
    release,

    /** Changes a block in place. True if the sound has just become too loud. */
    apply(left, right) {
      if (held) {
        fade(left, right, 0, true)
        return false
      }
      let first = 0
      if (on) {
        // One comparison for both sides. Below it both are fine, so nearly every block ends here.
        if (!loud) while (first < left.length && left[first] * left[first] + right[first] * right[first] <= LIMIT * LIMIT) first++
        if (first < left.length && tooLoud(left, right, first)) return true
      }
      if (gain < 1) fade(left, right, 0, false)
      return false
    },
  }
}
