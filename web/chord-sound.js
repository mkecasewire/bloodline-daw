// Plays a chord of the chord track. It has its own way to the speakers, so it needs no track with an instrument.
import { toEars } from './to-ears.js'

const LENGTH = 1.6

/** The keys that the app packs into the number of its request: each 128 times the one before it. */
export function unpackChord(number) {
  const keys = []
  for (let rest = number; rest >= 1 && keys.length < 7; rest = Math.floor(rest / 128)) keys.push(rest % 128)
  return keys
}

/** Returns a function that plays a packed chord softly and fades out the one before it. */
export function createChordSound(context) {
  let last = null

  function hush(ctx) {
    if (!last || last.ctx !== ctx) return
    last.level.gain.cancelScheduledValues(ctx.currentTime)
    last.level.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
  }

  return (number) => {
    const keys = unpackChord(number)
    const ctx = context()
    hush(ctx)
    if (!keys.length) return
    const at = ctx.currentTime + 0.005
    const level = ctx.createGain()
    // Together the keys stay below full level, however many there are.
    level.gain.setValueAtTime(0, at)
    level.gain.linearRampToValueAtTime(0.5 / keys.length, at + 0.01)
    level.gain.setTargetAtTime(0, at + 0.1, LENGTH / 5)
    level.connect(toEars(ctx))
    last = { ctx, level }
    keys.forEach((key, i) => {
      const tone = ctx.createOscillator()
      tone.type = 'triangle'
      tone.frequency.value = 440 * 2 ** ((key - 69) / 12)
      tone.connect(level)
      if (i === keys.length - 1) tone.onended = () => level.disconnect()
      tone.start(at)
      tone.stop(at + LENGTH)
    })
  }
}
