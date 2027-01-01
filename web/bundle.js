// Portable .bloodline project files: an uncompressed ZIP holding bloodline.json, project.json and 32-bit float WAVs.
import { wording } from './desktop.js'
import { pluginEntries, readSounds } from './plugin-sounds.js'
import { breathe } from './wasm.js'

const FORMAT_VERSION = 1
const MIN_RATE = 8000
const MAX_RATE = 192000

const LFH_SIG = 0x04034b50
const DD_SIG = 0x08074b50
const CD_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const ZIP64_LOC_SIG = 0x07064b50

const ENCRYPTED_MASK = 0x0001 | 0x0040 | 0x2000
const DATA_DESCRIPTOR_FLAG = 0x0008
const PATCHED_FLAG = 0x0020
const UTF8_FLAG = 0x0800

// 1980-01-01 in MS-DOS date format.
const DOS_DATE = 0x0021
const ZIP_VERSION = 20

const U16_MAX = 0xffff
const U32_MAX = 0xffffffff
// Stay strictly below the ZIP64 sentinel values (0xFFFF and 0xFFFFFFFF).
const MAX_ZIP_ENTRIES = U16_MAX - 1
const MAX_ZIP_U32 = U32_MAX - 1
const MAX_COMMENT = 0xffff
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024
const MAX_WAV_CHUNKS = 1024
const WAVE_EXTENSIBLE = 0xfffe

// 12 RIFF + 26 fmt (18-byte WAVEFORMATEX) + 12 fact + 8 data.
const WAV_HEADER_BYTES = 58

// Bounded chunk sizes so multi-hour projects never need a second full copy in memory.
const CHUNK_FRAMES = 65536
const CHUNK_BYTES = 512 * 1024
const YIELD_BYTES = 2 * 1024 * 1024
// What `unpack` reads at once. The browser takes about as long for a small piece as for this.
const READ_BYTES = 4 * 1024 * 1024
const YIELD_ITEMS = 32

// Where packProject builds large files, in the browser's private storage. web/store.js keeps nothing there.
export const PACK_FOLDER = 'bloodline-packs'
// An older pack may still be downloading, here or in another tab, and no browser reports when that ends.
const PACK_KEEP_MS = 60 * 60 * 1000

/** The entries that hold the JSON of a whole project and of some tracks. A file has one of them. */
export const PROJECT_ENTRY = 'project.json'
export const TRACKS_ENTRY = 'tracks.json'

const NOT_PROJECT_ERROR = 'This file is not a Bloodline project.'
const ZIP64_ERROR = 'This project file is too large or uses ZIP64, which Bloodline cannot open.'
const MULTIDISK_ERROR = 'Multi-disk ZIP archives cannot be opened.'

const encoder = new TextEncoder()
const utf8Fatal = new TextDecoder('utf-8', { fatal: true })
const latin1 = new TextDecoder('latin1')

// The second table is for a byte with one more behind it, and so on, so that eight bytes take one step.
const CRC_TABLES = Array.from({ length: 8 }, () => new Uint32Array(256))
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLES[0][i] = c
}
for (let k = 1; k < 8; k++) {
  for (let i = 0; i < 256; i++) {
    const c = CRC_TABLES[k - 1][i]
    CRC_TABLES[k][i] = (c >>> 8) ^ CRC_TABLES[0][c & 0xff]
  }
}

export function crcUpdate(crc, bytes) {
  const [t0, t1, t2, t3, t4, t5, t6, t7] = CRC_TABLES
  // As a signed number, which the browser calculates with much faster.
  let c = crc | 0
  let i = 0
  // Whole words can only be read from an address that is a multiple of four.
  while (i < bytes.length && (bytes.byteOffset + i) % 4) c = t0[(c ^ bytes[i++]) & 0xff] ^ (c >>> 8)
  const count = (bytes.length - i) >>> 3 << 1
  const words = new Uint32Array(bytes.buffer, count ? bytes.byteOffset + i : 0, count)
  for (let w = 0; w < count; w += 2, i += 8) {
    const a = c ^ words[w]
    const b = words[w + 1]
    c = t7[a & 0xff] ^ t6[(a >>> 8) & 0xff] ^ t5[(a >>> 16) & 0xff] ^ t4[a >>> 24]
      ^ t3[b & 0xff] ^ t2[(b >>> 8) & 0xff] ^ t1[(b >>> 16) & 0xff] ^ t0[b >>> 24]
  }
  for (; i < bytes.length; i++) c = t0[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

function writeAscii(view, at, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
}

function readAscii(bytes, at, length) {
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[at + i])
  return out
}

function wavHeader(frames, channels, rate) {
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES))
  const blockAlign = channels * 4
  const dataSize = frames * blockAlign
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataSize, true)
  writeAscii(view, 8, 'WAVEfmt ')
  view.setUint32(16, 18, true) // WAVEFORMATEX with cbSize = 0
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 32, true)
  writeAscii(view, 38, 'fact')
  view.setUint32(42, 4, true)
  view.setUint32(46, frames, true)
  writeAscii(view, 50, 'data')
  view.setUint32(54, dataSize, true)
  return new Uint8Array(view.buffer)
}

