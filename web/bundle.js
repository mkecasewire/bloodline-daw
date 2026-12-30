// Portable .bloodline project files: an uncompressed ZIP holding bloodline.json, project.json and 32-bit float WAVs.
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

// 1980-01-01 00:00:00 in MS-DOS date/time format.
const DOS_TIME = 0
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

// 12 RIFF + 26 fmt (18-byte WAVEFORMATEX) + 12 fact + 8 data.
const WAV_HEADER_BYTES = 58

// Bounded chunk sizes so multi-hour projects never need a second full copy in memory.
const CHUNK_FRAMES = 65536
const CHUNK_BYTES = 512 * 1024
const YIELD_BYTES = 2 * 1024 * 1024
const YIELD_ITEMS = 32

const NOT_PROJECT_ERROR = 'This file is not a Bloodline project.'
const ZIP64_ERROR = 'This project file is too large or uses ZIP64, which Bloodline cannot open.'
const MULTIDISK_ERROR = 'Multi-disk ZIP archives cannot be opened.'

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1
const encoder = new TextEncoder()
const utf8Fatal = new TextDecoder('utf-8', { fatal: true })
const latin1 = new TextDecoder('latin1')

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
  view.setUint16(36, 0, true) // cbSize
  writeAscii(view, 38, 'fact')
  view.setUint32(42, 4, true)
  view.setUint32(46, frames, true)
  writeAscii(view, 50, 'data')
  view.setUint32(54, dataSize, true)
  return new Uint8Array(view.buffer)
}

function localHeader(nameBytes, size, crc = 0) {
  const bytes = new Uint8Array(30 + nameBytes.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, LFH_SIG, true)
  view.setUint16(4, ZIP_VERSION, true)
  view.setUint16(6, UTF8_FLAG, true)
  view.setUint16(8, 0, true) // stored without compression
  view.setUint16(10, DOS_TIME, true)
  view.setUint16(12, DOS_DATE, true)
  view.setUint32(14, crc, true)
  view.setUint32(18, size, true)
  view.setUint32(22, size, true)
  view.setUint16(26, nameBytes.length, true)
  view.setUint16(28, 0, true)
  bytes.set(nameBytes, 30)
  return { bytes, view }
}

function centralHeader({ nameBytes, crc, size, localOffset }) {
  const bytes = new Uint8Array(46 + nameBytes.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, CD_SIG, true)
  view.setUint16(4, ZIP_VERSION, true)
  view.setUint16(6, ZIP_VERSION, true)
  view.setUint16(8, UTF8_FLAG, true)
  view.setUint16(10, 0, true) // stored without compression
  view.setUint16(12, DOS_TIME, true)
  view.setUint16(14, DOS_DATE, true)
  view.setUint32(16, crc, true)
  view.setUint32(20, size, true)
  view.setUint32(24, size, true)
  view.setUint16(28, nameBytes.length, true)
  view.setUint16(30, 0, true)
  view.setUint16(32, 0, true)
  view.setUint16(34, 0, true)
  view.setUint16(36, 0, true)
  view.setUint32(38, 0, true)
  view.setUint32(42, localOffset, true)
  bytes.set(nameBytes, 46)
  return bytes
}

function eocdRecord(entryCount, cdSize, cdOffset) {
  const bytes = new Uint8Array(22)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, EOCD_SIG, true)
  view.setUint16(4, 0, true)
  view.setUint16(6, 0, true)
  view.setUint16(8, entryCount, true)
  view.setUint16(10, entryCount, true)
  view.setUint32(12, cdSize, true)
  view.setUint32(16, cdOffset, true)
  view.setUint16(20, 0, true)
  return bytes
}

function checkSample(id, sample) {
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > U32_MAX) {
    throw Error(`Sample id ${id} is not valid.`)
  }
  if (!sample || typeof sample !== 'object') throw Error(`Sample ${id} is missing its audio data.`)
  const { rate, channels } = sample
  if (typeof rate !== 'number' || !Number.isInteger(rate) || rate < MIN_RATE || rate > MAX_RATE) {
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
  const frames = channels[0].length
  const dataSize = frames * channels.length * 4
  const wavSize = WAV_HEADER_BYTES + dataSize
  if (frames > MAX_ZIP_U32 || wavSize > MAX_ZIP_U32) {
    throw Error('An audio file is too large for a .bloodline file (over 4 GB).')
  }
  return { frames, wavSize }
}

