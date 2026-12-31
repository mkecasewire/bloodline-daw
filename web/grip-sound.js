// Plays the grip that was clicked in the panel "Chords to play", strummed on Strings. It needs no track.
import { toEars } from './to-ears.js'
import { planSeconds } from './wasm.js'

/**
 * `plan()` gives what the app wants to be heard, `make(job)` resolves to its audio as `{ channels }`, and `context()` is the
 * audio context. Returns a function that plays the grip and fades out the one before it.
 */
export function createGripSound({ context, plan, make, report }) {
  // Changes with every click, so that a grip that is ready too late stays silent.
  let turn = 0
  let last = null

  function hush(ctx) {
    if (!last) return
    last.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
    last = null
  }

  return async () => {
    const mine = ++turn
    const words = plan()
    if (!words.length) return
    const ctx = context()
    const rate = ctx.sampleRate
    try {
      const { channels, error } = await make({ rate, plan: words, samples: [], first: 0, end: planSeconds(words) })
      if (mine !== turn) return
      if (error) throw Error(error)
      hush(ctx)
      const buffer = ctx.createBuffer(channels.length, channels[0].length, rate)
      channels.forEach((data, i) => buffer.copyToChannel(data, i))
      const source = ctx.createBufferSource()
      const level = ctx.createGain()
      source.buffer = buffer
      source.connect(level)
      level.connect(toEars(ctx))
      source.onended = () => level.disconnect()
      source.start()
      last = level
    } catch (error) {
      if (mine === turn) report(`The chord could not be played: ${error.message}.`)
    }
  }
}