// New buffers are zeroed: no flags, method 0 (stored) and no extra field need no writing. All entry names are ASCII.
function localHeader(name, size) {
  const bytes = new Uint8Array(30 + name.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, LFH_SIG, true)
  view.setUint16(4, ZIP_VERSION, true)
  view.setUint16(12, DOS_DATE, true)
  view.setUint32(18, size, true)
  view.setUint32(22, size, true)
  view.setUint16(26, name.length, true)
  writeAscii(view, 30, name)
  return bytes
}

function centralHeader(local, localOffset) {
  const bytes = new Uint8Array(16 + local.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, CD_SIG, true)
  view.setUint16(4, ZIP_VERSION, true)
  bytes.set(local.subarray(4, 30), 6) // both headers hold these fields in the same order
  view.setUint32(42, localOffset, true)
  bytes.set(local.subarray(30), 46)
  return bytes
}

function eocdRecord(entryCount, cdSize, cdOffset) {
  const bytes = new Uint8Array(22)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, EOCD_SIG, true)
  view.setUint16(8, entryCount, true)
  view.setUint16(10, entryCount, true)
  view.setUint32(12, cdSize, true)
  view.setUint32(16, cdOffset, true)
  return bytes
}

function checkSample(id, sample) {
  if (!Number.isInteger(id) || id < 0 || id > U32_MAX) {
    throw Error(`Sample id ${id} is not valid.`)
  }
  if (!sample || typeof sample !== 'object') throw Error(`Sample ${id} is missing its audio data.`)
  const { rate, channels } = sample
  if (!Number.isInteger(rate) || rate < MIN_RATE || rate > MAX_RATE) {
    throw Error(`Sample ${id} has an unsupported sample rate (${rate} Hz).`)
  }
  if (!Array.isArray(channels) || (channels.length !== 1 && channels.length !== 2)) {
    throw Error(`Sample ${id} must be mono or stereo (1 or 2 channels).`)
  }
  for (const data of channels) {
    if (!(data instanceof Float32Array)) throw Error(`Sample ${id} audio must be 32-bit float.`)
  }
  if (channels.length === 2 && channels[0].length !== channels[1].length) {
    throw Error(`Sample ${id} channels do not have the same length.`)
  }
}

function* byteChunks(bytes) {
  for (let at = 0; at < bytes.length; at += CHUNK_BYTES) yield bytes.subarray(at, at + CHUNK_BYTES)
}

/** Yields the WAV in pieces. A stereo piece is only valid until the next one: they share one buffer. */
function* wavChunks({ rate, channels }) {
  const frames = channels[0].length
  yield wavHeader(frames, channels.length, rate)
  if (channels.length === 1) {
    yield* byteChunks(new Uint8Array(channels[0].buffer, channels[0].byteOffset, channels[0].byteLength))
    return
  }
  // Copy bit patterns, not floats, so NaN payloads survive.
  const [left, right] = channels.map((ch) => new Uint32Array(ch.buffer, ch.byteOffset, ch.length))
  const both = new Uint32Array(CHUNK_FRAMES * 2)
  for (let at = 0; at < frames; at += CHUNK_FRAMES) {
    const count = Math.min(CHUNK_FRAMES, frames - at)
    for (let i = 0; i < count; i++) {
      both[i * 2] = left[at + i]
      both[i * 2 + 1] = right[at + i]
    }
    yield new Uint8Array(both.buffer, 0, count * 8)
  }
}

/**
 * Writes the archive with `put(data, position)`. A local header follows its data, when the checksum is known. An entry has
 * `chunks()`, or else a `write(put)` that puts its bytes at their place in the entry and resolves to what `crcUpdate` made of
 * them. The latter are written side by side.
 */
export async function writeArchive(entries, totalSize, put) {
  const directory = []
  let offset = 0
  let workBytes = 0
  let workItems = 0
  for (const { name, size, chunks, write } of entries) {
    const header = localHeader(name, size)
    const start = offset
    offset += header.length
    const finish = async (crc) => {
      new DataView(header.buffer).setUint32(14, crc ^ 0xffffffff, true)
      await put(header, start)
      return centralHeader(header, start)
    }
    if (write) {
      const from = offset
      offset += size
      directory.push(write((data, at) => put(data, from + at)).then(finish))
      continue
    }
    let crc = 0xffffffff
    for await (const chunk of chunks()) {
      crc = crcUpdate(crc, chunk)
      await put(chunk, offset)
      offset += chunk.length
      workBytes += chunk.length
      if (workBytes >= YIELD_BYTES) {
        workBytes = 0
        await breathe()
      }
    }
    directory.push(await finish(crc))
    if (++workItems % YIELD_ITEMS === 0) await breathe()
  }
  await put(new Blob([...await Promise.all(directory), eocdRecord(entries.length, totalSize - 22 - offset, offset)]), offset)
}

