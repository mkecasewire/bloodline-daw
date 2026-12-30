// Unpacking an Ableton Live set and finding the audio files it names.

import { toBase64 } from './plugin-tracks.js'

// The limit of `ableton.read`.
const MAX_BYTES = 128 * 1024 * 1024
// The most settings of a plugin that the companion passes on.
const MAX_SETTINGS = 16 * 1024 * 1024

/** The XML inside a `.als` file, as bytes. Throws an Error whose message can be shown to the user. */
export async function unpackSet(file) {
  const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (first !== 0x1f || second !== 0x8b) throw Error('it is not an Ableton Live set')
  const parts = []
  let size = 0
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw Error('the file is damaged')
    })
    if (done) break
    size += value.length
    if (size > MAX_BYTES) {
      reader.cancel().catch(() => {})
      throw Error('the set is too large')
    }
    parts.push(value)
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

/** Whether a file is the one that the set was opened from. */
const isSet = (file, set) => !!set && file.name === set.name && file.size === set.size

/**
 * Looks for each wanted `{ path, size }` in a folder handle by the end of its path, longest first. `set` is the file of the set.
 * `onUnsure` gets a wanted file, the folder of one that has only its name and that file, if none is sure.
 */
export async function findInFolder(folder, wanted, { set, onUnsure = () => {} } = {}) {
  const root = foldersOf(folder.name ?? '')
  const own = set && (await openPath(folder, [set.name]))
  const home = own && isSet(own, set) ? root : undefined
  const found = []
  for (const file of wanted) {
    const names = split(file.path)
    let hit
    let place
    let other
    for (let i = 0; i < names.length && !hit; i++) {
      const inside = names.slice(i, -1)
      const one = await openPath(folder, names.slice(i))
      if (!one) continue
      if (fit([...root, ...foldersOf(inside.join('/'))], foldersOf(names.slice(0, -1).join('/')), home).sure || one.size === file.size) hit = one
      else if (!other) [other, place] = [one, [folder.name, ...inside].filter(Boolean).join('/')]
    }
    if (!hit && other) onUnsure(file, place, other)
    found.push(hit)
  }
  return found
}

/** Asks the companion app for each file by the path the set gives. */
export const findOnComputer = (companion, wanted) => Promise.all(wanted.map(({ path }) => companion.file(path).catch(() => undefined)))

async function openPath(folder, names) {
  try {
    let at = folder
    for (const name of names.slice(0, -1)) at = await at.getDirectoryHandle(name)
    return await (await at.getFileHandle(names.at(-1))).getFile()
  } catch (error) {
    // Not there, not of that kind, or a name such as `D:` that no entry can have.
    if (['NotFoundError', 'TypeMismatchError', 'TypeError'].includes(error.name)) return undefined
    throw Error(`The folder could not be read: ${error.message}`)
  }
}

/** The same for browsers that hand over a list of all files in the folder, and for a dropped folder, whose files come as `{ file, path }`. */
export function findInList(files, wanted, { set, onUnsure = () => {} } = {}) {
  const byName = new Map()
  const homes = []
  for (const item of files) {
    const file = item.file ?? item
    const names = split(item.path || file.webkitRelativePath || file.name)
    const key = names.pop().toLowerCase()
    const place = names.join('/')
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push({ file, place, own: foldersOf(place) })
    if (isSet(file, set)) homes.push(foldersOf(projectOf(place)))
  }
  // Two copies of the set could both be the one.
  const home = homes.length === 1 ? homes[0] : undefined
  return wanted.map((file) => {
    const names = split(file.path)
    const key = names.pop()?.toLowerCase()
    const folders = foldersOf(names.join('/'))
    const same = (byName.get(key) ?? []).map((one) => ({ ...one, ...fit(one.own, folders, home), right: one.file.size === file.size }))
    same.sort((a, b) => b.sure - a.sure || b.matched - a.matched || b.right - a.right || byFit(a, b))
    const best = same.find((one) => one.sure || one.right)
    if (!best && same.length) onUnsure(file, same[0].place, same[0].file)
    return best?.file
  })
}

/**
 * Only the matching VST3 effect can confirm that it understands the old settings.
 * Use a fresh instance per device. A refused chunk must never reach normal VST3 playback.
 */
export async function convertPluginSettings(companion, requests, rate, keep) {
  for (const { source, original, replacement, state } of requests) {
    let plugin
    let converted
    try {
      const bytes = Uint8Array.from(atob(state), c => c.charCodeAt(0))
      const opened = await companion.open(replacement, rate)
      plugin = opened.plugin
      await companion.setState(plugin, bytes, Number.parseInt(original, 16))
      const saved = await companion.state(plugin)
      if (saved.length && saved.length <= MAX_SETTINGS) converted = toBase64(saved)
    } catch {
      // The import report says this replacement uses its defaults. The project keeps the original.
    } finally {
      if (plugin !== undefined) await companion.close(plugin).catch(() => {})
    }
    if (converted) keep(source, converted)
  }
}
