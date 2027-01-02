// "Pack of loops to give away…": every loop as a WAV file of exactly its bars, one after the other into one ZIP. app/loop_pack.blood
// says which. As a worker, this file makes one loop.
import { Engine } from './engine.js'
import { zipFiles } from './export-zip.js'
import { join } from './file-tags.js'
import { fileName } from './stems.js'
import { chunks, planSamples } from './wasm.js'
import { toFrame, wavHead, wavPlace } from './wav-place.js'
import { encodeWav, mixAtRate, renderMix } from './wav.js'

// The blocks of `renderMix` and `mixAtRate`, except for the last one.
const BLOCK = 4096
// How long a step at the seam is spread out, and how many frames on either side tell how rough the sound is by itself.
const SEAM_S = 0.005
const NEAR = 64
// -80 dB. Nobody hears a smaller step.
const NO_STEP = 1e-4
const ABOUT = 'About this pack.txt'

/** Has the end of a mix lead to its beginning. A seam that is no rougher than the sound around it stays as it is. */
export function closeSeam(mix, rate, onStep) {
  const { blocks, frames } = mix
  const length = Math.min(Math.round(SEAM_S * rate), frames >> 2)
  if (length < 2) return mix
  let peak = mix.peak
  for (const side of [0, 1]) {
    const at = (i) => blocks[Math.floor(i / BLOCK)][side][i % BLOCK]
    let rough = 0
    for (let i = 1; i < Math.min(NEAR, length); i++) {
      rough = Math.max(rough, Math.abs(at(i) - at(i - 1)), Math.abs(at(frames - i) - at(frames - i - 1)))
    }
    const step = at(0) - at(frames - 1)
    if (Math.abs(step) <= 1.5 * rough + NO_STEP) continue
    onStep?.()
    for (let i = 0; i < length; i++) {
      const place = frames - 1 - i
      const value = at(place) + step * (0.5 + 0.5 * Math.cos((Math.PI * i) / length))
      blocks[Math.floor(place / BLOCK)][side][place % BLOCK] = value
      peak = Math.max(peak, Math.abs(value))
    }
  }
  return { ...mix, peak }
}

function toMono({ blocks, frames }) {
  let peak = 0
  const made = blocks.map(([left, right]) => {
    const both = left.map((x, i) => (x + right[i]) / 2)
    for (const x of both) peak = Math.max(peak, Math.abs(x))
    return [both, both]
  })
  return { blocks: made, frames, peak }
}

/** Every second sample of some stereo bytes. */
function leftOnly(bytes, width) {
  const out = new Uint8Array(bytes.length / 2)
  for (let to = 0, from = 0; to < out.length; to += width, from += 2 * width) {
    for (let k = 0; k < width; k++) out[to + k] = bytes[from + k]
  }
  return out
}

/** What a loop of so many `seconds` has around its sound: the head of its file and what follows. */
function frame({ seconds, rate, bits, mono, bpm, signature, key }) {
  const frames = toFrame(seconds, rate)
  const channels = mono ? 1 : 2
  const size = (frames * channels * bits) / 8
  const after = join(new Uint8Array(size % 2), wavPlace({ rate, start: 0, frames, bpm, signature, key, loop: true }))
  return { frames, size, after, head: wavHead({ rate, channels, bits, size, after: after.length }) }
}

/** The bytes of a loop's file, known before it is made. */
export function loopSize(loop) {
  const { head, size, after } = frame(loop)
  return head.length + size + after.length
}

/**
 * Plays the plan of a loop at `projectRate` and returns its WAV file. `samples` are `[id, channels]`. With `fold` what rings on after
 * the end goes into the beginning, otherwise it is cut.
 */
export async function makeLoop({ wasm, projectRate, plan, samples, fold, ...loop }, onStep) {
  const { seconds, rate, bits, mono } = loop
  const engine = new Engine(await WebAssembly.compile(wasm), projectRate)
  for (const [id, channels] of samples) {
    if (!engine.begin(id, channels.length, channels[0].length)) throw Error('there is not enough memory')
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  const played = await renderMix(engine, plan, projectRate, { startSec: 0, endSec: toFrame(seconds, projectRate) / projectRate, foldTail: fold })
  const { frames, head, after } = frame(loop)
  const mix = await mixAtRate(engine.x, closeSeam(played, projectRate, onStep), projectRate, rate, { loop: true, targetFrames: frames })
  const [, ...sound] = await encodeWav(mono ? toMono(mix) : mix, rate, { bits, wasm: engine.x })
  return join(head, ...(mono ? sound.map((part) => leftOnly(part, bits / 8)) : sound), after)
}

/**
 * Makes the ZIP, with one loop in memory at a time. `app` calls the `app_loop_pack_*` functions, `load(id)` resolves to a recording
 * as the engine plays it at `rate`, or to nothing if it is missing, and `make(job, transfer)` runs `makeLoop` in a worker.
 * `onProgress(part, words)` hears how far it is. Resolves to the ZIP, its name and the number of loops.
 */
export async function savePack({ app, rate, load, make, listen }, onProgress = () => {}, signal) {
  const pack = app.plan()
  if (!pack) throw Error('the song cannot be read')
  const { bits, mono, fold, loops } = pack
  // All plans and notes at once, so that they belong to the song as it is now. The sound is what takes room.
  const plans = loops.map((_, i) => app.input(i))
  const empty = plans.findIndex((plan) => !plan.length)
  if (empty >= 0) throw Error(`${loops[empty].name} cannot be made any more`)
  const files = [{ name: ABOUT, blob: new Blob([pack.about]) }]
  let far = 0
  let words = ''
  for (const [i, { name, path, midi, seconds, bpm, key }] of loops.entries()) {
    const plan = plans[i]
    const loop = { seconds, rate: pack.rate, bits, mono, bpm, signature: plan[2], key }
    files.push({
      name: path,
      size: loopSize(loop),
      async *chunks() {
        signal?.throwIfAborted()
        words = `Loop ${i + 1} of ${loops.length}…`
        onProgress(far, words)
        const samples = []
        for (const id of planSamples(plan)) {
          const found = await load(id)
          if (!found) throw Error(`the audio of ${name} is missing`)
          // The page keeps the original.
          samples.push([id, found.channels.map((data) => data.slice())])
        }
        signal?.throwIfAborted()
        const { file, error, step } = await make({ projectRate: rate, plan, samples, fold, ...loop }, samples.flatMap(([, sides]) => sides.map((data) => data.buffer)))
        if (error) throw Error(`${name}: ${error}`)
        if (listen) await listen(file, step)
        yield file
      },
    })
    if (midi) files.push({ name: midi, blob: new Blob([app.midi(i)]) })
  }
  if (listen) {
    if (loops.length !== 1) throw Error('Choose one loop to hear')
    for await (const _ of files[1].chunks()) signal?.throwIfAborted()
    return
  }
  // The writer goes back to complete the heads of the files.
  const file = await zipFiles(files, (part) => onProgress((far = Math.max(far, part)), words), signal)
  return { file, name: `${fileName(pack.name)} loops.zip`, count: loops.length }
}

if (typeof WorkerGlobalScope !== 'undefined') {
  onmessage = async ({ data }) => {
    try {
      let step = false
      const file = await makeLoop(data, () => { step = true })
      postMessage({ file, step }, [file.buffer])
    } catch (error) {
      postMessage({ error: error instanceof WebAssembly.RuntimeError || error instanceof RangeError ? 'there is not enough memory' : error.message })
    }
  }
}
