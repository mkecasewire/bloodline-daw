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

/** Other songs have a `vocals.wav` too, so a file found by its name alone must also have the size the set gives. */
const trusted = (file, matched, size) => matched > 1 || file.size === size

/** Looks for each wanted `{ path, size }` in a folder handle by the end of its path, longest first. */
export async function findInFolder(folder, wanted) {
  const found = []
  for (const { path, size } of wanted) {
    const names = split(path)
    let hit
    for (let i = 0; i < names.length && !hit; i++) {
      const file = await openPath(folder, names.slice(i))
      // The chosen folder's own name counts as part of the match.
      const matched = names.length - i + (i > 0 && names[i - 1] === folder.name?.normalize('NFC') ? 1 : 0)
      if (file && trusted(file, matched, size)) hit = file
    }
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

/** The same for browsers that hand over a list of all files in the folder. */
export function findInList(files, wanted) {
  const byName = new Map()
  for (const file of files) {
    const names = split(file.webkitRelativePath || file.name)
    const key = names.at(-1).toLowerCase()
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push({ file, names })
  }
  return wanted.map(({ path, size }) => {
    const names = split(path)
    let best
    let most = 0
    for (const { file, names: own } of byName.get(names.at(-1)?.toLowerCase()) ?? []) {
      let matched = 0
      while (matched < own.length && own.at(-1 - matched).toLowerCase() === names.at(-1 - matched)?.toLowerCase()) matched++
      if (matched > most && trusted(file, matched, size)) [best, most] = [file, matched]
    }
    return best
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
