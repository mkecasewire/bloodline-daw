// Streaming DAWproject (.dawproject) open, preview, and save helpers.
// Keeps memory bounded to one entry at a time so large archives do not fill RAM.
import { isSafeArchivePath, serializeMetadataXml } from './dawproject.js'

const LFH_SIG = 0x04034b50
const DD_SIG = 0x08074b50
const CD_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50

const MAX_COMMENT = 0xffff
const MAX_ENTRIES = 10000
const MAX_XML_BYTES = 32 * 1024 * 1024
const MAX_ENTRY_BYTES = 1024 * 1024 * 1024
const MAX_TOTAL_BYTES = 4 * 1024 * 1024 * 1024

const encoder = new TextEncoder()
const utf8Fatal = new TextDecoder('utf-8', { fatal: true })

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}

function crcUpdate(crc, bytes) {
  let c = crc
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return c
}

function crc32(bytes) {
  return (crcUpdate(0xffffffff, bytes) ^ 0xffffffff) >>> 0
}

function check(ok, message) {
  if (!ok) throw Error(message)
}

function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError')
}

async function readSlice(blob, offset, length) {
  check(offset >= 0 && length >= 0 && offset + length <= blob.size, 'This DAWproject file is damaged (unexpected end of file).')
  if (length === 0) return new Uint8Array(0)
  const buf = await blob.slice(offset, offset + length).arrayBuffer()
  check(buf.byteLength === length, 'This DAWproject file is damaged (unexpected end of file).')
  return new Uint8Array(buf)
}

/** Returns true when a File or name has the `.dawproject` extension. */
export function isDawprojectFile(file) {
  const name = typeof file === 'string' ? file : file?.name ?? ''
  return /\.dawproject$/i.test(name)
}

/** Finds the single `.dawproject` archive in a selection of dropped or picked files, if present. */
export function findDawproject(files) {
  const matches = [...files].filter(isDawprojectFile)
  if (matches.length !== 1) return null
  return matches[0]
}

/**
 * Reads only the ZIP central directory of a `.dawproject` Blob without inflating any audio entries.
 * Returns `{ entries: Map<string, Entry> }`.
 */
export async function indexDawproject(blob) {
  check(blob && typeof blob.size === 'number' && typeof blob.slice === 'function', 'No DAWproject file was provided.')
  check(blob.size >= 22, 'This file is not a DAWproject archive.')
  const tailSize = Math.min(blob.size, 22 + MAX_COMMENT)
  const tail = await readSlice(blob, blob.size - tailSize, tailSize)
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)

  let end = tailSize - 22
  while (end >= 0 && (tv.getUint32(end, true) !== EOCD_SIG || end + 22 + tv.getUint16(end + 20, true) !== tailSize)) end--
  check(end >= 0 && tv.getUint32(end + 4, true) === 0, 'This file is not a supported DAWproject archive.')

  const count = tv.getUint16(end + 10, true)
  const cdSize = tv.getUint32(end + 12, true)
  const cdOffset = tv.getUint32(end + 16, true)
  check(count === tv.getUint16(end + 8, true), 'This DAWproject file is damaged (mismatched directory count).')
  check(cdOffset + cdSize === blob.size - tailSize + end, 'This DAWproject file is damaged (bad directory offset).')
  check(count <= MAX_ENTRIES && cdSize <= 8 * 1024 * 1024, 'This DAWproject archive has too many entries.')

  const cd = await readSlice(blob, cdOffset, cdSize)
  const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength)
  const entries = new Map()
  let at = 0
  let total = 0

  for (let i = 0; i < count; i++) {
    check(at + 46 <= cdSize && cv.getUint32(at, true) === CD_SIG, 'This DAWproject file is damaged (bad directory entry).')
    const flags = cv.getUint16(at + 8, true)
    const method = cv.getUint16(at + 10, true)
    const crc = cv.getUint32(at + 16, true)
    const packed = cv.getUint32(at + 20, true)
    const size = cv.getUint32(at + 24, true)
    const nameLen = cv.getUint16(at + 28, true)
    const extraLen = cv.getUint16(at + 30, true)
    const commentLen = cv.getUint16(at + 32, true)
    const disk = cv.getUint16(at + 34, true)
    const localOffset = cv.getUint32(at + 42, true)

    check(!(flags & (0x0001 | 0x0040 | 0x2000 | 0x0020)) && disk === 0, 'This DAWproject archive uses unsupported flags.')
    check(method === 0 || method === 8, 'This DAWproject archive uses an unsupported compression method.')
    if (method === 0) check(packed === size, 'This DAWproject file is damaged (stored size mismatch).')
    check(nameLen > 0 && nameLen <= 1024 && at + 46 + nameLen + extraLen + commentLen <= cdSize, 'This DAWproject file is damaged (truncated entry).')

    const nameBytes = cd.subarray(at + 46, at + 46 + nameLen)
    let path
    try {
      path = utf8Fatal.decode(nameBytes).replaceAll('\\', '/')
    } catch {
      throw Error('This DAWproject file is damaged (invalid entry name).')
    }
    at += 46 + nameLen + extraLen + commentLen
    if (path.endsWith('/')) continue
    check(isSafeArchivePath(path), 'This DAWproject archive contains an unsafe file path.')
    check(!entries.has(path), 'This DAWproject archive contains duplicate file paths.')

    total += size
    check(total <= MAX_TOTAL_BYTES, 'This DAWproject archive expands past the size limit.')
    entries.set(path, { path, nameBytes, flags, method, crc, packed, size, localOffset, cdOffset })
  }

  check(at === cdSize, 'This DAWproject file is damaged (trailing directory bytes).')
  return { entries }
}

