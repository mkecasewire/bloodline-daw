// Finds out why nothing is heard and says what to do. See "When there is no sound" in docs/architecture.md. The guide
// has the same sentences in docs/guide/sound.md.
import { wording } from './desktop.js'

export const CLICK = wording('The browser holds the sound back until you click. Click the page.', 'Click in the window to start the sound.')
export const NONE = 'This computer has no sound output. Plug in headphones or speakers, and the sound starts by itself.'
export const HELD = 'The sound does not start. Another program may be using the sound device. Close that program, then press Play again.'
export const STILL = 'The sound stands still, and Bloodline is trying to start it again. If it stays silent, close other programs that use the sound device.'

// In checks of `watchSound`, four a second. Sound that never ran may need seconds on a slow computer.
const SOON = 4
const LATE = 20
// Firefox needs two seconds to start by itself on an output that was plugged in.
const RETRY = 16

/** Whether the browser waits for a click. Firefox can tell; a person may also have allowed sound without one. */
export function waitsForClick(context, page = globalThis.navigator) {
  if (context?.state === 'interrupted') return true
  const policy = context && page?.getAutoplayPolicy?.(context)
  return policy ? policy === 'disallowed' : page?.userActivation?.hasBeenActive === false
}

/** Why `context` does not run, for something that cannot start without it; empty if the browser does not tell. */
export function whyPaused(context) {
  if (context.destination?.maxChannelCount === 0) return NONE
  return waitsForClick(context) ? CLICK : ''
}

/**
 * `outputs()` is the number of outputs, or null if the browser does not tell. `say(text)` gets the sentence that is true
 * now, or an empty one, whenever that changes. `renew(rate)` opens another AudioContext, at that sample rate if one is
 * given; `busy()` says that this must wait for a recording.
 */
export function createAdvice({ outputs, say, renew, busy, blocked = waitsForClick }) {
  let told = ''
  // There was no output. `pretending` if the browser played on into nothing meanwhile.
  let lacked = false
  let pretending = false
  let waited = 0
  // Checks without sound for which nothing else was the reason.
  let late = 0

  function tell(text) {
    if (text !== told) say((told = text))
  }

  // Firefox keeps the sound of a page at one sample rate together. What began without an output can stay silent for good,
  // and so does all that follows at the same rate.
  const otherRate = (context) => renew(context.sampleRate === 48000 ? 44100 : 48000)

  /** Follows every check of `watchSound`: whether the clock `moves`, and for how many checks something `active` was silent. */
  function check({ context, moves, silent, active }) {
    // Firefox suspends the clock without an output. WebKit can report zero channels even while playing.
    const none = outputs() === 0 || (!moves && context.state === 'suspended' && context.destination.maxChannelCount === 0)
    const waiting = !moves && blocked(context)
    late = none || waiting || moves ? 0 : late + (active ? 1 : 0)
    if (none) {
      lacked = true
      waited = 0
      pretending ||= moves
    } else if (lacked && moves && !pretending) lacked = false
    else if (lacked && !waiting && !busy() && (pretending || ++waited >= RETRY)) {
      lacked = false
      if (pretending) renew()
      else otherRate(context)
      pretending = false
      return
    }
    if (none && (moves ? active : silent >= SOON)) tell(NONE)
    else if (moves) tell(none ? told : '')
    else if (silent < SOON) tell((told === NONE && !none) || (told === CLICK && !waiting) ? '' : told)
    else if (waiting) tell(CLICK)
    else if (context.currentTime > 0) tell(STILL)
    else tell(late >= LATE || told === HELD ? HELD : '')
  }

  return {
    check,
    /** Before Play: tries again with a device that did not start. */
    retry(context) {
      if (told === HELD && context && !busy()) otherRate(context)
    },
  }
}