/** The folder for such files. */
export async function packFolder() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(PACK_FOLDER, { create: true })
}

/** Deletes packs that a closed page or an earlier download left behind. */
export async function deleteOldPacks(folder) {
  for await (const [name, handle] of folder.entries()) {
    try {
      if ((await handle.getFile()).lastModified < Date.now() - PACK_KEEP_MS) await folder.removeEntry(name)
    } catch (error) {
      console.warn('An old project file could not be deleted yet', error) // another tab may be using it
    }
  }
}

/** Builds the archive on disk, because Chrome cannot build a Blob of more than about 500 MB. */
async function packToFile(entries, totalSize) {
  const folder = await packFolder()
  await deleteOldPacks(folder)
  const name = `${crypto.randomUUID()}.zip`
  const handle = await folder.getFileHandle(name, { create: true })
  let writable
  try {
    writable = await handle.createWritable()
    await writeArchive(entries, totalSize, (data, position) => writable.write({ type: 'write', position, data }))
    await writable.close()
    const file = await handle.getFile()
    await file.slice(-22).arrayBuffer()
    return file
  } catch (error) {
    // Best effort: what cannot be deleted now is deleted by a later pack.
    await writable?.abort().catch(() => {})
    await folder.removeEntry(name).catch(() => {})
    throw error
  }
}

async function packToBlob(entries, totalSize) {
  const parts = []
  await writeArchive(entries, totalSize, (data, position) => {
    parts.push({ position, data: new Blob([data]) }) // a copy: the chunk's buffer is used again
  })
  parts.sort((a, b) => a.position - b.position)
  return new Blob(parts.map(({ data }) => data), { type: 'application/zip' })
}

/**
 * The entries of an archive and its size, for `writeArchive`. A sample may also be `{ sides, frames, read }`: then its audio is
 * read only when its turn comes, and it has to be as long as this says.
 */
export function archive(jsonName, json, samples, plugins) {
  if (!(json instanceof Uint8Array)) throw Error('Project data must be a Uint8Array.')
  if (!(samples instanceof Map)) throw Error('Samples must be provided as a Map.')

  const extras = pluginEntries(plugins)
  if (2 + samples.size + extras.length > MAX_ZIP_ENTRIES) {
    throw Error('This project has too many audio files for a .bloodline file.')
  }

  const manifest = { format: FORMAT_VERSION, samples: [] }
  const audio = []
  for (const [id, sample] of samples) {
    const name = `audio/${id}.wav`
    manifest.samples.push({ id, file: name })
    if (sample?.read) {
      const chunks = async function* () {
        const whole = await sample.read()
        checkSample(id, whole)
        yield* wavChunks(whole)
      }
      audio.push({ name, size: WAV_HEADER_BYTES + sample.sides * sample.frames * 4, chunks })
      continue
    }
    checkSample(id, sample)
    const size = WAV_HEADER_BYTES + sample.channels.length * sample.channels[0].byteLength
    audio.push({ name, size, chunks: () => wavChunks(sample) })
  }
  const manifestBytes = encoder.encode(JSON.stringify(manifest))
  const entries = [
    { name: 'bloodline.json', size: manifestBytes.length, chunks: () => byteChunks(manifestBytes) },
    { name: jsonName, size: json.length, chunks: () => byteChunks(json) },
    ...audio,
    ...extras.map(([name, data]) => ({ name, size: data.length, chunks: () => byteChunks(data) })),
  ]

  // Each name is in its local header (30 bytes) and its directory record (46 bytes). Every offset is below the total.
  const totalSize = entries.reduce((sum, { name, size }) => sum + 76 + 2 * name.length + size, 22)
  if (totalSize > MAX_ZIP_U32) throw Error('This project is too large for a .bloodline file (over 4 GB).')
  return { entries, totalSize }
}

/** Packs project JSON bytes and a Map of `id -> { rate, channels: [Float32Array] }` into a `.bloodline` Blob. */
export const packProject = (json, samples, plugins) => pack(PROJECT_ENTRY, json, samples, plugins)