/** Packs project JSON bytes and a Map of `id -> { rate, channels: [Float32Array] }` into a `.bloodline` Blob. */
export async function packProject(json, samples) {
  if (!(json instanceof Uint8Array)) throw Error('Project data must be a Uint8Array.')
  if (!(samples instanceof Map)) throw Error('Samples must be provided as a Map.')

  const entryCount = 2 + samples.size
  if (entryCount > MAX_ZIP_ENTRIES) {
    throw Error('This project has too many audio files for a .bloodline file.')
  }
  if (json.byteLength > MAX_ZIP_U32) {
    throw Error('This project is too large for a .bloodline file (over 4 GB).')
  }

  const manifestList = []
  const sampleSpecs = []
  for (const [id, sample] of samples) {
    const { frames, wavSize } = checkSample(id, sample)
    const file = `audio/${id}.wav`
    manifestList.push({ id, file })
    sampleSpecs.push({ id, nameBytes: encoder.encode(file), sample, frames, wavSize })
  }

  const manifestName = encoder.encode('bloodline.json')
  const projectName = encoder.encode('project.json')
  const manifestBytes = encoder.encode(JSON.stringify({ format: FORMAT_VERSION, samples: manifestList }))
  if (manifestBytes.byteLength > MAX_ZIP_U32) {
    throw Error('This project is too large for a .bloodline file (over 4 GB).')
  }

  // Verify every offset and total archive size fit within classic 32-bit ZIP limits before building chunks.
  let offset = 0
  let cdSize = 0
  const planEntry = (nameLen, dataLen) => {
    if (offset > MAX_ZIP_U32) throw Error('This project is too large for a .bloodline file (over 4 GB).')
    const localOffset = offset
    offset += 30 + nameLen + dataLen
    cdSize += 46 + nameLen
    return localOffset
  }
  const manifestOffset = planEntry(manifestName.length, manifestBytes.byteLength)
  const projectOffset = planEntry(projectName.length, json.byteLength)
  for (const spec of sampleSpecs) spec.localOffset = planEntry(spec.nameBytes.length, spec.wavSize)
  const cdOffset = offset
  const totalSize = cdOffset + cdSize + 22
  if (cdOffset > MAX_ZIP_U32 || cdSize > MAX_ZIP_U32 || totalSize > MAX_ZIP_U32) {
    throw Error('This project is too large for a .bloodline file (over 4 GB).')
  }

  const parts = []
  const records = []
  let workBytes = 0
  let workItems = 0

  const maybeYield = async (addedBytes, addedItems = 0) => {
    workBytes += addedBytes
    workItems += addedItems
    if (workBytes >= YIELD_BYTES || workItems >= YIELD_ITEMS) {
      workBytes = 0
      workItems = 0
      await breathe()
    }
  }

  // 1. bloodline.json
  const manifestCrc = (crcUpdate(0xffffffff, manifestBytes) ^ 0xffffffff) >>> 0
  parts.push(localHeader(manifestName, manifestBytes.byteLength, manifestCrc).bytes, manifestBytes)
  records.push({ nameBytes: manifestName, crc: manifestCrc, size: manifestBytes.byteLength, localOffset: manifestOffset })

  // 2. project.json (byte-for-byte unchanged)
  const projectLfh = localHeader(projectName, json.byteLength)
  parts.push(projectLfh.bytes)
  let projectCrc = 0xffffffff
  for (let at = 0; at < json.byteLength; at += CHUNK_BYTES) {
    const chunk = json.subarray(at, Math.min(at + CHUNK_BYTES, json.byteLength))
    projectCrc = crcUpdate(projectCrc, chunk)
    parts.push(new Blob([chunk]))
    await maybeYield(chunk.byteLength)
  }
  projectCrc = (projectCrc ^ 0xffffffff) >>> 0
  projectLfh.view.setUint32(14, projectCrc, true)
  records.push({ nameBytes: projectName, crc: projectCrc, size: json.byteLength, localOffset: projectOffset })

  // 3. audio/<id>.wav (reusable scratch buffer so interleaving never allocates a second full copy)
  let scratchBuf = null
  let scratchU8 = null
  let scratchU32 = null
  let scratchView = null
  const ensureScratch = () => {
    if (scratchBuf) return
    scratchBuf = new ArrayBuffer(CHUNK_FRAMES * 8)
    scratchU8 = new Uint8Array(scratchBuf)
    scratchU32 = new Uint32Array(scratchBuf)
    scratchView = new DataView(scratchBuf)
  }

  for (const { nameBytes, sample, frames, wavSize, localOffset } of sampleSpecs) {
    const { rate, channels } = sample
    const channelCount = channels.length
    const lfh = localHeader(nameBytes, wavSize)
    parts.push(lfh.bytes)

    const head = wavHeader(frames, channelCount, rate)
    let crc = crcUpdate(0xffffffff, head)
    parts.push(head)

    // View raw 32-bit bit patterns via Uint32Array so NaN payloads, -0.0 and infinities survive unchanged.
    const chU32 = channels.map((ch) => new Uint32Array(ch.buffer, ch.byteOffset, ch.length))
    for (let at = 0; at < frames; at += CHUNK_FRAMES) {
      const count = Math.min(CHUNK_FRAMES, frames - at)
      let chunkBytes
      if (channelCount === 1 && LITTLE_ENDIAN) {
        chunkBytes = new Uint8Array(channels[0].buffer, channels[0].byteOffset + at * 4, count * 4)
      } else {
        ensureScratch()
        if (channelCount === 1) {
          const mono = chU32[0]
          for (let i = 0; i < count; i++) scratchView.setUint32(i * 4, mono[at + i], true)
          chunkBytes = scratchU8.subarray(0, count * 4)
        } else if (LITTLE_ENDIAN) {
          const left = chU32[0]
          const right = chU32[1]
          for (let i = 0; i < count; i++) {
            scratchU32[i * 2] = left[at + i]
            scratchU32[i * 2 + 1] = right[at + i]
          }
          chunkBytes = scratchU8.subarray(0, count * 8)
        } else {
          const left = chU32[0]
          const right = chU32[1]
          for (let i = 0; i < count; i++) {
            scratchView.setUint32(i * 8, left[at + i], true)
            scratchView.setUint32(i * 8 + 4, right[at + i], true)
          }
          chunkBytes = scratchU8.subarray(0, count * 8)
        }
      }
      crc = crcUpdate(crc, chunkBytes)
      // Snapshot each bounded chunk into a Blob immediately so scratchBuf can be safely reused.
      parts.push(new Blob([chunkBytes]))
      await maybeYield(chunkBytes.byteLength)
    }

    crc = (crc ^ 0xffffffff) >>> 0
    lfh.view.setUint32(14, crc, true)
    records.push({ nameBytes, crc, size: wavSize, localOffset })
    await maybeYield(0, 1)
  }

  for (let i = 0; i < records.length; i++) {
    parts.push(centralHeader(records[i]))
    if ((i + 1) % 256 === 0) await breathe()
  }
  parts.push(eocdRecord(records.length, cdSize, cdOffset))
  return new Blob(parts, { type: 'application/zip' })
}