async function entryDataSlice(blob, entry) {
  const head = await readSlice(blob, entry.localOffset, 30)
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength)
  check(hv.getUint32(0, true) === LFH_SIG, 'This DAWproject file is damaged (bad local header).')
  check(hv.getUint16(6, true) === entry.flags && hv.getUint16(8, true) === entry.method, 'This DAWproject file is damaged (header mismatch).')
  const nameLen = hv.getUint16(26, true)
  const extraLen = hv.getUint16(28, true)
  check(nameLen === entry.nameBytes.length, 'This DAWproject file is damaged (name length mismatch).')
  const start = entry.localOffset + 30 + nameLen + extraLen
  const end = start + entry.packed
  check(end <= entry.cdOffset, 'This DAWproject file is damaged (entry overlaps directory).')
  if (entry.flags & 0x0008) {
    const dd = await readSlice(blob, end, 16)
    const dv = new DataView(dd.buffer, dd.byteOffset, dd.byteLength)
    const sigAt = dv.getUint32(0, true) === DD_SIG ? 4 : 0
    check(dv.getUint32(sigAt, true) === entry.crc && dv.getUint32(sigAt + 4, true) === entry.packed && dv.getUint32(sigAt + 8, true) === entry.size,
      'This DAWproject file is damaged (bad data descriptor).')
  } else {
    check(hv.getUint32(14, true) === entry.crc && hv.getUint32(18, true) === entry.packed && hv.getUint32(22, true) === entry.size,
      'This DAWproject file is damaged (header size mismatch).')
  }
  return blob.slice(start, end)
}

/**
 * Extracts a single entry from the archive as a `Uint8Array`, verifying CRC-32 and byte length.
 * Never holds more than this one entry in memory.
 */
export async function readDawprojectEntry(blob, entry, maxBytes = MAX_ENTRY_BYTES, signal) {
  checkAbort(signal)
  check(entry && entry.size <= maxBytes, `Archive entry "${entry?.path ?? ''}" exceeds the allowed size limit.`)
  const dataBlob = await entryDataSlice(blob, entry)
  const stream = entry.method === 8
    ? dataBlob.stream().pipeThrough(new DecompressionStream('deflate-raw'))
    : dataBlob.stream()

  const reader = stream.getReader()
  const out = new Uint8Array(entry.size)
  let offset = 0
  let crc = 0xffffffff
  try {
    for (;;) {
      checkAbort(signal)
      const { value, done } = await reader.read()
      if (done) break
      if (offset + value.byteLength > entry.size) {
        throw Error(`Archive entry "${entry.path}" is larger than declared.`)
      }
      out.set(value, offset)
      crc = crcUpdate(crc, value)
      offset += value.byteLength
    }
  } catch (err) {
    reader.cancel().catch(() => {})
    throw err
  }
  check(offset === entry.size, `Archive entry "${entry.path}" ended early.`)
  check(((crc ^ 0xffffffff) >>> 0) === entry.crc, `Archive entry "${entry.path}" failed its checksum.`)
  return out
}

/**
 * Opens a `.dawproject` Blob for preview by reading ONLY its index and `project.xml`.
 * Audio entries are NOT decompressed or loaded into memory here.
 */
export async function openDawprojectPreview(blob, signal) {
  checkAbort(signal)
  const { entries } = await indexDawproject(blob)
  const projectEntry = entries.get('project.xml')
  check(projectEntry, 'This archive is not a DAWproject file (missing project.xml).')
  const projectBytes = await readDawprojectEntry(blob, projectEntry, MAX_XML_BYTES, signal)
  const rawName = typeof blob.name === 'string' && blob.name ? blob.name.replace(/\.dawproject$/i, '') : 'Untitled'
  return { name: rawName, projectBytes, entries, blob }
}

