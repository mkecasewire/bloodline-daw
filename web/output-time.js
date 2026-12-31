// When the speakers play a sound. Everything that needs `outputLatency` or `getOutputTimestamp` asks here: Firefox on
// Linux can lock up for good when it is asked while sound plays (https://bugzilla.mozilla.org/show_bug.cgi?id=2087988).

// A driver clock has no audio graph. Its timestamp and delay are safe even on Firefox.
const freezes = (clock) => (!clock.sampleRate || 'destination' in clock) && /Linux.*Firefox\//.test(globalThis.navigator?.userAgent ?? '')
// What Firefox itself says on Linux when it hides the real delay.
const USUAL = 0.025

/** Seconds from the audio clock of `context` to the speakers, or 0 when the browser does not say. */
export const outputDelay = (context) => (freezes(context) ? USUAL : context.outputLatency || 0)

/** The same as `context.getOutputTimestamp()`: a moment as `contextTime` in seconds and `performanceTime` in ms. */
export function outputTimestamp(context) {
  if (!freezes(context)) return context.getOutputTimestamp()
  return { contextTime: Math.max(0, context.currentTime - USUAL), performanceTime: performance.now() }
}

/** Position heard now, allowing for the age of the engine report and the driver's margin and output delay. */
export function heardPosition(clock, position, time) {
  return Math.max(0, position + (clock.currentTime - time) - outputDelay(clock))
}