/** Packs tracks in the same way. The name of the JSON entry says what a file holds. */
export async function pack(jsonName, json, samples, plugins) {
  const { entries, totalSize } = archive(jsonName, json, samples, plugins)
  let storageFull = false
  if (globalThis.navigator?.storage?.getDirectory && globalThis.FileSystemFileHandle?.prototype.createWritable) {
    try {
      return await packToFile(entries, totalSize)
    } catch (error) {
      // Private windows may refuse this storage. A Blob still holds a project of ordinary size.
      console.warn('The project file could not be built on disk', error)
      storageFull = error?.name === 'QuotaExceededError'
    }
  }
  const blob = await packToBlob(entries, totalSize)
  // Chrome returns a Blob it had no room for and reports that only when the Blob is read.
  try {
    await blob.slice(-22).arrayBuffer()
  } catch {
    throw Error(
      storageFull
        ? 'There is not enough storage space for this project file. Free some disk space and try again.'
        : wording('This project is too large for this browser to put in one file.', 'This project is too large to put in one file.'),
    )
  }
  return blob
}

async function readSlice(blob, offset, length) {
  if (length === 0) return new ArrayBuffer(0)
  let buf
  try {
    buf = await blob.slice(offset, offset + length).arrayBuffer()
  } catch {
    throw Error('Bloodline could not read this project file. Choose the file again.')
  }
  if (buf.byteLength !== length) throw Error('This project file is damaged (unexpected end of file).')
  return buf
}

function hasZip64Extra(extra) {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength)
  for (let p = 0; p + 4 <= extra.byteLength; ) {
    const id = view.getUint16(p, true)
    const size = view.getUint16(p + 2, true)
    if (p + 4 + size > extra.byteLength) return false
    if (id === 0x0001 && size > 0) return true
    p += 4 + size
  }
  return false
}

function decodeName(bytes, isUtf8) {
  try {
    return utf8Fatal.decode(bytes)
  } catch {
    if (isUtf8) throw Error('This project file is damaged (invalid file name).')
    return latin1.decode(bytes)
  }
}

async function findEocd(blob) {
  if (blob.size < 22) throw Error(NOT_PROJECT_ERROR)
  if (blob.size > U32_MAX) throw Error(ZIP64_ERROR)
  const tailStart = Math.max(0, blob.size - (22 + MAX_COMMENT))
  const tail = new Uint8Array(await readSlice(blob, tailStart, blob.size - tailStart))
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  for (let pos = tail.length - 22; pos >= 0; pos--) {
    if (view.getUint32(pos, true) !== EOCD_SIG) continue
    const commentLen = view.getUint16(pos + 20, true)
    if (pos + 22 + commentLen !== tail.length) continue
    return {
      offset: tailStart + pos,
      diskNumber: view.getUint16(pos + 4, true),
      cdDisk: view.getUint16(pos + 6, true),
      entriesOnDisk: view.getUint16(pos + 8, true),
      totalEntries: view.getUint16(pos + 10, true),
      cdSize: view.getUint32(pos + 12, true),
      cdOffset: view.getUint32(pos + 16, true),
    }
  }
  throw Error(NOT_PROJECT_ERROR)
}

async function readCentralDirectory(blob, cdOffset, cdSize, totalEntries) {
  const entries = new Map()
  const cdLimit = cdOffset + cdSize
  let filePos = cdOffset
  let buf = new Uint8Array(0)
  let bufPos = 0

  async function ensure(need) {
    if (buf.length - bufPos >= need) return
    const unread = buf.length - bufPos
    const remaining = cdLimit - (filePos + unread)
    if (unread + remaining < need) throw Error('This project file is damaged (truncated directory).')
    const toRead = Math.min(Math.max(CHUNK_BYTES, need - unread), remaining)
    const next = new Uint8Array(unread + toRead)
    if (unread > 0) next.set(buf.subarray(bufPos))
    next.set(new Uint8Array(await readSlice(blob, filePos + unread, toRead)), unread)
    buf = next
    bufPos = 0
  }

  for (let i = 0; i < totalEntries; i++) {
    await ensure(46)
    const view = new DataView(buf.buffer, buf.byteOffset + bufPos, 46)
    if (view.getUint32(0, true) !== CD_SIG) throw Error('This project file is damaged (invalid directory entry).')
    const flags = view.getUint16(8, true)
    const method = view.getUint16(10, true)
    const crc = view.getUint32(16, true)
    const compSize = view.getUint32(20, true)
    const uncompSize = view.getUint32(24, true)
    const nameLen = view.getUint16(28, true)
    const extraLen = view.getUint16(30, true)
    const commentLen = view.getUint16(32, true)
    const diskStart = view.getUint16(34, true)
    const localOffset = view.getUint32(42, true)

    if ((flags & ENCRYPTED_MASK) !== 0) throw Error('This project file is encrypted and cannot be opened.')
    if ((flags & PATCHED_FLAG) !== 0) throw Error('This project file uses an unsupported ZIP feature.')
    if (compSize === U32_MAX || uncompSize === U32_MAX || localOffset === U32_MAX || diskStart === U16_MAX) {
      throw Error(ZIP64_ERROR)
    }
    if (diskStart !== 0) throw Error(MULTIDISK_ERROR)
    if (method !== 0) {
      throw Error('This project file is compressed. Bloodline project files must be stored without compression.')
    }
    if (compSize !== uncompSize) throw Error('This project file is damaged (entry size mismatch).')
    if (nameLen === 0) throw Error('This project file is damaged (empty file name).')

    const recordLen = 46 + nameLen + extraLen + commentLen
    await ensure(recordLen)
    const nameBytes = buf.slice(bufPos + 46, bufPos + 46 + nameLen)
    const extraBytes = buf.subarray(bufPos + 46 + nameLen, bufPos + 46 + nameLen + extraLen)
    if (hasZip64Extra(extraBytes)) throw Error(ZIP64_ERROR)

    const name = decodeName(nameBytes, (flags & UTF8_FLAG) !== 0)
    if (entries.has(name)) throw Error('This project file is damaged (duplicate files in archive).')

    entries.set(name, { nameBytes, crc, size: uncompSize, localOffset, dataOffset: 0 })
    bufPos += recordLen
    filePos += recordLen
    if ((i + 1) % 256 === 0) await breathe()
  }

  if (filePos !== cdLimit) throw Error('This project file is damaged (unexpected data in directory).')
  return entries
}

