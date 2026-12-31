// Unpacking an Ableton Live set and finding the audio files it names.
import { wording } from './desktop.js'

import { toBase64 } from './plugin-tracks.js'

// The limit of `ableton.read`.
const MAX_BYTES = 128 * 1024 * 1024
// The most settings of a plugin that the companion passes on.
const MAX_SETTINGS = 16 * 1024 * 1024

/** The XML inside a `.als` file, in pieces. Throws an Error whose message can be shown to the user. */
export async function* unpack(file) {
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (first !== 0x1f || second !== 0x8b) throw Error('it is not an Ableton Live set')
  let size = 0
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        throw Error('the file is damaged')
      })
      if (done) return
      size += value.length
      if (size > MAX_BYTES) throw Error('the set is too large')
      yield value
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

/** The whole XML inside a `.als` file, as bytes. */
export async function unpackSet(file) {
  const parts = []
  let size = 0
  for await (const part of unpack(file)) {
    parts.push(part)
    size += part.length
  }
  const xml = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    xml.set(part, at)
    at += part.length
  }
  return xml
}

const split = (path) => path.normalize('NFC').split('/').filter(Boolean)

// The folders that Live makes in every project. Two projects both have a `Samples/Imported/kick.wav`, so these prove nothing.
const COMMON = new Set(['samples', 'imported', 'recorded', 'processed', 'consolidate', 'crop', 'freeze', 'reverse', 'warp', 'stretch', 'slice', 'waveforms', 'audio files'])

/** The names of the folders in a path, to compare them. */
export const foldersOf = (path) => split(path.replaceAll('\\', '/').toLowerCase())

/** The folder of the project of a set in the folder `place`. Live keeps copies in `Backup`. */
export const projectOf = (place) => place.replace(/(^|\/)Backup$/i, '')

/**
 * How well a file in the folders `own` fits a file that a set wants from the folders `wanted`: how many folders `matched` from the
 * end, whether that is `sure`, and how `near` it is to `home`, the folder of the set, if that is known. All are lists of names
 * from `foldersOf`. A file that is not sure may only be taken if it has the size that the set gives.
 */
export function fit(own, wanted, home) {
  let matched = 0
  while (matched < own.length && matched < wanted.length && own.at(-1 - matched) === wanted.at(-1 - matched)) matched++
  const above = own.length - matched
  let near = 0
  while (home && near < home.length && own[near] === home[near]) near++
  const inside = !!home && near === home.length && above >= home.length && (matched > 0 || above === home.length)
  // The very place that the set names, as far as the browser tells it: `D:/Samples` is chosen for `D:/Samples/kick.wav`.
  const whole = matched > 0 && !above && wanted.slice(0, wanted.length - matched).every((name) => /^[a-z]:$/.test(name))
  return { matched, near, sure: inside || whole || own.slice(above).some((name) => !COMMON.has(name)) }
}

/** Sorts by `fit`, best first. */
export const byFit = (a, b) => b.sure - a.sure || b.matched - a.matched || b.near - a.near

/** Whether a file in the folders `own`, counted from the chosen folder, lies where a set wants it from, and below which project. */
export function placeIn(own, wanted) {
  const at = wanted.length - own.length
  return own.length && at > 0 && own.every((name, i) => name === wanted[at + i]) ? wanted.slice(0, at).join('/') : undefined
}

/** How long a WAV or AIFF file plays, in seconds, from its first bytes; undefined for others. */
export async function secondsOf(file) {
  const read = async (at, size) => new DataView(await file.slice(at, at + size).arrayBuffer())
  const text = (view, at) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4))
  try {
    const head = await read(0, 12)
    const wave = text(head, 0) === 'RIFF' && text(head, 8) === 'WAVE'
    if (!wave && !(text(head, 0) === 'FORM' && text(head, 8).startsWith('AIF'))) return undefined
    let rate = 0
    // The chunks in front of these are few.
    for (let at = 12, n = 0; n < 50; n++) {
      const chunk = await read(at, 26)
      const size = chunk.getUint32(4, wave)
      const name = text(chunk, 0)
      if (name === 'fmt ') rate = chunk.getUint32(16, true)
      if (name === 'data') return rate ? Math.min(size, file.size - at - 8) / rate : undefined
      // The rate has 80 bits: a power of two and 64 bits after the point.
      if (name === 'COMM') return chunk.getUint32(10) / (chunk.getUint32(18) * 2 ** ((chunk.getUint16(16) & 0x7fff) - 16383 - 31))
      at += 8 + size + (size & 1)
    }
  } catch {
    // Too short, damaged or gone.
  }
}

/** Give the decoder the file itself so it can read in slices. Only the companion supplies bytes without a Blob. */
export async function decodeSetFile(file, decode) {
  let input = file
  if (!(file instanceof Blob)) {
    try {
      input = new Blob([await file.arrayBuffer()])
    } catch {
      throw Error('it can no longer be opened')
    }
  }
  try {
    return await decode(input)
  } catch (error) {
    // A chosen file can move between finding it and the decoder reading it.
    if (error?.name === 'NotFoundError' || error?.name === 'NotReadableError') throw Error('it can no longer be opened')
    throw Error(wording('the browser cannot read this kind of file', 'Bloodline cannot read this kind of file'))
  }
}

/** Asks the companion app for each file by the path the set gives. */
export const findOnComputer = (companion, wanted) => Promise.all(wanted.map(({ path }) => companion.file(path).catch(() => undefined)))

/**
 * Only the matching VST3 effect can confirm that it understands the old settings.
 * Use a fresh instance per device. A refused chunk must never reach normal VST3 playback. `keep` gets the source, the new settings
 * in base64 and, for a plugin with automation, the list of its settings.
 */
export async function convertPluginSettings(companion, requests, rate, keep) {
  for (const { source, original, replacement, state, automated } of requests) {
    let plugin
    let converted
    let settings
    try {
      const bytes = Uint8Array.from(atob(state), c => c.charCodeAt(0))
      const opened = await companion.open(replacement, rate)
      plugin = opened.plugin
      await companion.setState(plugin, bytes, Number.parseInt(original, 16))
      const saved = await companion.state(plugin)
      if (saved.length && saved.length <= MAX_SETTINGS) converted = toBase64(saved)
      if (converted && automated && companion.settings) settings = await companion.settingsOf(plugin)
    } catch {
      // The import report says this replacement uses its defaults. The project keeps the original.
    } finally {
      if (plugin !== undefined) await companion.close(plugin).catch(() => {})
    }
    if (converted) keep(source, converted, settings)
  }
}
