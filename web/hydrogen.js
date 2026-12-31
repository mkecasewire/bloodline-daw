// Songs and kits of the drum machine Hydrogen. A song (`.h2song`) is XML that names its recordings. A kit (`.h2drumkit`) is a TAR,
// often packed with gzip, with `drumkit.xml` beside its recordings. Nothing is written to a disk.
import { matchReaper } from './reaper.js'

const MAX_XML = 32 * 1024 * 1024 // dawproject.MAX_BYTES
const MAX_UNPACKED = 512 * 1024 * 1024
const MAX_FILES = 5000
const MAX_NAMES = 64 * 1024
const BLOCK = 512

const isSong = (file) => /\.h2song$/i.test(file.name)
const isKit = (file) => /\.h2drumkit$/i.test(file.name)
const isKitXml = (file) => file.name.toLowerCase() === 'drumkit.xml'
const pathOf = (file) => file.webkitRelativePath || file.name

/** The one song among the files, or else the one kit, packed or as a folder. */
export function findHydrogen(files) {
  for (const is of [isSong, isKit, isKitXml]) {
    const found = files.filter(is)
    if (found.length > 1 && is !== isKitXml) throw Error('Open one song or kit of Hydrogen at a time.')
    if (found.length === 1) return found[0]
  }
}

async function unzipped(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  if (head[0] !== 0x1f || head[1] !== 0x8b) return file
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read().catch(() => {
      throw Error('The kit is damaged: it cannot be unpacked.')
    })
    if (done) return new Blob(parts)
    size += value.length
    if (size > MAX_UNPACKED) {
      reader.cancel().catch(() => {})
      throw Error('The kit is larger than 512 MiB when it is unpacked.')
    }
    parts.push(value)
  }
}

const damaged = () => Error('The kit is damaged or not a TAR file.')

// Text up to the first zero.
function words(bytes) {
  const end = bytes.indexOf(0)
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end))
}

function octal(bytes) {
  // Numbers too large for their field are kept in another way, which no kit within the limits needs.
  const text = words(bytes).trim()
  if (!/^[0-7]+$/.test(text)) throw damaged()
  return parseInt(text, 8)
}

// The name in an extended header, whose lines are `length key=value`, with the length in bytes.
function paxPath(bytes) {
  let path
  for (let at = 0; at < bytes.length;) {
    const space = bytes.indexOf(32, at)
    const length = Number(space < 0 ? NaN : new TextDecoder().decode(bytes.subarray(at, space)))
    if (!Number.isInteger(length) || length <= space - at || at + length > bytes.length) throw damaged()
    const line = new TextDecoder().decode(bytes.subarray(space + 1, at + length - 1))
    if (line.startsWith('path=')) path = line.slice(5)
    at += length
  }
  return path
}

// A path inside the kit. One that leads outside refuses the whole kit.
function inside(path) {
  const names = path.replaceAll('\\', '/').split('/')
  if (/[\0-\x1f]/.test(path) || /^([\\/]|[a-z]:)/i.test(path) || names.includes('..')) throw Error('The kit was refused: it names a file outside its own folder.')
  return names.filter((name) => name && name !== '.').join('/')
}

/** The files of a kit, with their paths. Links and devices are passed over. */
export async function unpackKit(kit) {
  const tar = await unzipped(kit)
  if (tar.size > MAX_UNPACKED) throw Error('The kit is larger than 512 MiB when it is unpacked.')
  const read = async (at, size) => new Uint8Array(await tar.slice(at, at + size).arrayBuffer())
  const files = []
  let count = 0
  let longName
  for (let at = 0; at + BLOCK <= tar.size;) {
    const head = await read(at, BLOCK)
    at += BLOCK
    if (head.every((b) => b === 0)) break
    if (++count > MAX_FILES) throw Error(`The kit has more than ${MAX_FILES} files.`)
    // The sum counts its own field as spaces.
    const sum = head.reduce((all, b, i) => all + (i >= 148 && i < 156 ? 32 : b), 0)
    if (sum !== octal(head.subarray(148, 156))) throw damaged()
    const size = octal(head.subarray(124, 136))
    if (at + size > tar.size) throw damaged()
    const kind = String.fromCharCode(head[156])
    const body = at
    at += Math.ceil(size / BLOCK) * BLOCK
    if ('Lxg'.includes(kind)) {
      if (size > MAX_NAMES) throw damaged()
      const bytes = await read(body, size)
      if (kind === 'L') longName = words(bytes)
      if (kind === 'x') longName = paxPath(bytes) ?? longName
      continue
    }
    const prefix = words(head.subarray(257, 263)) === 'ustar' && head[262] === 0 ? words(head.subarray(345, 500)) : ''
    const path = inside(longName ?? (prefix ? `${prefix}/` : '') + words(head.subarray(0, 100)))
    longName = undefined
    // An empty name and `._` files are what some systems add by themselves.
    if (!'0\0'.includes(kind) || !path || path.split('/').some((name) => name.startsWith('._'))) continue
    const file = new File([tar.slice(body, body + size)], path.split('/').at(-1))
    files.push(Object.defineProperty(file, 'webkitRelativePath', { value: path }))
  }
  if (!count) throw damaged()
  return files
}