const CHECKSUM_ERROR = 'This project file is damaged (a file failed its checksum).'

/**
 * Checks the headers of all entries, and the checksums of those that `later(entry)` does not leave to the caller. `watch.read(bytes)`
 * hears of every piece, and `watch.broken(entry)` may put up with an entry whose checksum is wrong.
 */
async function verifyEntries(blob, entries, cdOffset, watch, later = () => false) {
  const ordered = [...entries.values()].sort((a, b) => a.localOffset - b.localOffset)
  let prevEnd = 0
  let workBytes = 0
  let workItems = 0

  for (const entry of ordered) {
    if (entry.localOffset < prevEnd) throw Error('This project file is damaged (overlapping entries).')
    const headLen = 30 + entry.nameBytes.length
    const headBuf = await readSlice(blob, entry.localOffset, headLen)
    const view = new DataView(headBuf)
    if (view.getUint32(0, true) !== LFH_SIG) throw Error('This project file is damaged (invalid entry header).')

    const lFlags = view.getUint16(6, true)
    const lMethod = view.getUint16(8, true)
    const lNameLen = view.getUint16(26, true)
    const lExtraLen = view.getUint16(28, true)

    // The directory entry was already checked, so a local header that says otherwise is damage.
    if ((lFlags & (ENCRYPTED_MASK | PATCHED_FLAG)) !== 0 || lMethod !== 0) {
      throw Error('This project file is damaged (mismatched entry header).')
    }
    if (lNameLen !== entry.nameBytes.length) throw Error('This project file is damaged (mismatched file name).')
    const lName = new Uint8Array(headBuf, 30, lNameLen)
    for (let i = 0; i < lNameLen; i++) {
      if (lName[i] !== entry.nameBytes[i]) throw Error('This project file is damaged (mismatched file name).')
    }

    const extraStart = entry.localOffset + 30 + lNameLen
    const dataOffset = extraStart + lExtraLen
    const dataEnd = dataOffset + entry.size
    if (dataEnd > cdOffset) throw Error('This project file is damaged (entry extends past archive).')

    if (lExtraLen > 0) {
      const lExtra = new Uint8Array(await readSlice(blob, extraStart, lExtraLen))
      if (hasZip64Extra(lExtra)) throw Error(ZIP64_ERROR)
    }

    const hasDD = (lFlags & DATA_DESCRIPTOR_FLAG) !== 0
    // With a data descriptor, the header may leave the checksum and sizes at 0.
    const matches = (at, expected) => view.getUint32(at, true) === expected || (hasDD && view.getUint32(at, true) === 0)
    if (!matches(14, entry.crc) || !matches(18, entry.size) || !matches(22, entry.size)) {
      throw Error('This project file is damaged (mismatched entry header).')
    }
    prevEnd = dataEnd
    if (hasDD) {
      // The descriptor's signature is optional. The directory follows, so there are always 16 bytes to read.
      const dd = new DataView(await readSlice(blob, dataEnd, 16))
      const valuesAt = (at) => dd.getUint32(at, true) === entry.crc
        && dd.getUint32(at + 4, true) === entry.size
        && dd.getUint32(at + 8, true) === entry.size
      if (dd.getUint32(0, true) === DD_SIG && valuesAt(4)) prevEnd += 16
      else if (valuesAt(0)) prevEnd += 12
      else throw Error('This project file is damaged (invalid data descriptor).')
    }

    entry.dataOffset = dataOffset
    if (later(entry)) {
      entry.unchecked = true
      continue
    }

    let crc = 0xffffffff
    const keepBytes = entry.size <= MAX_MANIFEST_BYTES && (() => {
      const n = decodeName(entry.nameBytes)
      return n === 'bloodline.json' || n === PROJECT_ENTRY || n === TRACKS_ENTRY
    })()
    const kept = keepBytes ? new Uint8Array(entry.size) : null
    for (let at = dataOffset; at < dataEnd; at += CHUNK_BYTES) {
      const len = Math.min(CHUNK_BYTES, dataEnd - at)
      const piece = new Uint8Array(await readSlice(blob, at, len))
      crc = crcUpdate(crc, piece)
      if (kept) kept.set(piece, at - dataOffset)
      watch?.read(len)
      workBytes += len
      if (workBytes >= YIELD_BYTES) {
        workBytes = 0
        await breathe()
      }
    }
    if (((crc ^ 0xffffffff) >>> 0) !== entry.crc && !watch?.broken(entry)) {
      throw Error(CHECKSUM_ERROR)
    }
    if (kept) entry.bytes = kept

    workItems++
    if (workItems >= YIELD_ITEMS) {
      workItems = 0
      await breathe()
    }
  }
}

