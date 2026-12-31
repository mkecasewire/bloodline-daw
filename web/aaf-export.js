// Saves the song as an AAF file: app/aaf_export.blood writes what lies around the recordings, and this makes these and puts
// all of it together without holding the whole file in memory.
import { fileName } from './stems.js'
import { planSamples } from './wasm.js'

// Frames that are written at a time.
const PIECE = 1 << 18
// Each recording begins at a multiple of this, and has at least as many bytes.
const PAGE = 4096
const HEAD = 44

/**
 * A WAV file with samples of 24 bits. Sound above full level is made lower as a whole, and `louder` says by how much it has to be
 * played louder. Silence at the end fills a short one up to a page.
 */
export function wav24({ rate, channels }) {
  const sides = channels.length
  const frames = Math.max(channels[0].length, Math.ceil((PAGE - HEAD) / (sides * 3)))
  let peak = 1
  for (const data of channels) for (const x of data) if (Math.abs(x) > peak) peak = Math.abs(x)
  if (!Number.isFinite(peak)) throw Error('some of the sound is not a number')
  const size = frames * sides * 3
  const head = new DataView(new ArrayBuffer(HEAD))
  const text = (at, word) => [...word].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  head.setUint32(4, 36 + size + (size % 2), true)
  text(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, sides, true)
  head.setUint32(24, rate, true)
  head.setUint32(28, rate * sides * 3, true)
  head.setUint16(32, sides * 3, true)
  head.setUint16(34, 24, true)
  text(36, 'data')
  head.setUint32(40, size, true)
  const parts = [head]
  for (let from = 0; from < frames; from += PIECE) {
    const count = Math.min(PIECE, frames - from)
    const piece = new Uint8Array(count * sides * 3)
    channels.forEach((data, side) => {
      for (let i = 0, at = side * 3; i < count; i++, at += sides * 3) {
        const x = Math.round(((data[from + i] || 0) / peak) * 0x7fffff)
        piece[at] = x
        piece[at + 1] = x >> 8
        piece[at + 2] = x >> 16
      }
    })
    parts.push(new Blob([piece]))
  }
  const bytes = HEAD + size
  if (bytes % PAGE) parts.push(new Uint8Array(PAGE - (bytes % PAGE)))
  return { blob: new Blob(parts), frames, louder: peak }
}

/**
 * Makes the file. `app` calls the `app_aaf_save_*` functions, `load(id)` resolves to a recording as the engine plays it or to
 * nothing if it is missing, and `make(job, transfer)` runs `render-worker.js` at `rate`. `onProgress(part, words)` hears how far
 * it is. Resolves to the file, its name and the names of the missing recordings.
 */
export async function saveAaf({ app, rate, load, make, now = new Date() }, onProgress = () => {}, signal) {
  const plan = app.plan(rate)
  if (!plan) throw Error('the song cannot be read')
  // All of them at once, so that they belong to the song as it is now.
  const inputs = plan.renders.map((_, i) => app.input(i))
  // The app has said why.
  if (inputs.some((words) => !words.length)) throw Error('')
  const steps = inputs.length + plan.files.length
  let done = 0
  const report = (words) => {
    signal?.throwIfAborted()
    onProgress((0.95 * done++) / Math.max(1, steps), words)
  }
  const files = []

  for (const [i, { name, first, end, pieces }] of plan.renders.entries()) {
    report(`Rendering ${name}…`)
    const samples = []
    for (const id of planSamples(inputs[i])) {
      const found = await load(id)
      if (!found) throw Error(`${name} cannot be rendered, because some of its audio is missing`)
      // The page keeps the original.
      samples.push([id, found.channels.map((data) => data.slice())])
    }
    signal?.throwIfAborted()
    const { channels, error } = await make({ rate, plan: inputs[i], samples, first, end }, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
    if (error) throw Error(error)
    signal?.throwIfAborted()
    for (const piece of pieces) {
      const from = piece.first - first
      files[piece.file] = { ...wav24({ rate, channels: channels.map((data) => data.subarray(from, piece.frames ? from + piece.frames : undefined)) }), sides: channels.length }
    }
  }

  const missing = []
  for (const { file, sample, name } of plan.files) {
    report('Writing recordings…')
    const found = await load(sample)
    if (found?.channels[0]?.length) files[file] = { ...wav24({ rate, channels: found.channels }), sides: found.channels.length }
    else {
      files[file] = { blob: null, frames: 0, sides: 1, louder: 1 }
      missing.push(name)
    }
  }
  signal?.throwIfAborted()
  const chance = crypto.getRandomValues(new Uint32Array(2))
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
  if (!app.made([...date, ...chance, ...files.flatMap(({ frames, sides, louder }) => [frames, sides, louder])])) throw Error('')
  const [head, tail] = [app.file(false), app.file(true)]
  const file = new Blob([head, ...files.filter(({ blob }) => blob).map(({ blob }) => blob), tail], { type: 'application/octet-stream' })
  return { file, name: `${fileName(plan.name)}.aaf`, missing }
}
