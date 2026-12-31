// REAPER paths are labels. Only the files selected or dropped by the user can become recordings.
const MAX_PROJECT = 32 * 1024 * 1024 // reaper.read
const MAX_EXPANDED = 512 * 1024 * 1024
const MAX_ENTRIES = 10000
// An older Audacity project has a file for every six seconds of each channel.
const MAX_DROPPED = 50000
const isProject = (file) => /\.rpp$/i.test(file.name)

function located(file, path) {
  Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

/** Expand the entries captured by webkitGetAsEntry during a drop. A directory may arrive in several batches. */
export async function reaperDrop(entries) {
  const files = []
  let count = 0
  async function visit(entry, parent) {
    const path = parent + entry.name
    if (++count > MAX_DROPPED || path.length > 4096) throw Error('The dropped folder is too large.')
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject))
      files.push(located(file, path))
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        for (const child of batch) await visit(child, path + '/')
      }
    }
  }
  for (const entry of entries) await visit(entry, '')
  return files
}

export async function reaperProject(files) {
  let selected = [...files]
  if (!selected.some(isProject)) {
    const archives = selected.filter((file) => /\.zip$/i.test(file.name))
    if (archives.length === 1) {
      selected = selected.filter((file) => file !== archives[0]).concat(await unzip(archives[0]))
    }
  }
  const projects = selected.filter(isProject)
  if (projects.length !== 1) throw Error('Choose one REAPER project (.rpp) or a ZIP containing one project.')
  const [project] = projects
  if (project.size > MAX_PROJECT) throw Error('The REAPER project is larger than 32 MiB.')
  const bytes = new Uint8Array(await project.arrayBuffer())
  return { name: project.name.slice(0, -4), bytes, files: selected.filter((file) => file !== project) }
}

const parts = (path) => path.normalize('NFC').toLowerCase().split(/[\\/]/).filter((part) => part && part !== '.')

/** Require a unique longest matching suffix in both directions, so two takes cannot share one recording. */
export function matchReaper(files, paths) {
  // A recording that is also played backwards is asked for twice.
  const once = [...new Set(paths)]
  const matches = matchPaths(files, once)
  return paths.map((path) => matches[once.indexOf(path)])
}

/** A recording that plays from its end. */
export function turned({ channels, ...rest }) {
  return { ...rest, channels: channels.map((data) => data.slice().reverse()) }
}

function matchPaths(files, paths) {
  const byName = new Map()
  for (const file of new Set(files)) {
    const names = parts(file.webkitRelativePath || file.name)
    const key = names.at(-1)
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push({ file, names, longest: 0 })
  }
  const matches = paths.map((path, index) => {
    if (/[\0\r\n]|[\\/]$|^[a-z][a-z0-9+.-]+:/i.test(path)) return undefined
    const wanted = parts(path)
    let best
    let longest = 0
    for (const candidate of byName.get(wanted.at(-1)) ?? []) {
      const { names } = candidate
      let n = 1
      while (n < names.length && names.at(-1 - n) === wanted.at(-1 - n)) n++
      if (n === candidate.longest) candidate.index = undefined
      if (n > candidate.longest) {
        candidate.longest = n
        candidate.index = index
      }
      if (n === longest) best = undefined
      if (n > longest) {
        longest = n
        best = candidate
      }
    }
    return best
  })
  return matches.map((candidate, index) => candidate?.index === index ? candidate.file : undefined)
}

// The Bloodline bundle reader accepts stored entries only. REAPER folders also commonly use deflate.
const crcTable = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function check(ok) {
  if (!ok) throw Error('The ZIP is damaged or unsupported.')
}

async function read(blob, offset, length) {
  check(offset >= 0 && offset + length <= blob.size)
  const buffer = await blob.slice(offset, offset + length).arrayBuffer()
  check(buffer.byteLength === length)
  return new DataView(buffer)
}

const word = (view, offset) => view.getUint16(offset, true)
const number = (view, offset) => view.getUint32(offset, true)

async function unpack(blob, entry) {
  const { method, size, crc, path } = entry
  let stream
  if (method === 8) {
    // ZIP contains raw deflate. A gzip header and trailer let gzip-only browsers decode it too.
    const header = Uint8Array.of(31, 139, 8, 0, 0, 0, 0, 0, 0, 255)
    const trailer = new DataView(new ArrayBuffer(8))
    trailer.setUint32(0, crc, true)
    trailer.setUint32(4, size, true)
    stream = new Blob([header, blob, trailer]).stream().pipeThrough(new DecompressionStream('gzip'))
  } else {
    stream = blob.stream()
  }
  const chunks = []
  const reader = stream.getReader()
  let length = 0
  let sum = -1
  for (;;) {
    const { value, done } = await reader.read().catch(() => {
      throw Error('The ZIP is damaged.')
    })
    if (done) break
    length += value.length
    if (length > size) {
      reader.cancel().catch(() => {})
      throw Error('A file in the ZIP is larger than declared.')
    }
    for (let i = 0; i < value.length; i++) sum = crcTable[(sum ^ value[i]) & 255] ^ (sum >>> 8)
    if (method === 8) chunks.push(value)
  }
  check(length === size && (~sum >>> 0) === crc)
  return located(new File(method === 8 ? chunks : [blob], path.split('/').at(-1)), path)
}