function parseManifest(bytes, entries) {
  let manifest
  try {
    manifest = JSON.parse(utf8Fatal.decode(bytes))
  } catch {
    throw Error('This project file is damaged (bloodline.json could not be read).')
  }
  const { format, samples } = manifest ?? {}
  if (!Number.isInteger(format)) throw Error('This project file is damaged (bloodline.json has no format version).')
  if (format !== FORMAT_VERSION) {
    throw Error(`This project uses format ${format}, which this version of Bloodline cannot open.`)
  }
  if (!Array.isArray(samples)) throw Error('This project file is damaged (invalid sample list in bloodline.json).')

  const seenIds = new Set()
  const seenFiles = new Set()
  return samples.map((item) => {
    const { id, file } = item ?? {}
    if (!Number.isInteger(id) || id < 0 || id > U32_MAX) {
      throw Error('This project file is damaged (invalid sample id in bloodline.json).')
    }
    if (seenIds.has(id)) throw Error('This project file is damaged (two samples share the same id).')
    seenIds.add(id)
    const entry = entries.get(file)
    if (!entry) throw Error('This project file is missing an audio file.')
    if (seenFiles.has(file)) throw Error('This project file is damaged (two samples refer to the same audio file).')
    seenFiles.add(file)
    return { id, entry }
  })
}

async function parseWavHeader(blob, entry) {
  const base = entry.dataOffset
  const size = entry.size
  if (size < 12) throw Error('An audio file in this project is not a valid WAV file.')

  const riffBuf = await readSlice(blob, base, 12)
  const riffBytes = new Uint8Array(riffBuf)
  const riffView = new DataView(riffBuf)
  if (readAscii(riffBytes, 0, 4) !== 'RIFF' || readAscii(riffBytes, 8, 4) !== 'WAVE') {
    throw Error('An audio file in this project is not a valid WAV file.')
  }
  const riffEnd = 8 + riffView.getUint32(4, true)
  if (riffEnd > size) throw Error('An audio file in this project is truncated.')

  let fmt = null
  let data = null
  let pos = 12
  let chunks = 0
  while (pos < riffEnd) {
    if (++chunks > MAX_WAV_CHUNKS) throw Error('An audio file in this project has too many WAV chunks.')
    const headBuf = await readSlice(blob, base + pos, 8)
    const id = readAscii(new Uint8Array(headBuf), 0, 4)
    const chunkSize = new DataView(headBuf).getUint32(4, true)
    const chunkStart = pos + 8
    const chunkEnd = chunkStart + chunkSize
    if (chunkEnd > riffEnd) throw Error('An audio file in this project is damaged (truncated WAV chunk).')

    if (id === 'fmt ') {
      if (fmt) throw Error('An audio file in this project is damaged (duplicate WAV format chunk).')
      if (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40) {
        throw Error('An audio file in this project is not a 32-bit float WAV.')
      }
      const fmtView = new DataView(await readSlice(blob, base + chunkStart, chunkSize))
      // The 40-byte extensible header keeps the real format in its sub-format field.
      const extensible = chunkSize === 40 && fmtView.getUint16(0, true) === WAVE_EXTENSIBLE
      const audioFormat = fmtView.getUint16(extensible ? 24 : 0, true)
      const channelCount = fmtView.getUint16(2, true)
      const sampleRate = fmtView.getUint32(4, true)
      const byteRate = fmtView.getUint32(8, true)
      const blockAlign = fmtView.getUint16(12, true)
      const bitsPerSample = fmtView.getUint16(14, true)
      const cbSize = chunkSize === 16 ? 0 : fmtView.getUint16(16, true)

      if (audioFormat !== 3 || bitsPerSample !== 32 || cbSize !== (extensible ? 22 : 0)) {
        throw Error('An audio file in this project is not a 32-bit float WAV.')
      }
      if (channelCount !== 1 && channelCount !== 2) {
        throw Error('An audio file in this project must be mono or stereo (1 or 2 channels).')
      }
      if (sampleRate < MIN_RATE || sampleRate > MAX_RATE) {
        throw Error(`An audio file in this project has an unsupported sample rate (${sampleRate} Hz).`)
      }
      if (blockAlign !== channelCount * 4 || byteRate !== sampleRate * blockAlign) {
        throw Error('An audio file in this project has a damaged WAV header.')
      }
      fmt = { rate: sampleRate, channelCount, blockAlign }
    } else if (id === 'data') {
      if (data) throw Error('An audio file in this project is damaged (duplicate WAV data chunk).')
      data = { offset: base + chunkStart, size: chunkSize }
    }

    pos = chunkEnd + (chunkSize % 2 && chunkEnd < riffEnd ? 1 : 0)
  }

  if (!fmt) throw Error('An audio file in this project is damaged (missing WAV format chunk).')
  if (!data) throw Error('An audio file in this project is damaged (missing WAV audio data).')
  if (data.size % fmt.blockAlign !== 0) {
    throw Error('An audio file in this project is damaged (incomplete audio frame).')
  }
  return { ...fmt, dataOffset: data.offset, dataSize: data.size, frames: data.size / fmt.blockAlign }
}