/**
 * Checks which requested archive paths exist in the `.dawproject` index.
 * Returns a `Uint8Array` of 0/1 flags matching `paths`.
 */
export function matchDawprojectPaths(entries, paths) {
  return Uint8Array.from(paths, (path) => (isSafeArchivePath(path) && entries.has(path) ? 1 : 0))
}

/**
 * Streams requested audio entries one by one into `onEntry(index, bytes, path)`.
 * Releases each buffer after `onEntry` resolves so large projects stay within bounded memory.
 */
export async function streamDawprojectAudio(blob, entries, paths, onEntry, { progress = () => {}, signal } = {}) {
  const total = paths.length
  for (let i = 0; i < total; i++) {
    checkAbort(signal)
    const path = paths[i]
    progress({ index: i, total, path })
    const entry = isSafeArchivePath(path) ? entries.get(path) : undefined
    if (!entry) {
      await onEntry(i, null, path)
      continue
    }
    const bytes = await readDawprojectEntry(blob, entry, MAX_ENTRY_BYTES, signal)
    await onEntry(i, bytes, path)
  }
  progress({ index: total, total, path: '' })
}

/**
 * Packs `project.xml`, `metadata.xml`, and an async/sync sequence of `{ path, bytes }` audio entries
 * into a stored ZIP `.dawproject` Blob without concatenating all audio into one ArrayBuffer.
 */
export async function packDawprojectStream({ title = 'Untitled', comment = '', projectXml, audioEntries = [], progress = () => {}, signal }) {
  checkAbort(signal)
  const xmlBytes = typeof projectXml === 'string' ? encoder.encode(projectXml) : projectXml
  const metaBytes = encoder.encode(serializeMetadataXml(title, comment))
  const items = [
    { path: 'metadata.xml', bytes: metaBytes },
    { path: 'project.xml', bytes: xmlBytes },
  ]
  const parts = []
  const cdParts = []
  let offset = 0

  function append(path, bytes) {
    check(isSafeArchivePath(path), `Unsafe archive path: ${path}`)
    const nameBytes = encoder.encode(path)
    const sum = crc32(bytes)
    const lfh = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(lfh.buffer)
    lv.setUint32(0, LFH_SIG, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 0, true)
    lv.setUint16(12, 0x0021, true)
    lv.setUint32(14, sum, true)
    lv.setUint32(18, bytes.byteLength, true)
    lv.setUint32(22, bytes.byteLength, true)
    lv.setUint16(26, nameBytes.length, true)
    lfh.set(nameBytes, 30)

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, CD_SIG, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(14, 0x0021, true)
    cv.setUint32(16, sum, true)
    cv.setUint32(20, bytes.byteLength, true)
    cv.setUint32(24, bytes.byteLength, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)

    parts.push(lfh, new Blob([bytes]))
    cdParts.push(cd)
    offset += lfh.byteLength + bytes.byteLength
  }

  for (const item of items) append(item.path, item.bytes)

  const total = audioEntries.length
  for (let i = 0; i < total; i++) {
    checkAbort(signal)
    const entry = audioEntries[i]
    progress({ index: i, total, path: entry.path })
    const bytes = typeof entry.load === 'function' ? await entry.load() : entry.bytes
    if (bytes) append(entry.path, bytes)
  }

  let cdSize = 0
  for (const cd of cdParts) cdSize += cd.byteLength
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, EOCD_SIG, true)
  ev.setUint16(8, cdParts.length, true)
  ev.setUint16(10, cdParts.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)

  progress({ index: total, total, path: '' })
  return new Blob([...parts, ...cdParts, eocd], { type: 'application/zip' })
}

/** Encodes `{ rate, channels: Float32Array[] }` into a 32-bit IEEE float WAV `Uint8Array`. */
export function encodeSampleWavFloat32(sample) {
  const rate = Math.max(8000, Math.min(192000, Math.round(sample?.rate || 48000)))
  const channels = Array.isArray(sample?.channels) ? sample.channels : []
  if (!channels.length) return new Uint8Array(0)
  const numChannels = channels.length
  const frames = channels[0].length
  const dataSize = frames * numChannels * 4
  const out = new Uint8Array(44 + dataSize)
  const view = new DataView(out.buffer)
  const writeStr = (at, s) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)) }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, numChannels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * numChannels * 4, true)
  view.setUint16(32, numChannels * 4, true)
  view.setUint16(34, 32, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)
  let offset = 44
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      view.setFloat32(offset, channels[ch][i] ?? 0, true)
      offset += 4
    }
  }
  return out
}