/** Every packed kit among the files is replaced by what is in it. */
export async function withKits(files) {
  const all = []
  for (const file of files) all.push(...(isKit(file) ? await unpackKit(file) : [file]))
  return all
}

/** What the app reads, the files around it, and the folder in which a kit has its recordings. */
export async function openHydrogenFile(selection) {
  const project = findHydrogen(selection)
  if (!project) throw Error('Choose one song (.h2song) or kit (.h2drumkit) of Hydrogen.')
  const kit = !isSong(project)
  const files = isKit(project) ? await unpackKit(project) : (await withKits(selection)).filter((file) => file !== project)
  const xml = isKit(project) ? files.filter(isKitXml).sort((a, b) => pathOf(a).length - pathOf(b).length)[0] : project
  if (!xml) throw Error('This kit of Hydrogen has no drumkit.xml.')
  if (xml.size > MAX_XML) throw Error('The Hydrogen file is larger than 32 MiB.')
  return {
    kit, files, name: project.name.replace(/\.(h2song|h2drumkit|xml)$/i, ''), bytes: new Uint8Array(await xml.arrayBuffer()),
    folder: kit ? pathOf(xml).slice(0, -xml.name.length) : undefined,
  }
}

/** Finds the recordings: those of a kit exactly where it says, and others by the end of their path. */
export function findRecordings(paths, found, files, folder) {
  if (folder !== undefined) {
    const own = new Map(files.map((file) => [pathOf(file).toLowerCase(), file]))
    paths.forEach((path, i) => {
      const file = own.get((folder + path.replaceAll('\\', '/')).toLowerCase())
      if (file && !found.has(i)) found.set(i, file)
    })
  }
  const missing = paths.map((_, i) => i).filter((i) => !found.has(i))
  matchReaper(files, missing.map((i) => paths[i])).forEach((file, i) => {
    if (file) found.set(missing[i], file)
  })
}

/** The import in the app: `open(files)` shows the preview, and `ask(argument)` answers the app's `HYDROGEN_FILE`. */
export function connectHydrogen({ app, lend, pull, status, enqueue, importSong, buildSet }) {
  let set = null

  function add(files) {
    if (!set) return
    const { exports, handle, wake } = app()
    findRecordings(set.needs.files, set.found, files, set.folder)
    const flags = Uint8Array.from(set.needs.files, (_, i) => (set.found.has(i) ? 1 : 0))
    lend(exports, [flags], (...slice) => exports.app_hydrogen_found(handle, ...slice))
    wake()
  }

  async function open(selection) {
    status('Reading the Hydrogen file…')
    const { exports, handle, wake } = app()
    try {
      const { kit, name, bytes, files, folder } = await openHydrogenFile(selection)
      if (!lend(exports, [new TextEncoder().encode(name), bytes], (...slices) => exports.app_hydrogen_open(handle, ...slices, kit))) return
      const paths = JSON.parse(new TextDecoder().decode(pull(exports, Uint8Array, (ptr, size) => exports.app_hydrogen_needs(handle, ptr, size))))
      set = { kit, name, folder, needs: { files: paths, sources: paths.map((_, file) => ({ file, map: [] })) }, found: new Map() }
      add(files)
    } finally {
      status('')
      wake()
    }
  }

  async function build(pending) {
    if (!pending || pending !== set) return
    try {
      await buildSet(pending, app().exports.app_hydrogen_build, 'The Hydrogen file did not fit.', {
        cancelled: () => pending !== set, requireFound: true, preset: pending.kit,
      })
      if (pending === set) set = null
    } catch (error) {
      // The old song and the preview stay as they are.
      if (pending === set) add([])
      throw error
    }
  }

  function choose(more, folder) {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder })
    input.onchange = () => {
      const files = [...input.files]
      if (files.length) enqueue(async () => (more ? add(await withKits(files)) : open(files)))
    }
    input.click()
  }

  function ask(argument) {
    if (argument < 0) set = null
    else if (argument === 1) {
      const pending = set
      // A kit goes into the open song.
      ;(pending?.kit ? enqueue : importSong)(() => build(pending), pending?.kit ? undefined : () => (set = null))
    } else choose(argument > 1, argument === 3)
  }

  return { open, ask }
}