/** Unpacks a `.bloodline` Blob into `{ json: Uint8Array, samples: Map }`. Throws a user-facing Error on refusal. */
export async function unpackProject(blob) {
  return unpack(PROJECT_ENTRY, blob, TRACKS_ENTRY, 'This file holds tracks, not a whole song. Add them to a song instead.')
}

/**
 * Checks everything in a file but does not read its audio into memory. `watch` and `later` are those of `verifyEntries`. The checksum of a
 * recording that was left for later is still to be checked.
 */
async function openArchive(jsonName, blob, otherName, otherError, watch, later) {
  if (!blob || typeof blob.size !== 'number' || !Number.isInteger(blob.size) || blob.size < 0 || typeof blob.slice !== 'function') {
    throw Error('No project file was provided.')
  }

  const eocd = await findEocd(blob)
  if (
    eocd.diskNumber === U16_MAX
    || eocd.cdDisk === U16_MAX
    || eocd.entriesOnDisk === U16_MAX
    || eocd.totalEntries === U16_MAX
    || eocd.cdSize === U32_MAX
    || eocd.cdOffset === U32_MAX
  ) {
    throw Error(ZIP64_ERROR)
  }
  if (eocd.diskNumber !== 0 || eocd.cdDisk !== 0 || eocd.entriesOnDisk !== eocd.totalEntries) {
    throw Error(MULTIDISK_ERROR)
  }
  if (eocd.cdOffset + eocd.cdSize > eocd.offset) {
    throw Error('This project file is damaged (truncated directory).')
  }
  if (eocd.cdOffset + eocd.cdSize < eocd.offset) {
    if (eocd.offset - (eocd.cdOffset + eocd.cdSize) >= 20) {
      const loc = new DataView(await readSlice(blob, eocd.offset - 20, 4))
      if (loc.getUint32(0, true) === ZIP64_LOC_SIG) throw Error(ZIP64_ERROR)
    }
    throw Error('This project file is damaged (unexpected data before archive end).')
  }

  const entries = await readCentralDirectory(blob, eocd.cdOffset, eocd.cdSize, eocd.totalEntries)
  if (entries.has(otherName)) throw Error(otherError)
  await verifyEntries(blob, entries, eocd.cdOffset, watch, later)

  const manifestEntry = entries.get('bloodline.json')
  if (!manifestEntry) throw Error('This file is not a Bloodline project (missing bloodline.json).')
  if (manifestEntry.size > MAX_MANIFEST_BYTES) {
    throw Error('This project file is damaged (bloodline.json is too large).')
  }
  const projectEntry = entries.get(jsonName)
  if (!projectEntry) throw Error(`This file is not a Bloodline project (missing ${jsonName}).`)

  const manifestBytes = manifestEntry.bytes ?? new Uint8Array(await readSlice(blob, manifestEntry.dataOffset, manifestEntry.size))
  manifestEntry.bytes = null
  const sampleSpecs = parseManifest(manifestBytes, entries)

  // Validate every WAV header before allocating audio channel buffers.
  const wavSpecs = []
  for (let i = 0; i < sampleSpecs.length; i++) {
    const { id, entry } = sampleSpecs[i]
    wavSpecs.push({ id, entry, wav: watch?.lost.has(entry) ? null : await parseWavHeader(blob, entry) })
    if ((i + 1) % YIELD_ITEMS === 0) await breathe()
  }

  const json = projectEntry.bytes ?? new Uint8Array(await readSlice(blob, projectEntry.dataOffset, projectEntry.size))
  projectEntry.bytes = null
  return { entries, json, wavSpecs }
}