/** The files of a ZIP, with their paths. Nothing is written to a disk. */
export async function unzip(blob) {
  // Find the end record before the optional comment. Only a single disk and 32-bit offsets are supported.
  const tailSize = Math.min(blob.size, 22 + 65535)
  const tail = await read(blob, blob.size - tailSize, tailSize)
  let end = tailSize - 22
  while (end >= 0 && (number(tail, end) !== 0x06054b50 || end + 22 + word(tail, end + 20) !== tailSize)) end--
  check(end >= 0 && number(tail, end + 4) === 0)
  const count = word(tail, end + 10)
  const length = number(tail, end + 12)
  const offset = number(tail, end + 16)
  check(count === word(tail, end + 8) && offset + length === blob.size - tailSize + end)
  if (count > MAX_ENTRIES || length > 8 * 1024 * 1024) throw Error('The ZIP directory is too large.')
  const dir = await read(blob, offset, length)
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  const entries = []
  const paths = new Set()
  let cursor = 0
  let total = 0
  for (let i = 0; i < count; i++) {
    check(cursor + 46 <= length && number(dir, cursor) === 0x02014b50)
    const flags = word(dir, cursor + 8)
    const method = word(dir, cursor + 10)
    const crc = number(dir, cursor + 16)
    const packed = number(dir, cursor + 20)
    const size = number(dir, cursor + 24)
    const n = word(dir, cursor + 28)
    const local = number(dir, cursor + 42)
    check(!(flags & ~0x80e) && word(dir, cursor + 34) === 0 && (method === 8 || (method === 0 && size === packed)))
    check(n > 0 && n <= 4096 && cursor + 46 + n <= length)
    const name = new Uint8Array(dir.buffer, cursor + 46, n)
    let path
    try {
      path = utf8.decode(name).replaceAll('\\', '/')
    } catch {
      throw Error('A file name in the ZIP is not UTF-8.')
    }
    const segments = path.split('/')
    if (path.endsWith('/')) segments.pop()
    check(!/[\0-\x1f:]/.test(path) && segments.every((s) => s && s !== '..' && s !== '.') && !paths.has(path))
    paths.add(path)
    total += size
    if (total > MAX_EXPANDED) throw Error('The ZIP expands to more than 512 MiB.')
    if (/\.rpp$/i.test(path) && size > MAX_PROJECT) throw Error('The REAPER project is larger than 32 MiB.')
    entries.push({ local, name, path, flags, method, crc, packed, size })
    cursor += 46 + n + word(dir, cursor + 30) + word(dir, cursor + 32)
  }
  check(cursor === length)

  // Check local headers and ranges in disk order. No entry is written to a file system.
  const files = []
  let previous = 0
  for (const entry of entries.sort((a, b) => a.local - b.local)) {
    const { local, name, path, flags, method, crc, packed, size } = entry
    check(local >= previous && local + 30 + name.length <= offset)
    const head = await read(blob, local, 30 + name.length)
    check(number(head, 0) === 0x04034b50 && word(head, 6) === flags && word(head, 8) === method)
    check(word(head, 26) === name.length && name.every((b, i) => b === head.getUint8(30 + i)))
    const start = local + 30 + name.length + word(head, 28)
    previous = start + packed
    if (flags & 8) {
      // Streaming writers put the CRC and sizes after the compressed data, with an optional signature.
      const descriptor = await read(blob, previous, 16)
      const at = number(descriptor, 0) === 0x08074b50 ? 4 : 0
      const sizes = [number(descriptor, at + 4), number(descriptor, at + 8)]
      // Guitar Pro writes the two sizes the other way round.
      check(number(descriptor, at) === crc && (sizes[0] === packed && sizes[1] === size || sizes[0] === size && sizes[1] === packed))
      previous += at + 12
    } else {
      check(number(head, 14) === crc && number(head, 18) === packed && number(head, 22) === size)
    }
    check(previous <= offset)
    if (path.endsWith('/') || path.startsWith('__MACOSX/')) continue
    files.push(await unpack(blob.slice(start, start + packed), entry))
  }
  return files
}
