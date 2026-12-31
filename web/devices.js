// Notices when the sound stands still although the browser says that it runs, and when the computer has slept.
// See "Devices that come and go" in docs/architecture.md.

const TICK_MS = 250
// Checks in a row without sound until the page says so, until it wakes the output, and until it opens a new one.
const QUIET = 4
const WAKE = 12
const RENEW = 24
/** A song goes on by itself after a shorter pause than this. */
export const LONG_MS = 30_000

/**
 * Watches the clock of `context()`, which may be null, while `active()` says that something should sound. `now()` is the
 * time of day, which goes on while the computer sleeps. All of these are called at most once until the clock moves again:
 *
 * - `onQuiet()` after a second without sound, `onStuck()` after three, when the output is started again;
 * - `renew()` after six, if the browser still says that the output runs: it needs a new one;
 * - `onSlept()` as soon as the sound is known to have stood still for `LONG_MS`, also if nothing was active;
 * - `onBack(renewed)` when the clock moves again after `onQuiet`.
 *
 * `onCheck({ context, moves, silent, active })` hears about every check: whether the clock moves, and for how many checks it
 * has not although something should sound.
 */
export function watchSound({ context, active, onQuiet, onStuck, renew, onSlept, onBack, onCheck = () => {}, now = Date.now, every = setInterval }) {
  let clock = null
  let audio = 0
  let last = now()
  let checks = 0
  let still = 0
  let slept = false
  let renewed = false

  function check() {
    // Someone may set the clock back.
    const time = now()
    const passed = Math.max(0, time - last)
    last = time
    const output = context()
    if (output !== clock) {
      // Changing between browser and driver starts a new watch. A renewed browser
      // context still owes the old one its recovery notification.
      if (!!output?.suspend !== !!clock?.suspend) {
        checks = still = 0
        slept = renewed = false
      }
      clock = output
      audio = output?.currentTime
      return
    }
    if (!clock) return
    const sound = Math.max(0, (clock.currentTime - audio) * 1000)
    audio = clock.currentTime
    const moves = sound > passed / 2
    onCheck({ context: clock, moves, silent: !moves && active() ? checks + 1 : 0, active: active() })
    if (moves) {
      if (checks >= QUIET) onBack(renewed)
      checks = still = 0
      slept = renewed = false
      return
    }
    still += passed - sound
    if (still >= LONG_MS && !slept) {
      slept = true
      onSlept()
    }
    if (!active()) {
      checks = 0
      return
    }
    checks++
    if (checks === QUIET) onQuiet()
    else if (checks === WAKE) {
      onStuck()
      // `resume` alone does nothing for an output that already claims to run.
      if (clock.state === 'running' && !globalThis.document?.hidden) clock.suspend?.().catch(() => {})
    } else if (checks === RENEW && clock.state === 'running' && clock.suspend) {
      renewed = true
      renew()
    }
  }

  every(check, TICK_MS)
}