const readEntry = (blob) => (entry, bytes = entry.size) => readSlice(blob, entry.dataOffset, bytes)

/**
 * Reads all of a file, in pieces, and gives `{ json, samples, broken }`: `samples` has `{ rate, sides, frames }` by id, without
 * the audio, and `broken` the ids of those that are damaged. `read(bytes)` hears of every piece and may throw to stop.
 * Throws like `unpack` if anything else is wrong.
 */
export async function inspect(jsonName, blob, read = () => {}) {
  const lost = new Set()
  const broken = (entry) => /^audio\/\d+\.wav$/.test(decodeName(entry.nameBytes)) && !!lost.add(entry)
  const { entries, json, wavSpecs } = await openArchive(jsonName, blob, undefined, '', { read, broken, lost })
  await readSounds(entries, readEntry(blob), true)
  const bad = new Set(wavSpecs.filter(({ wav }) => !wav).map(({ id }) => id))
  // A recording that no list has keeps the file from opening as well. Its name says which it is.
  const known = new Set(wavSpecs.map(({ entry }) => entry))
  for (const entry of lost) if (!known.has(entry)) bad.add(Number(/\d+/.exec(decodeName(entry.nameBytes))[0]))
  return {
    json,
    samples: new Map(wavSpecs.filter(({ wav }) => wav).map(({ id, wav: { rate, channelCount, frames } }) => [id, { rate, sides: channelCount, frames }])),
    broken: [...bad],
  }
}

const isRecording = ({ nameBytes }) => latin1.decode(nameBytes).startsWith('audio/')

/** Unpacks a file whose JSON is in the entry `jsonName`. One with the entry `otherName` is refused with `otherError`. */
export async function unpack(jsonName, blob, otherName, otherError) {
  // The checksum of a recording is worked out while it is read, so that the file is read only once.
  const { entries, json, wavSpecs } = await openArchive(jsonName, blob, otherName, otherError, undefined, isRecording)
  const samples = new Map()
  let workBytes = 0

  /** Hands the bytes from `from` to `end` to `use` and returns the checksum with them. The next piece is read meanwhile. */
  async function pass(crc, from, end, use = () => {}) {
    const read = (at) => at < end ? readSlice(blob, at, Math.min(READ_BYTES, end - at)) : null
    let coming = read(from)
    for (let at = from; at < end; at += READ_BYTES) {
      const bytes = new Uint8Array(await coming)
      coming = read(at + READ_BYTES)
      // Whoever waits for it hears of an error.
      coming?.catch(() => {})
      crc = crcUpdate(crc, bytes)
      use(bytes, at - from)
      workBytes += bytes.length
      if (workBytes >= READ_BYTES) {
        workBytes = 0
        await breathe()
      }
    }
    return crc
  }

  for (const { id, entry, wav } of wavSpecs) {
    const { rate, channelCount, blockAlign, dataOffset, dataSize, frames } = wav
    const channels = Array.from({ length: channelCount }, () => new Float32Array(frames))
    const [left, right] = channels.map((ch) => new Uint32Array(ch.buffer, ch.byteOffset, ch.length))
    let crc = await pass(0xffffffff, entry.dataOffset, dataOffset)
    crc = await pass(crc, dataOffset, dataOffset + dataSize, (bytes, from) => {
      const at = from / blockAlign
      const src = new Uint32Array(bytes.buffer)
      if (channelCount === 1) return left.set(src, at)
      for (let i = 0; i < src.length / 2; i++) {
        left[at + i] = src[i * 2]
        right[at + i] = src[i * 2 + 1]
      }
    })
    crc = await pass(crc, dataOffset + dataSize, entry.dataOffset + entry.size)
    if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw Error(CHECKSUM_ERROR)
    entry.unchecked = false
    samples.set(id, { rate, channels })
  }
  // A file may have audio that its list does not name.
  for (const entry of entries.values()) {
    if (!entry.unchecked) continue
    const crc = await pass(0xffffffff, entry.dataOffset, entry.dataOffset + entry.size)
    if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw Error(CHECKSUM_ERROR)
  }

  const plugins = await readSounds(entries, readEntry(blob))
  return plugins ? { json, samples, plugins } : { json, samples }
}