async function readSlice(blob, offset, length) {
  if (length === 0) return new ArrayBuffer(0)
  const buf = await blob.slice(offset, offset + length).arrayBuffer()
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
  if (isUtf8) {
    try {
      return utf8Fatal.decode(bytes)
    } catch {
      throw Error('This project file is damaged (invalid file name).')
    }
  }
  try {
    return utf8Fatal.decode(bytes)
  } catch {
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
    if (localOffset + 30 > cdOffset) throw Error('This project file is damaged (entry offset out of bounds).')

    entries.set(name, { name, nameBytes, flags, crc, size: uncompSize, localOffset, dataOffset: 0 })
    bufPos += recordLen
    filePos += recordLen
    if ((i + 1) % 256 === 0) await breathe()
  }

  if (filePos !== cdLimit) throw Error('This project file is damaged (unexpected data in directory).')
  return entries
}

async function verifyEntries(blob, entries, cdOffset) {
  const ordered = [...entries.values()].sort((a, b) => a.localOffset - b.localOffset)
  let prevEnd = 0
  let workBytes = 0
  let workItems = 0

  for (const entry of ordered) {
    if (entry.localOffset < prevEnd) throw Error('This project file is damaged (overlapping entries).')
    const headLen = 30 + entry.nameBytes.length
    if (entry.localOffset + headLen > cdOffset) throw Error('This project file is damaged (truncated entry header).')
    const headBuf = await readSlice(blob, entry.localOffset, headLen)
    const view = new DataView(headBuf)
    if (view.getUint32(0, true) !== LFH_SIG) throw Error('This project file is damaged (invalid entry header).')

    const lFlags = view.getUint16(6, true)
    const lMethod = view.getUint16(8, true)
    const lCrc = view.getUint32(14, true)
    const lCompSize = view.getUint32(18, true)
    const lUncompSize = view.getUint32(22, true)
    const lNameLen = view.getUint16(26, true)
    const lExtraLen = view.getUint16(28, true)

    if ((lFlags & ENCRYPTED_MASK) !== 0) throw Error('This project file is encrypted and cannot be opened.')
    if ((lFlags & PATCHED_FLAG) !== 0) throw Error('This project file uses an unsupported ZIP feature.')
    if (lCompSize === U32_MAX || lUncompSize === U32_MAX) throw Error(ZIP64_ERROR)
    if (lMethod !== 0) {
      throw Error('This project file is compressed. Bloodline project files must be stored without compression.')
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
    if (hasDD) {
      if (
        (lCrc !== 0 && lCrc !== entry.crc)
        || (lCompSize !== 0 && lCompSize !== entry.size)
        || (lUncompSize !== 0 && lUncompSize !== entry.size)
      ) {
        throw Error('This project file is damaged (mismatched entry header).')
      }
      if (dataEnd + 12 > cdOffset) throw Error('This project file is damaged (truncated data descriptor).')
      const ddLen = Math.min(16, cdOffset - dataEnd)
      const ddView = new DataView(await readSlice(blob, dataEnd, ddLen))
      const withSig = ddLen >= 16
        && ddView.getUint32(0, true) === DD_SIG
        && ddView.getUint32(4, true) === entry.crc
        && ddView.getUint32(8, true) === entry.size
        && ddView.getUint32(12, true) === entry.size
      const noSig = ddView.getUint32(0, true) === entry.crc
        && ddView.getUint32(4, true) === entry.size
        && ddView.getUint32(8, true) === entry.size
      if (withSig) prevEnd = dataEnd + 16
      else if (noSig) prevEnd = dataEnd + 12
      else throw Error('This project file is damaged (invalid data descriptor).')
    } else {
      if (lCrc !== entry.crc || lCompSize !== entry.size || lUncompSize !== entry.size) {
        throw Error('This project file is damaged (mismatched entry header).')
      }
      prevEnd = dataEnd
    }

    entry.dataOffset = dataOffset

    let crc = 0xffffffff
    for (let at = dataOffset; at < dataEnd; at += CHUNK_BYTES) {
      const len = Math.min(CHUNK_BYTES, dataEnd - at)
      crc = crcUpdate(crc, new Uint8Array(await readSlice(blob, at, len)))
      workBytes += len
      if (workBytes >= YIELD_BYTES) {
        workBytes = 0
        await breathe()
      }
    }
    if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) {
      throw Error('This project file is damaged (a file failed its checksum).')
    }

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
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw Error('This project file is damaged (bloodline.json is invalid).')
  }
  if (!Object.hasOwn(manifest, 'format') || typeof manifest.format !== 'number' || !Number.isInteger(manifest.format)) {
    throw Error('This project file is damaged (missing format version).')
  }
  if (manifest.format !== FORMAT_VERSION) {
    throw Error(`This project uses format ${manifest.format}, which this version of Bloodline cannot open.`)
  }
  if (!Object.hasOwn(manifest, 'samples') || !Array.isArray(manifest.samples)) {
    throw Error('This project file is damaged (invalid sample list in bloodline.json).')
  }

  const seenIds = new Set()
  const seenFiles = new Set()
  const specs = []
  for (const item of manifest.samples) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw Error('This project file is damaged (invalid sample entry in bloodline.json).')
    }
    if (!Object.hasOwn(item, 'id') || typeof item.id !== 'number' || !Number.isInteger(item.id) || item.id < 0 || item.id > U32_MAX) {
      throw Error('This project file is damaged (invalid sample id in bloodline.json).')
    }
    if (seenIds.has(item.id)) throw Error('This project file is damaged (two samples share the same id).')
    seenIds.add(item.id)

    if (!Object.hasOwn(item, 'file') || typeof item.file !== 'string' || item.file.length === 0) {
      throw Error('This project file is damaged (invalid sample file name in bloodline.json).')
    }
    if (seenFiles.has(item.file)) {
      throw Error('This project file is damaged (two samples refer to the same audio file).')
    }
    seenFiles.add(item.file)

    const wavEntry = entries.get(item.file)
    if (!wavEntry) throw Error('This project file is missing an audio file.')
    specs.push({ id: item.id, entry: wavEntry })
  }
  return specs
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
  const riffSize = riffView.getUint32(4, true)
  const riffEnd = 8 + riffSize
  if (riffSize < 4 || riffEnd > size) throw Error('An audio file in this project is truncated.')

  let fmt = null
  let data = null
  let pos = 12
  let chunks = 0
  while (pos < riffEnd) {
    if (++chunks > MAX_WAV_CHUNKS) throw Error('An audio file in this project has too many WAV chunks.')
    if (pos + 8 > riffEnd) throw Error('An audio file in this project is damaged (truncated WAV chunk).')
    const headBuf = await readSlice(blob, base + pos, 8)
    const id = readAscii(new Uint8Array(headBuf), 0, 4)
    const chunkSize = new DataView(headBuf).getUint32(4, true)
    const chunkStart = pos + 8
    const chunkEnd = chunkStart + chunkSize
    if (chunkEnd > riffEnd) throw Error('An audio file in this project is damaged (truncated WAV chunk).')

    if (id === 'fmt ') {
      if (fmt) throw Error('An audio file in this project is damaged (duplicate WAV format chunk).')
      if (chunkSize !== 16 && chunkSize !== 18) {
        throw Error('An audio file in this project is not a 32-bit float WAV.')
      }
      const fmtView = new DataView(await readSlice(blob, base + chunkStart, chunkSize))
      const audioFormat = fmtView.getUint16(0, true)
      const channelCount = fmtView.getUint16(2, true)
      const sampleRate = fmtView.getUint32(4, true)
      const byteRate = fmtView.getUint32(8, true)
      const blockAlign = fmtView.getUint16(12, true)
      const bitsPerSample = fmtView.getUint16(14, true)
      const cbSize = chunkSize === 18 ? fmtView.getUint16(16, true) : 0

      if (audioFormat !== 3 || bitsPerSample !== 32 || cbSize !== 0) {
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
  return {
    rate: fmt.rate,
    channelCount: fmt.channelCount,
    blockAlign: fmt.blockAlign,
    dataOffset: data.offset,
    frames: data.size / fmt.blockAlign,
  }
}

/** Unpacks a `.bloodline` Blob into `{ json: Uint8Array, samples: Map }`. Throws a user-facing Error on refusal. */
export async function unpackProject(blob) {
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
  await verifyEntries(blob, entries, eocd.cdOffset)

  const manifestEntry = entries.get('bloodline.json')
  if (!manifestEntry) throw Error('This file is not a Bloodline project (missing bloodline.json).')
  if (manifestEntry.size > MAX_MANIFEST_BYTES) {
    throw Error('This project file is damaged (bloodline.json is too large).')
  }
  const projectEntry = entries.get('project.json')
  if (!projectEntry) throw Error('This file is not a Bloodline project (missing project.json).')

  const manifestBytes = new Uint8Array(await readSlice(blob, manifestEntry.dataOffset, manifestEntry.size))
  const sampleSpecs = parseManifest(manifestBytes, entries)

  // Validate every WAV header before allocating audio channel buffers.
  const wavSpecs = []
  for (let i = 0; i < sampleSpecs.length; i++) {
    const { id, entry } = sampleSpecs[i]
    wavSpecs.push({ id, wav: await parseWavHeader(blob, entry) })
    if ((i + 1) % YIELD_ITEMS === 0) await breathe()
  }

  const json = new Uint8Array(await readSlice(blob, projectEntry.dataOffset, projectEntry.size))
  const samples = new Map()
  let workBytes = 0
  let workItems = 0

  for (const { id, wav } of wavSpecs) {
    const { rate, channelCount, blockAlign, dataOffset, frames } = wav
    const channels = Array.from({ length: channelCount }, () => new Float32Array(frames))
    const outU32 = channels.map((ch) => new Uint32Array(ch.buffer, ch.byteOffset, ch.length))

    for (let at = 0; at < frames; at += CHUNK_FRAMES) {
      const count = Math.min(CHUNK_FRAMES, frames - at)
      const byteLen = count * blockAlign
      const chunkBuf = await readSlice(blob, dataOffset + at * blockAlign, byteLen)
      if (channelCount === 1) {
        if (LITTLE_ENDIAN) {
          outU32[0].set(new Uint32Array(chunkBuf), at)
        } else {
          const view = new DataView(chunkBuf)
          const mono = outU32[0]
          for (let i = 0; i < count; i++) mono[at + i] = view.getUint32(i * 4, true)
        }
      } else if (LITTLE_ENDIAN) {
        const src = new Uint32Array(chunkBuf)
        const left = outU32[0]
        const right = outU32[1]
        for (let i = 0; i < count; i++) {
          left[at + i] = src[i * 2]
          right[at + i] = src[i * 2 + 1]
        }
      } else {
        const view = new DataView(chunkBuf)
        const left = outU32[0]
        const right = outU32[1]
        for (let i = 0; i < count; i++) {
          left[at + i] = view.getUint32(i * 8, true)
          right[at + i] = view.getUint32(i * 8 + 4, true)
        }
      }
      workBytes += byteLen
      if (workBytes >= YIELD_BYTES) {
        workBytes = 0
        await breathe()
      }
    }

    samples.set(id, { rate, channels })
    workItems++
    if (workItems >= YIELD_ITEMS) {
      workItems = 0
      await breathe()
    }
  }

  return { json, samples }
}
