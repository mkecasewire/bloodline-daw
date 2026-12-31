// Saves the song as a REAPER project: a ZIP with the `.rpp` file that app/reaper_export.blood writes and a folder of WAV files.
import { zipFiles } from './export-zip.js'
import { fileName } from './stems.js'
import { planSamples } from './wasm.js'

// Frames that are written at a time.
const PIECE = 1 << 18

/** A WAV file with 32-bit float samples, which hold a recording exactly. */
export function floatWav({ rate, channels }) {
  const [sides, frames] = [channels.length, channels[0]?.length ?? 0]
  const size = frames * sides * 4
  if (size > 0xffffffff - 58) throw Error('a recording is too long for a WAV file')
  const head = new DataView(new ArrayBuffer(58))
  const text = (at, word) => [...word].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  head.setUint32(4, 50 + size, true)
  text(8, 'WAVEfmt ')
  head.setUint32(16, 18, true)
  head.setUint16(20, 3, true)
  head.setUint16(22, sides, true)
  head.setUint32(24, Math.round(rate), true)
  head.setUint32(28, Math.round(rate) * sides * 4, true)
  head.setUint16(32, sides * 4, true)
  head.setUint16(34, 32, true)
  text(38, 'fact')
  head.setUint32(42, 4, true)
  head.setUint32(46, frames, true)
  text(50, 'data')
  head.setUint32(54, size, true)
  const parts = [head]
  for (let from = 0; from < frames; from += PIECE) {
    const count = Math.min(PIECE, frames - from)
    const piece = new DataView(new ArrayBuffer(count * sides * 4))
    channels.forEach((data, side) => {
      for (let i = 0; i < count; i++) piece.setFloat32((i * sides + side) * 4, data[from + i], true)
    })
    parts.push(new Blob([piece]))
  }
  return new Blob(parts, { type: 'audio/wav' })
}

/**
 * Makes the ZIP. `app` calls the `app_reaper_save_*` functions, `sample(id)` resolves to a recording of the song or to nothing if it
 * is missing, `load(id)` to one that the engine plays, and `make(job, transfer)` runs `render-worker.js` at `rate`.
 * `onProgress(part, words)` hears how far it is. Resolves to the ZIP, its name and the names of the missing recordings.
 */
export async function saveReaper({ app, rate, sample, load, make }, onProgress = () => {}, signal) {
  const plan = app.plan()
  if (!plan) throw Error('the song cannot be read')
  // All of them at once, so that they belong to the song as it is now.
  const inputs = plan.renders.map((_, i) => app.input(i))
  // The app has said why.
  if (inputs.some((words) => !words.length)) throw Error('')
  const steps = inputs.length + plan.files.length
  let done = 0
  const report = (words) => {
    signal?.throwIfAborted()
    onProgress((0.8 * done++) / Math.max(1, steps), words)
  }
  const media = []

  for (const [i, { name, path, end }] of plan.renders.entries()) {
    report(`Rendering ${name}…`)
    const samples = []
    for (const id of planSamples(inputs[i])) {
      const found = await load(id)
      if (!found) throw Error(`${name} cannot be rendered, because some of its audio is missing`)
      // The page keeps the original.
      samples.push([id, found.channels.map((data) => data.slice())])
    }
    signal?.throwIfAborted()
    const { channels, error } = await make({ rate, plan: inputs[i], samples, first: 0, end }, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
    if (error) throw Error(error)
    signal?.throwIfAborted()
    app.rendered(i, channels[0].length / rate)
    media.push({ name: path, blob: floatWav({ rate, channels }) })
  }

  const missing = []
  for (const { sample: id, name, path } of plan.files) {
    report('Writing recordings…')
    const found = await sample(id)
    if (found) media.push({ name: path, blob: floatWav(found) })
    else missing.push(name)
  }
  signal?.throwIfAborted()
  const song = fileName(plan.name)
  const project = { name: `${song}.rpp`, blob: new Blob([app.text()]) }
  // The writer goes back to complete the heads of the files.
  let far = 0
  const file = await zipFiles([project, ...media], (part) => onProgress(0.8 + 0.2 * (far = Math.max(far, part)), 'Putting the files into a ZIP…'), signal)
  return { file, name: `${song} REAPER.zip`, missing }
}

/** What to say about the ZIP. */
export function savedNote(name, missing) {
  if (!missing.length) return `Saved ${name}.`
  const some = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` and ${missing.length - 3} more` : '')
  return `Saved ${name} without ${missing.length === 1 ? 'a missing recording' : `${missing.length} missing recordings`}: ${some}.`
}
