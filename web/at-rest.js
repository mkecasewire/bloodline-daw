// Peaks at or below this, −60 dBFS, are too low to follow while a tail rings out.
const LOW = 1e-3

/** Returns a function that says whether a report of the engine shows anything that the last one did not. */
export function createAtRest() {
  let last = {}
  return ({ position, playing, peaks, measured, effect, views = [], cuts = [], launches = [], switches, loops = [] }) => {
    // Six numbers for each looper. The fourth is where it is.
    const looping = loops.filter((value, i) => i % 6 !== 3).join()
    const quiet = !playing
      && peaks.every((peak) => peak <= LOW)
      && !measured
      && !effect?.values?.length
      && !views.length
      // Pairs of an effect and its gain reduction.
      && !cuts.some((value, i) => i % 2 === 1 && value !== 0)
      && !launches.length
      && !switches
    const silent = peaks.every((peak) => peak === 0)
    // Once more when the last tail has ended, or the meters would keep what they showed before.
    const same = quiet && last.quiet && position === last.position && looping === last.looping && (last.silent || !silent)
    last = { quiet, silent, position, looping }
    return !same
  }
}
