// "Tidy up…": finds the stereo files with the same on both sides, and makes mono copies of those that were ticked.

// -120 dB below full scale, which nobody hears.
const EQUAL = 1e-6

/** Whether both sides of a recording are the same. */
export function sameSides({ channels: [left, right] }) {
  if (!right) return false
  for (let i = 0; i < left.length; i++) if (!(Math.abs(left[i] - right[i]) <= EQUAL)) return false
  return true
}

/**
 * Does what `app_tidy_job` asks for. `host` has the page's own ways to do that. Closing the window ends the job, and copies
 * that the song did not take are dropped again.
 */
export async function runTidyJob(host) {
  const text = host.job()
  if (!text) return
  const { make, samples, names } = JSON.parse(text)
  const goesOn = () => host.job() === text
  const copies = []
  const found = []
  try {
    for (const [i, id] of samples.entries()) {
      if (!goesOn()) return
      const sample = await host.read(id)
      if (!sample || !sameSides(sample)) continue
      if (!make) {
        found.push(id)
        continue
      }
      const mono = { rate: sample.rate, channels: [sample.channels[0]] }
      const copy = await host.add(names[i], mono)
      copies.push([copy, mono])
      found.push(id, copy)
    }
    // All at once: the engine asks for every new file right after the song takes them.
    if (goesOn() && host.done(found)) await Promise.all(copies.splice(0).map(([id, mono]) => host.keep(id, mono)))
  } finally {
    for (const [id] of copies) host.drop(id)
    if (goesOn()) host.done([])
  }
}
