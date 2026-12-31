// Generated drums, chords, bass and melodies as audio. `makePart` runs on the page, `renderPart` in the worker.
import { alloc, lend, pull } from './wasm.js'
import { fetchPart, workerFault } from './late.js'

/** In the order `lab.wasm` numbers them. */
export const PARTS = ['drums', 'chords', 'bass', 'melody']
export const MODES = ['major', 'minor', 'dorian', 'mixolydian']

/** Frames between two progress reports. */
const PIECE = 48000

const WHOLE = ['style', 'tonic', 'bars', 'density', 'complexity', 'seed', 'variation', 'preset']
const DEFAULTS = {
  part: 'drums', style: 0, mode: 'major', tonic: 0, bars: 4, density: 65, complexity: 50, seed: 1, variation: 0,
  bpm: 120, rate: 48000, preset: 0, sound: [],
}

/** The names of all styles; a style's number is its place in the list. */
export function styleNames(x) {
  const names = []
  for (;;) {
    const name = pull(x, Uint8Array, (ptr, length) => x.lab_style(names.length, ptr, length))
    if (!name.length) return names
    names.push(new TextDecoder().decode(name))
  }
}

/**
 * Yields the part done, from 0 to 1, and returns `{ channels, rate, name, bpm }`. The settings are those of `DEFAULTS`,
 * where another `variation` changes only this part and keeps its chords and kick, or `notes` as `{ start, length, pitch, velocity }` in quarter notes with `beats`, `name` and a `preset` number or
 * `sound`, a value for each synth parameter.
 */
export function* renderPart(x, settings) {
  const s = { ...DEFAULTS, ...settings }
  // WebAssembly would silently cut these to whole numbers.
  for (const key of WHOLE) {
    if (!Number.isInteger(s[key]) || s[key] < 0 || s[key] >= 2 ** 32) throw Error(`The ${key} must be a whole number from 0`)
  }
  const handle = s.notes ? openNotes(x, s) : openPart(x, s)
  if (!handle) throw Error('These settings are out of range, or the audio would be too long')
  try {
    for (let done = 0; done < 1; ) {
      done = x.lab_run(handle, PIECE)
      if (done < 0) throw Error('The audio could not be made')
      yield done
    }
    const name = s.notes ? s.name ?? 'Notes' : `${styleNames(x)[s.style]} ${s.part}`
    return { channels: read(x, handle), rate: s.rate, name, bpm: s.bpm }
  } finally {
    x.lab_close(handle)
  }
}

function openPart(x, s) {
  const [part, mode] = [PARTS.indexOf(s.part), MODES.indexOf(s.mode)]
  if (part < 0 || mode < 0) return 0n
  return x.lab_part(part, s.style, mode, s.tonic, s.bars, s.density, s.complexity, s.seed, s.bpm, s.rate, s.variation)
}

function openNotes(x, s) {
  const notes = Float64Array.from(s.notes.flatMap((n) => [n.start, n.length, n.pitch, n.velocity]))
  return lend(x, [notes, Float64Array.from(s.sound)], (ptr, length, sound, values) =>
    x.lab_notes(ptr, length, s.preset, sound, values, s.beats, s.bpm, s.rate))
}

function read(x, handle) {
  const frames = x.lab_read(handle, 0, 0, 0, 0) >>> 0
  const ptrs = []
  try {
    for (let i = 0; i < 2; i++) ptrs.push(alloc(x, frames * 4))
    x.lab_read(handle, ptrs[0], frames, ptrs[1], frames)
    return ptrs.map((ptr) => new Float32Array(x.memory.buffer, ptr, frames).slice())
  } finally {
    for (const ptr of ptrs) x.blood_free(ptr, frames * 4)
  }
}

let labBytes

/** The bytes of lab.wasm, fetched once. */
export function loadLab() {
  labBytes ??= fetchPart(new URL('./lab.wasm', import.meta.url)).then((response) => {
    if (!response.ok) throw Error(`lab.wasm could not be loaded (${response.status})`)
    return response.arrayBuffer()
  }).catch((error) => {
    labBytes = undefined
    throw error
  })
  return labBytes
}

/**
 * Makes audio in a worker, ready to be placed like an imported file. See `renderPart` for the settings.
 * `onProgress` gets the part done. Aborting `signal` stops the work and rejects with its reason.
 */
export async function makePart(settings, { signal, onProgress, wasm } = {}) {
  wasm ??= await loadLab()
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./lab-worker.js', import.meta.url), { type: 'module' })
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal?.addEventListener('abort', abort)
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error))
        else if (data.result) resolve(data.result)
        else onProgress?.(data.progress)
      }
      worker.onerror = (event) => reject(Error(workerFault(event)))
      worker.postMessage({ wasm, settings })
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}
