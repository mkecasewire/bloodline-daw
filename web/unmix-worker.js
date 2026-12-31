// One song on its way through the trained model, which runs elsewhere. The page gives a piece of the song, gets what the model
// reads, and brings its answer. The parts gather here.
import { alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

const MEL = 800 * 128
const SPECTRUM = 4 * 801 * 1025

/** Has `use(ptr, ptr, ...)` write that many numbers each, and returns them. */
function take(x, lengths, use) {
  const ptrs = []
  try {
    for (const length of lengths) ptrs.push(alloc(x, length * 4))
    if (!use(...ptrs)) throw Error('Could not read the parts')
    return ptrs.map((ptr, i) => new Float32Array(x.memory.buffer, ptr, lengths[i]).slice())
  } finally {
    ptrs.forEach((ptr, i) => x.blood_free(ptr, lengths[i] * 4))
  }
}

function open(x, { rate, channels, frames }) {
  const handle = x.unmix_open(rate, channels, frames)
  if (!handle) throw Error('Unsupported recording')
  const result = Array.from({ length: 4 }, () => ({
    rate, channels: Array.from({ length: channels }, () => new Float32Array(frames)),
  }))
  const pieces = x.unmix_pieces(handle)
  let piece = 0
  let at = 0
  function ask() {
    const start = x.unmix_start(handle)
    const length = x.unmix_length(handle)
    if (length) {
      postMessage({ start, length, progress: piece / pieces })
      return
    }
    if (at !== frames) throw Error('The parts are not whole')
    postMessage({ result }, result.flatMap((part) => part.channels.map((c) => c.buffer)))
  }
  ask()
  return ({ sound, masks }) => {
    if (sound) {
      if (!lend(x, [sound[0], sound[1] ?? new Float32Array(0)], (...args) => x.unmix_feed(handle, ...args))) throw Error('Invalid audio samples')
      const [mel, spectrum] = take(x, [MEL, SPECTRUM], (a, b) => x.unmix_model(handle, a, MEL, b, SPECTRUM))
      postMessage({ mel, spectrum }, [mel.buffer, spectrum.buffer])
      return
    }
    if (!lend(x, [masks], (...args) => x.unmix_apply(handle, ...args))) throw Error('The answer of the model cannot be used')
    const count = x.unmix_ready(handle)
    if (count) {
      result.forEach(({ channels: sides }, part) => sides.forEach((side, i) => {
        side.set(take(x, [count], (ptr) => x.unmix_read(handle, part, i, ptr, count))[0], at)
      }))
    }
    at += count
    piece++
    ask()
  }
}

let step
globalThis.onmessage = async ({ data }) => {
  try {
    if (step) {
      step(data)
      return
    }
    const response = await fetchPart(new URL('./unmix.wasm', import.meta.url))
    if (!response.ok) throw Error('Could not load unmix.wasm')
    step = open(instantiate(await WebAssembly.compile(await response.arrayBuffer())), data)
  } catch (error) {
    postMessage({ error: error.message || 'Splitting failed' })
  }
}
