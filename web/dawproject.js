// DAWproject (.dawproject) archive reader and writer.
// Supports stored (method 0) and deflate (method 8) ZIP entries via DecompressionStream('deflate-raw').
// JavaScript has no dependencies and no bundler.

const LFH_SIG = 0x04034b50
const DD_SIG = 0x08074b50
const CD_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const ZIP64_LOC_SIG = 0x07064b50

const ENCRYPTED_MASK = 0x0001 | 0x0040 | 0x2000
const DATA_DESCRIPTOR_FLAG = 0x0008
const PATCHED_FLAG = 0x0020
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021
const ZIP_VERSION = 20

const U16_MAX = 0xffff
const U32_MAX = 0xffffffff
const MAX_COMMENT = 0xffff
const MAX_ENTRIES = 10000
const MAX_XML_BYTES = 32 * 1024 * 1024
const MAX_ENTRY_BYTES = 256 * 1024 * 1024
const MAX_TOTAL_BYTES = 512 * 1024 * 1024
const MAX_XML_NODES = 500000
const MAX_XML_DEPTH = 128
const MAX_XML_ATTRS = 64
const MAX_XML_STR = 4096
const MAX_TRACKS = 256
const MAX_CLIPS = 10000
const MAX_NOTES = 200000
const MAX_MARKERS = 1000
const MAX_CHANGES = 1000
const MAX_WAV_CHUNKS = 1024
const WAVE_EXTENSIBLE = 0xfffe
const WAV_HEADER_BYTES = 58
const MIN_RATE = 8000
const MAX_RATE = 192000
const MIN_BPM = 20
const MAX_BPM = 400
const MAX_GAIN = 4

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

function crc32(bytes) {
  return (crcUpdate(0xffffffff, bytes) ^ 0xffffffff) >>> 0
}

function writeAscii(view, at, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
}

function readAscii(bytes, at, length) {
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[at + i])
  return out
}

/** Returns true when an archive entry path is relative, normalized, and free of traversal or control chars. */
export function isSafeArchivePath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.length > 1024) return false
  if (path.startsWith('/') || path.startsWith('\\') || path.includes('\\') || path.includes(':')) return false
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i)
    if (code < 32 || code === 127) return false
  }
  const parts = path.split('/')
  return parts.every((part) => part.length > 0 && part !== '.' && part !== '..')
}

function check(ok, message) {
  if (!ok) throw Error(message)
}

async function readSlice(blob, offset, length) {
  check(offset >= 0 && length >= 0 && offset + length <= blob.size, 'This DAWproject file is damaged (unexpected end of file).')
  if (length === 0) return new ArrayBuffer(0)
  const buf = await blob.slice(offset, offset + length).arrayBuffer()
  check(buf.byteLength === length, 'This DAWproject file is damaged (unexpected end of file).')
  return buf
}

function decodeName(bytes, isUtf8) {
  try {
    return utf8Fatal.decode(bytes)
  } catch {
    if (isUtf8) throw Error('This DAWproject file is damaged (invalid file name).')
    return latin1.decode(bytes)
  }
}

function hasZip64Extra(extra) {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength)
  for (let p = 0; p + 4 <= extra.byteLength;) {
    const id = view.getUint16(p, true)
    const size = view.getUint16(p + 2, true)
    if (p + 4 + size > extra.byteLength) return false
    if (id === 0x0001 && size > 0) return true
    p += 4 + size
  }
  return false
}

async function findEocd(blob) {
  check(blob.size >= 22, 'This file is not a DAWproject archive.')
  check(blob.size <= U32_MAX, 'ZIP64 archives are not supported.')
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
  throw Error('This file is not a DAWproject archive.')
}

async function readZipEntries(blob) {
  const eocd = await findEocd(blob)
  check(
    eocd.diskNumber !== U16_MAX && eocd.cdDisk !== U16_MAX &&
    eocd.entriesOnDisk !== U16_MAX && eocd.totalEntries !== U16_MAX &&
    eocd.cdSize !== U32_MAX && eocd.cdOffset !== U32_MAX,
    'ZIP64 archives are not supported.',
  )
  check(eocd.diskNumber === 0 && eocd.cdDisk === 0 && eocd.entriesOnDisk === eocd.totalEntries, 'Multi-disk ZIP archives are not supported.')
  check(eocd.totalEntries <= MAX_ENTRIES, 'This DAWproject archive has too many entries.')
  check(eocd.cdOffset + eocd.cdSize <= eocd.offset, 'This DAWproject file is damaged (truncated directory).')
  if (eocd.cdOffset + eocd.cdSize < eocd.offset) {
    if (eocd.offset - (eocd.cdOffset + eocd.cdSize) >= 20) {
      const loc = new DataView(await readSlice(blob, eocd.offset - 20, 4))
      check(loc.getUint32(0, true) !== ZIP64_LOC_SIG, 'ZIP64 archives are not supported.')
    }
    throw Error('This DAWproject file is damaged (unexpected data before archive end).')
  }

  const cdBytes = new Uint8Array(await readSlice(blob, eocd.cdOffset, eocd.cdSize))
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength)
  const entries = new Map()
  let pos = 0

  for (let i = 0; i < eocd.totalEntries; i++) {
    check(pos + 46 <= cdBytes.length, 'This DAWproject file is damaged (truncated directory).')
    check(cdView.getUint32(pos, true) === CD_SIG, 'This DAWproject file is damaged (invalid directory entry).')
    const flags = cdView.getUint16(pos + 8, true)
    const method = cdView.getUint16(pos + 10, true)
    const crc = cdView.getUint32(pos + 16, true)
    const compSize = cdView.getUint32(pos + 20, true)
    const uncompSize = cdView.getUint32(pos + 24, true)
    const nameLen = cdView.getUint16(pos + 28, true)
    const extraLen = cdView.getUint16(pos + 30, true)
    const commentLen = cdView.getUint16(pos + 32, true)
    const diskStart = cdView.getUint16(pos + 34, true)
    const localOffset = cdView.getUint32(pos + 42, true)

    check((flags & ENCRYPTED_MASK) === 0, 'Encrypted DAWproject files are not supported.')
    check((flags & PATCHED_FLAG) === 0, 'This DAWproject file uses an unsupported ZIP feature.')
    check(compSize !== U32_MAX && uncompSize !== U32_MAX && localOffset !== U32_MAX && diskStart !== U16_MAX, 'ZIP64 archives are not supported.')
    check(diskStart === 0, 'Multi-disk ZIP archives are not supported.')
    check(method === 0 || method === 8, `Unsupported ZIP compression method (${method}).`)
    if (method === 0) check(compSize === uncompSize, 'This DAWproject file is damaged (stored size mismatch).')
    check(uncompSize <= MAX_ENTRY_BYTES, 'An entry in this DAWproject file is too large.')
    check(nameLen > 0, 'This DAWproject file is damaged (empty file name).')

    const recordLen = 46 + nameLen + extraLen + commentLen
    check(pos + recordLen <= cdBytes.length, 'This DAWproject file is damaged (truncated directory entry).')
    const nameBytes = cdBytes.slice(pos + 46, pos + 46 + nameLen)
    const extraBytes = cdBytes.subarray(pos + 46 + nameLen, pos + 46 + nameLen + extraLen)
    check(!hasZip64Extra(extraBytes), 'ZIP64 archives are not supported.')

    const name = decodeName(nameBytes, (flags & UTF8_FLAG) !== 0)
    // Skip directory placeholder entries safely.
    if (!name.endsWith('/')) {
      check(isSafeArchivePath(name), 'This DAWproject file contains an unsafe file path.')
      check(!entries.has(name), 'This DAWproject file is damaged (duplicate archive entries).')
      entries.set(name, { name, nameBytes, method, flags, crc, compSize, uncompSize, localOffset, dataOffset: 0 })
    }
    pos += recordLen
  }
  check(pos === cdBytes.length, 'This DAWproject file is damaged (unexpected data in directory).')

  // Verify local headers and non-overlapping ranges.
  const ordered = [...entries.values()].sort((a, b) => a.localOffset - b.localOffset)
  let prevEnd = 0
  for (const entry of ordered) {
    check(entry.localOffset >= prevEnd, 'This DAWproject file is damaged (overlapping archive entries).')
    const headLen = 30 + entry.nameBytes.length
    const headBuf = await readSlice(blob, entry.localOffset, headLen)
    const view = new DataView(headBuf)
    check(view.getUint32(0, true) === LFH_SIG, 'This DAWproject file is damaged (invalid local header).')
    const lFlags = view.getUint16(6, true)
    const lMethod = view.getUint16(8, true)
    const lNameLen = view.getUint16(26, true)
    const lExtraLen = view.getUint16(28, true)
    check((lFlags & (ENCRYPTED_MASK | PATCHED_FLAG)) === 0 && lMethod === entry.method, 'This DAWproject file is damaged (mismatched local header).')
    check(lNameLen === entry.nameBytes.length, 'This DAWproject file is damaged (mismatched file name).')
    const lName = new Uint8Array(headBuf, 30, lNameLen)
    for (let i = 0; i < lNameLen; i++) check(lName[i] === entry.nameBytes[i], 'This DAWproject file is damaged (mismatched file name).')

    const extraStart = entry.localOffset + 30 + lNameLen
    const dataOffset = extraStart + lExtraLen
    const dataEnd = dataOffset + entry.compSize
    check(dataEnd <= eocd.cdOffset, 'This DAWproject file is damaged (entry extends past archive).')
    if (lExtraLen > 0) {
      check(!hasZip64Extra(new Uint8Array(await readSlice(blob, extraStart, lExtraLen))), 'ZIP64 archives are not supported.')
    }

    const hasDD = (lFlags & DATA_DESCRIPTOR_FLAG) !== 0
    const matches = (at, expected) => view.getUint32(at, true) === expected || (hasDD && view.getUint32(at, true) === 0)
    check(
      matches(14, entry.crc) && matches(18, entry.compSize) && matches(22, entry.uncompSize),
      'This DAWproject file is damaged (mismatched entry header).',
    )
    prevEnd = dataEnd
    if (hasDD) {
      const dd = new DataView(await readSlice(blob, dataEnd, 16))
      const valuesAt = (at) => dd.getUint32(at, true) === entry.crc
        && dd.getUint32(at + 4, true) === entry.compSize
        && dd.getUint32(at + 8, true) === entry.uncompSize
      if (dd.getUint32(0, true) === DD_SIG && valuesAt(4)) prevEnd += 16
      else if (valuesAt(0)) prevEnd += 12
      else throw Error('This DAWproject file is damaged (invalid data descriptor).')
    }
    entry.dataOffset = dataOffset
  }
  return entries
}

async function extractEntry(blob, entry, maxBytes, budget) {
  const limit = Math.min(maxBytes, MAX_TOTAL_BYTES - budget.used)
  check(limit >= 0, 'This DAWproject file expands past the allowed size limit.')
  const slice = blob.slice(entry.dataOffset, entry.dataOffset + entry.compSize)
  let bytes
  if (entry.method === 0) {
    check(entry.compSize <= limit, 'This DAWproject file expands past the allowed size limit.')
    bytes = new Uint8Array(await slice.arrayBuffer())
  } else {
    check(typeof DecompressionStream === 'function', 'This browser cannot decompress DAWproject archives.')
    const stream = slice.stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const reader = stream.getReader()
    const chunks = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > limit) {
          await reader.cancel().catch(() => {})
          throw Error('This DAWproject file expands past the allowed size limit.')
        }
        chunks.push(value)
      }
    } catch (err) {
      if (err?.message?.includes('allowed size limit')) throw err
      throw Error('This DAWproject file is damaged (could not decompress entry).')
    }
    bytes = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) {
      bytes.set(chunk, at)
      at += chunk.byteLength
    }
  }
  check(bytes.byteLength === entry.uncompSize, 'This DAWproject file is damaged (decompressed size mismatch).')
  check(crc32(bytes) === entry.crc, 'This DAWproject file is damaged (a file failed its checksum).')
  budget.used += bytes.byteLength
  return bytes
}

// ---------- Safe XML parser ----------

function isSpace(ch) { return ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' }

function unescapeXml(text) {
  return text.replace(/&([^;]{1,16});/g, (_, ent) => {
    if (ent === 'lt') return '<'
    if (ent === 'gt') return '>'
    if (ent === 'amp') return '&'
    if (ent === 'quot') return '"'
    if (ent === 'apos') return "'"
    if (/^#x[0-9a-fA-F]+$/.test(ent)) {
      const code = parseInt(ent.slice(2), 16)
      check(code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff), 'Invalid numeric XML entity.')
      return String.fromCodePoint(code)
    }
    if (/^#[0-9]+$/.test(ent)) {
      const code = parseInt(ent.slice(1), 10)
      check(code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff), 'Invalid numeric XML entity.')
      return String.fromCodePoint(code)
    }
    throw Error('Unknown or external XML entities are not allowed.')
  })
}

function parseXml(bytes) {
  check(bytes.byteLength > 0 && bytes.byteLength <= MAX_XML_BYTES, 'The project XML is empty or too large.')
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    check(!(b < 32 && b !== 9 && b !== 10 && b !== 13), 'The project XML contains invalid control characters.')
  }
  let text
  try {
    text = utf8Fatal.decode(bytes)
  } catch {
    throw Error('The project XML is not valid UTF-8.')
  }
  if (text.startsWith('\ufeff')) text = text.slice(1)

  const root = { tag: '#root', attrs: new Map(), children: [], text: '' }
  const stack = [root]
  let nodes = 0
  let i = 0

  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) break
    if (lt > i && stack.length > 1) {
      const chunk = text.slice(i, lt)
      if (chunk.includes('&')) {
        check(!/&(?![#a-zA-Z0-9]+;)/.test(chunk), 'The XML file contains an invalid entity reference.')
        const decoded = unescapeXml(chunk)
        stack[stack.length - 1].text += decoded
      } else {
        stack[stack.length - 1].text += chunk
      }
      check(stack[stack.length - 1].text.length <= MAX_XML_STR * 4, 'XML text content is too long.')
    }
    i = lt + 1
    check(i < text.length, 'The XML file is truncated.')
    if (text[i] === '?') {
      check(text.startsWith('?xml', i), 'Unsupported XML processing instruction.')
      const end = text.indexOf('?>', i)
      check(end > 0, 'The XML declaration is not closed.')
      i = end + 2
    } else if (text[i] === '!') {
      check(text.startsWith('!--', i), 'External entities and document types are not allowed in DAWproject files.')
      const end = text.indexOf('-->', i + 3)
      check(end > 0, 'An XML comment is not closed.')
      i = end + 3
    } else if (text[i] === '/') {
      const end = text.indexOf('>', i)
      check(end > 0 && stack.length > 1, 'The XML file has an unexpected closing tag.')
      const tag = text.slice(i + 1, end).trim()
      const top = stack.pop()
      check(tag === top.tag, 'The XML file has mismatched tags.')
      i = end + 1
    } else {
      let nameEnd = i
      while (nameEnd < text.length && !isSpace(text[nameEnd]) && text[nameEnd] !== '>' && text[nameEnd] !== '/') nameEnd++
      const tag = text.slice(i, nameEnd)
      check(tag.length > 0 && tag.length <= MAX_XML_STR, 'An XML element name is invalid.')
      i = nameEnd
      const attrs = new Map()
      let selfClose = false
      while (i < text.length) {
        while (i < text.length && isSpace(text[i])) i++
        check(i < text.length, 'An XML tag is not closed.')
        if (text[i] === '>') { i++; break }
        if (text[i] === '/' && text[i + 1] === '>') { selfClose = true; i += 2; break }
        check(attrs.size < MAX_XML_ATTRS, 'An XML element has too many attributes.')
        let aEnd = i
        while (aEnd < text.length && text[aEnd] !== '=' && !isSpace(text[aEnd])) aEnd++
        const aName = text.slice(i, aEnd)
        check(aName.length > 0 && aName.length <= MAX_XML_STR, 'An XML attribute name is invalid.')
        i = aEnd
        while (i < text.length && isSpace(text[i])) i++
        check(text[i] === '=', 'An XML attribute is missing \'=\'.')
        i++
        while (i < text.length && isSpace(text[i])) i++
        const quote = text[i]
        check(quote === '"' || quote === "'", 'An XML attribute value is missing quotes.')
        i++
        const vEnd = text.indexOf(quote, i)
        check(vEnd >= 0, 'An XML attribute value is not closed.')
        check(vEnd - i <= MAX_XML_STR, 'An XML attribute value is too long.')
        const rawVal = text.slice(i, vEnd)
        if (rawVal.includes('&')) {
          check(!/&(?![#a-zA-Z0-9]+;)/.test(rawVal), 'The XML file contains an invalid entity reference.')
          attrs.set(aName, unescapeXml(rawVal))
        } else {
          attrs.set(aName, rawVal)
        }
        i = vEnd + 1
      }
      nodes++
      check(nodes <= MAX_XML_NODES, 'The project XML has too many elements.')
      const el = { tag, attrs, children: [], text: '' }
      stack[stack.length - 1].children.push(el)
      if (!selfClose) {
        check(stack.length < MAX_XML_DEPTH, 'The project XML is nested too deeply.')
        stack.push(el)
      }
    }
  }
  check(stack.length === 1 && root.children.length > 0, 'The project XML is incomplete or damaged.')
  return root
}

const child = (el, tag) => el?.children.find((c) => c.tag === tag)
const children = (el, tag) => el ? el.children.filter((c) => c.tag === tag) : []
const attr = (el, name) => el?.attrs.get(name) ?? ''

function num(text, fallback = null) {
  if (!text) return fallback
  const n = Number(text)
  return Number.isFinite(n) ? n : fallback
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)) }

function unitToLinear(value, unit) {
  if (unit === 'decibel') return value <= -120 ? 0 : Math.pow(10, value / 20)
  if (unit === 'percent') return value / 100
  return value
}

function panToSigned(value, unit, minS, maxS) {
  if (unit === 'normalized') return clamp(value * 2 - 1, -1, 1)
  if (minS === '-1' && maxS === '1') return clamp(value, -1, 1)
  if (minS === '0' && maxS === '1') return clamp(value * 2 - 1, -1, 1)
  return clamp(value, -1, 1)
}

export function parseProjectXml(bytes) {
  const root = parseXml(bytes)
  const proj = child(root, 'Project')
  check(proj, 'This XML file is not a DAWproject file (missing <Project>).')
  const version = attr(proj, 'version')
  check(version === '1.0', `Unsupported DAWproject version "${version}". Only version 1.0 is supported.`)

  const app = child(proj, 'Application')
  const transport = child(proj, 'Transport')
  const tempoEl = child(transport, 'Tempo')
  const tsEl = child(transport, 'TimeSignature')
  const bpm = clamp(num(attr(tempoEl, 'value'), 120), MIN_BPM, MAX_BPM)
  const numerator = clamp(Math.round(num(attr(tsEl, 'numerator'), 4)), 1, 16)
  const rawDen = Math.round(num(attr(tsEl, 'denominator'), 4))
  const denominator = [1, 2, 4, 8, 16].includes(rawDen) ? rawDen : 4

  const beatsToS = (b) => b * 60 / bpm
  const sToBeats = (s) => s * bpm / 60

  const tracks = []
  const idMap = new Map()
  const pendingSends = []
  // The track of each control that automation can move, by its id.
  const controls = new Map()
  const counts = {
    plugins: 0, automation: 0, clipGainAuto: 0, warps: 0, video: 0,
    external: 0, badPath: 0, disabled: 0, scenes: 0, vca: 0, other: 0,
  }
  let clipCount = 0
  let noteCount = 0

  function readChannel(ch, idx) {
    if (!ch) return
    const id = attr(ch, 'id')
    if (id) idMap.set(id, idx)
    const role = attr(ch, 'role')
    if (role === 'submix' && tracks[idx].kind === 'track') tracks[idx].kind = 'group'
    else if (role === 'effect') tracks[idx].kind = 'return'
    else if (role === 'master') tracks[idx].kind = 'master'
    else if (role === 'vca') counts.vca++
    if (attr(ch, 'solo') === 'true') tracks[idx].solo = true

    const devs = child(ch, 'Devices')
    tracks[idx].devices = devs?.children.filter((d) => EFFECTS.includes(d.tag)) ?? []
    if (devs) counts.plugins += devs.children.length - tracks[idx].devices.length
    for (const d of tracks[idx].devices) for (const known of allIds(d)) controls.set(known, idx)
    tracks[idx].ids = {}
    for (const tag of ['Mute', 'Pan', 'Volume']) {
      const known = attr(child(ch, tag), 'id')
      if (known) { tracks[idx].ids[tag] = known; controls.set(known, idx) }
    }
    const mute = child(ch, 'Mute')
    if (mute && attr(mute, 'value') === 'true') tracks[idx].mute = true
    const pan = child(ch, 'Pan')
    const pv = num(attr(pan, 'value'), null)
    if (pv !== null) tracks[idx].pan = panToSigned(pv, attr(pan, 'unit'), attr(pan, 'min'), attr(pan, 'max'))
    const vol = child(ch, 'Volume')
    const vv = num(attr(vol, 'value'), null)
    if (vv !== null) tracks[idx].gain = clamp(unitToLinear(vv, attr(vol, 'unit')), 0, MAX_GAIN)
    const sends = child(ch, 'Sends')
    for (const s of children(sends, 'Send')) {
      const en = child(s, 'Enable')
      if (en && attr(en, 'value') === 'false') continue
      const dest = attr(s, 'destination')
      const sv = child(s, 'Volume')
      const gv = num(attr(sv, 'value'), 1)
      if (dest) pendingSends.push({ from: idx, dest, gain: clamp(unitToLinear(gv, attr(sv, 'unit')), 0, MAX_GAIN), pre: attr(s, 'type') === 'pre', id: attr(sv, 'id') })
    }
  }

  function readTrack(el, parent) {
    check(tracks.length < MAX_TRACKS, 'This DAWproject file has too many tracks (limit is 256).')
    const id = attr(el, 'id')
    const subTracks = children(el, 'Track')
    const kind = attr(el, 'contentType').includes('tracks') || subTracks.length > 0 ? 'group' : 'track'
    const idx = tracks.length
    tracks.push({
      id,
      name: attr(el, 'name') || `Track ${idx + 1}`,
      colour: attr(el, 'color'),
      kind,
      parent,
      gain: 1,
      pan: 0,
      mute: false,
      solo: false,
      sends: [],
      audioClips: [],
      noteClips: [],
    })
    if (id) idMap.set(id, idx)
    readChannel(child(el, 'Channel'), idx)
    for (const sub of subTracks) readTrack(sub, idx)
  }

  const structure = child(proj, 'Structure')
  if (structure) {
    for (const el of structure.children) {
      if (el.tag === 'Track') readTrack(el, null)
      else if (el.tag === 'Channel') {
        const role = attr(el, 'role')
        if (role === 'vca') { counts.vca++; continue }
        if (tracks.length >= MAX_TRACKS) continue
        const kind = role === 'effect' ? 'return' : role === 'master' ? 'master' : role === 'submix' ? 'group' : 'track'
        const idx = tracks.length
        tracks.push({
          id: attr(el, 'id'),
          name: attr(el, 'name') || `Channel ${idx + 1}`,
          colour: attr(el, 'color'),
          kind,
          parent: null,
          gain: 1,
          pan: 0,
          mute: false,
          solo: false,
          sends: [],
          audioClips: [],
          noteClips: [],
        })
        readChannel(el, idx)
      }
    }
  }

  for (const ps of pendingSends) {
    const to = idMap.get(ps.dest)
    if (to !== undefined) tracks[ps.from].sends.push({ to, gain: ps.gain, pre: ps.pre, ...(ps.id && { id: ps.id }) })
    if (to !== undefined && ps.id) controls.set(ps.id, ps.from)
  }

  function readPointsGain(pts) {
    const unit = attr(pts, 'unit')
    let first = null
    let varied = false
    for (const rp of children(pts, 'RealPoint')) {
      const v = num(attr(rp, 'value'), null)
      if (v === null) continue
      const lin = clamp(unitToLinear(v, unit), 0, MAX_GAIN)
      if (first === null) first = lin
      else if (Math.abs(lin - first) > 0.0001) varied = true
    }
    return { gain: first ?? 1, varied }
  }

  function readAudio(el, unit) {
    const fileEl = child(el, 'File')
    if (!fileEl) return null
    if (attr(fileEl, 'external') === 'true') { counts.external++; return null }
    const path = attr(fileEl, 'path')
    if (!isSafeArchivePath(path)) { counts.badPath++; return null }
    const sampleRate = Math.round(num(attr(el, 'sampleRate'), 48000))
    const channels = Math.round(num(attr(el, 'channels'), 2))
    const rawDur = num(attr(el, 'duration'), 0)
    const effUnit = attr(el, 'timeUnit') || unit
    const fileDur = Math.max(0, effUnit === 'beats' ? beatsToS(rawDur) : rawDur)
    return { file: path, sampleRate, channels, fileDur }
  }

  function readNotes(el, unit) {
    const effUnit = attr(el, 'timeUnit') || unit
    const out = []
    for (const n of children(el, 'Note')) {
      check(noteCount < MAX_NOTES, 'This DAWproject file has too many notes.')
      const tRaw = num(attr(n, 'time'), 0)
      const dRaw = num(attr(n, 'duration'), 0.25)
      const key = Math.round(num(attr(n, 'key'), 60))
      const channel = Math.round(num(attr(n, 'channel'), 0))
      const vel = clamp(num(attr(n, 'vel'), 0.8), 0, 1)
      if (key >= 0 && key <= 127) {
        out.push({
          time: Math.max(0, effUnit === 'seconds' ? sToBeats(tRaw) : tRaw),
          duration: Math.max(0.001, effUnit === 'seconds' ? sToBeats(dRaw) : dRaw),
          channel,
          key,
          vel,
        })
        noteCount++
      }
    }
    return out
  }

  // The contents that clips refer to, by id.
  const contents = new Map()
  const waiting = [child(proj, 'Arrangement')]
  while (waiting.length) {
    const el = waiting.pop()
    if (!el) continue
    if (['Audio', 'Notes', 'Lanes', 'Clips', 'Warps'].includes(el.tag) && attr(el, 'id')) contents.set(attr(el, 'id'), el)
    for (const inner of el.children) waiting.push(inner)
  }

  function readClip(clipEl, trackIdx, unit) {
    check(clipCount < MAX_CLIPS, 'This DAWproject file has too many clips.')
    if (attr(clipEl, 'enable') === 'false') { counts.disabled++; return }
    const tRaw = num(attr(clipEl, 'time'), 0)
    const start = Math.max(0, unit === 'seconds' ? sToBeats(tRaw) : tRaw)
    const durOpt = num(attr(clipEl, 'duration'), null)
    const durBeats = durOpt !== null ? Math.max(0, unit === 'seconds' ? sToBeats(durOpt) : durOpt) : 0
    const contentUnit = attr(clipEl, 'contentTimeUnit') || 'seconds'
    const playStart = num(attr(clipEl, 'playStart'), 0)
    const playStop = num(attr(clipEl, 'playStop'), null)
    const offsetS = Math.max(0, contentUnit === 'beats' ? beatsToS(playStart) : playStart)
    const fadeUnit = attr(clipEl, 'fadeTimeUnit') || 'seconds'
    const fadeInRaw = num(attr(clipEl, 'fadeInTime'), 0)
    const fadeOutRaw = num(attr(clipEl, 'fadeOutTime'), 0)
    // Below 0 it is a crossfade that lies outside the clip.
    const fadeIn = fadeUnit === 'beats' ? beatsToS(fadeInRaw) : fadeInRaw
    const fadeOut = fadeUnit === 'beats' ? beatsToS(fadeOutRaw) : fadeOutRaw

    const body = clipEl.children[0] ?? contents.get(attr(clipEl, 'reference'))
    // Clips with the same one share their content.
    const link = (body && attr(body, 'id')) || ''
    if (!body) return
    let gain = 1
    let audio = null
    let notes = null

    if (body.tag === 'Audio') {
      audio = readAudio(body, contentUnit)
    } else if (body.tag === 'Warps') {
      counts.warps++
      const inner = child(body, 'Audio')
      if (inner) audio = readAudio(inner, contentUnit)
    } else if (body.tag === 'Video') {
      counts.video++
      return
    } else if (body.tag === 'Notes') {
      notes = readNotes(body, contentUnit)
    } else if (body.tag === 'Lanes') {
      const laneUnit = attr(body, 'timeUnit') || contentUnit
      for (const item of body.children) {
        if (item.tag === 'Audio') audio = readAudio(item, laneUnit)
        else if (item.tag === 'Warps') {
          counts.warps++
          const inner = child(item, 'Audio')
          if (inner) audio = readAudio(inner, laneUnit)
        } else if (item.tag === 'Notes') notes = readNotes(item, laneUnit)
        else if (item.tag === 'Video') counts.video++
        else if (item.tag === 'Points') {
          const target = child(item, 'Target')
          if (attr(target, 'expression') === 'gain') {
            const g = readPointsGain(item)
            gain = g.gain
            if (g.varied) counts.clipGainAuto++
          } else {
            counts.automation++
          }
        }
      }
    } else if (body.tag === 'Points') {
      const target = child(body, 'Target')
      if (attr(target, 'expression') === 'gain') {
        const g = readPointsGain(body)
        gain = g.gain
        if (g.varied) counts.clipGainAuto++
      } else {
        counts.automation++
      }
    } else {
      counts.other++
      return
    }

    if (audio) {
      const dur = playStop !== null
        ? Math.max(0.001, (contentUnit === 'beats' ? beatsToS(playStop) : playStop) - offsetS)
        : durBeats > 0 ? beatsToS(durBeats) : Math.max(0.001, audio.fileDur - offsetS)
      tracks[trackIdx].audioClips.push({
        name: attr(clipEl, 'name') || audio.file,
        file: audio.file,
        start,
        offset: offsetS,
        dur,
        gain,
        fadeIn,
        fadeOut,
        sampleRate: audio.sampleRate,
        channels: audio.channels,
        fileDur: audio.fileDur,
        ...(link && { link }),
      })
      clipCount++
    } else if (notes) {
      const offsetB = Math.max(0, contentUnit === 'seconds' ? sToBeats(playStart) : playStart)
      tracks[trackIdx].noteClips.push({
        name: attr(clipEl, 'name') || 'Notes',
        start,
        offset: offsetB,
        dur: Math.max(0.001, durBeats > 0 ? durBeats : 4),
        notes,
        ...(link && { link }),
      })
      clipCount++
    }
  }

  const markers = []
  function readMarkers(el) {
    if (!el) return
    const tu = attr(el, 'timeUnit')
    for (const m of children(el, 'Marker')) {
      check(markers.length < MAX_MARKERS, 'This DAWproject file has too many markers.')
      const raw = num(attr(m, 'time'), 0)
      markers.push({
        beat: Math.max(0, tu === 'seconds' ? sToBeats(raw) : raw),
        name: attr(m, 'name') || 'Marker',
        colour: attr(m, 'color'),
      })
    }
  }

  function readLanes(lanesEl, inheritedTrack, inheritedUnit) {
    if (!lanesEl) return
    const tid = attr(lanesEl, 'track')
    const trackIdx = tid ? idMap.get(tid) : inheritedTrack
    const unit = attr(lanesEl, 'timeUnit') || inheritedUnit
    for (const el of lanesEl.children) {
      if (el.tag === 'Lanes') readLanes(el, trackIdx, unit)
      else if (el.tag === 'Clips') {
        const ctid = attr(el, 'track')
        const idx = ctid ? idMap.get(ctid) : trackIdx
        const cunit = attr(el, 'timeUnit') || unit
        if (idx !== undefined) {
          for (const clipEl of children(el, 'Clip')) readClip(clipEl, idx, cunit)
        }
      } else if (el.tag === 'Points') {
        const idx = controls.get(attr(child(el, 'Target'), 'parameter'))
        if (idx === undefined) counts.automation++
        else (tracks[idx].lanes ??= []).push({ el, unit })
      } else if (el.tag === 'Video') counts.video++
      else if (el.tag === 'Warps') counts.warps++
      else if (el.tag === 'markers') readMarkers(el)
    }
  }

  const tempos = []
  const signatures = []
  const arr = child(proj, 'Arrangement')
  if (arr) {
    readLanes(child(arr, 'Lanes'), undefined, 'beats')
    readMarkers(child(arr, 'Markers'))
    const ta = child(arr, 'TempoAutomation')
    for (const pt of children(ta, 'RealPoint')) {
      if (tempos.length >= MAX_CHANGES) break
      const beat = num(attr(pt, 'time'), null)
      const val = num(attr(pt, 'value'), null)
      if (beat !== null && val !== null) {
        tempos.push({ beat: Math.max(0, beat), bpm: clamp(val, MIN_BPM, MAX_BPM), ramp: attr(pt, 'interpolation') === 'linear' })
      }
    }
    const tsa = child(arr, 'TimeSignatureAutomation')
    for (const pt of children(tsa, 'TimeSignaturePoint')) {
      if (signatures.length >= MAX_CHANGES) break
      const beat = num(attr(pt, 'time'), null)
      const n = Math.round(num(attr(pt, 'numerator'), 0))
      const d = Math.round(num(attr(pt, 'denominator'), 0))
      if (beat !== null && n >= 1 && n <= 16 && d >= 1 && d <= 16) {
        signatures.push({ beat: Math.max(0, beat), numerator: n, denominator: d })
      }
    }
  }

  const scenes = child(proj, 'Scenes')
  if (scenes) counts.scenes = children(scenes, 'Scene').length

  const leftOut = []
  if (counts.plugins > 0) leftOut.push(`${counts.plugins} plugin or built-in device(s) skipped.`)
  if (counts.automation > 0) leftOut.push(`${counts.automation} automation lane(s) for unknown parameters skipped.`)
  if (counts.clipGainAuto > 0) leftOut.push(`${counts.clipGainAuto} clip(s) had varying gain automation; kept starting gain.`)
  if (counts.warps > 0) leftOut.push(`${counts.warps} warped audio clip(s); audio imported without time-warping.`)
  if (counts.video > 0) leftOut.push(`${counts.video} video clip(s) skipped.`)
  if (counts.external > 0) leftOut.push(`${counts.external} external audio reference(s) skipped.`)
  if (counts.badPath > 0) leftOut.push(`${counts.badPath} audio clip(s) had unsafe file paths and were skipped.`)
  if (counts.disabled > 0) leftOut.push(`${counts.disabled} disabled clip(s) skipped.`)
  if (counts.scenes > 0) leftOut.push(`${counts.scenes} launcher scene(s) skipped.`)
  if (counts.vca > 0) leftOut.push(`${counts.vca} VCA channel(s) skipped.`)
  if (counts.other > 0) leftOut.push(`${counts.other} unsupported element(s) skipped.`)

  return {
    project: {
      version,
      appName: attr(app, 'name'),
      appVersion: attr(app, 'version'),
      bpm,
      numerator,
      denominator,
      tempos,
      signatures,
      tracks,
      markers,
    },
    leftOut,
  }
}

// Effects that the format itself describes. They and automation go through as they are.
const EFFECTS = ['Equalizer', 'Compressor', 'NoiseGate', 'Limiter']

const allIds = (el) => [attr(el, 'id'), ...el.children.flatMap(allIds)].filter(Boolean)

function writeElement(el, attrs, indent, lines) {
  const head = `${indent}<${el.tag}${[...attrs].map(([name, value]) => ` ${name}="${esc(value)}"`).join('')}`
  if (!el.children.length) { lines.push(`${head}/>`); return }
  lines.push(`${head}>`)
  for (const c of el.children) writeElement(c, c.attrs, `${indent}  `, lines)
  lines.push(`${indent}</${el.tag}>`)
}

function parseMetadataXml(bytes) {
  const root = parseXml(bytes)
  const md = child(root, 'MetaData')
  if (!md) return {}
  return {
    title: child(md, 'Title')?.text ?? '',
    comment: child(md, 'Comment')?.text ?? '',
  }
}

// ---------- 32-bit float WAV read / write ----------

export function wavHeader(frames, channels, rate) {
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES))
  const blockAlign = channels * 4
  const dataSize = frames * blockAlign
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataSize, true)
  writeAscii(view, 8, 'WAVEfmt ')
  view.setUint32(16, 18, true)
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

function encodeWavFloat32(sample) {
  const { rate, channels } = sample
  check(Number.isInteger(rate) && rate >= MIN_RATE && rate <= MAX_RATE, `Unsupported sample rate (${rate} Hz).`)
  check(Array.isArray(channels) && (channels.length === 1 || channels.length === 2), 'Audio must be mono or stereo.')
  for (const ch of channels) check(ch instanceof Float32Array, 'Audio must be 32-bit float.')
  if (channels.length === 2) check(channels[0].length === channels[1].length, 'Stereo channels must have equal length.')
  const frames = channels[0].length
  const out = new Uint8Array(WAV_HEADER_BYTES + frames * channels.length * 4)
  out.set(wavHeader(frames, channels.length, rate), 0)
  const dst = new Uint32Array(frames * channels.length)
  if (channels.length === 1) {
    dst.set(new Uint32Array(channels[0].buffer, channels[0].byteOffset, frames))
  } else {
    const left = new Uint32Array(channels[0].buffer, channels[0].byteOffset, frames)
    const right = new Uint32Array(channels[1].buffer, channels[1].byteOffset, frames)
    for (let i = 0; i < frames; i++) {
      dst[i * 2] = left[i]
      dst[i * 2 + 1] = right[i]
    }
  }
  out.set(new Uint8Array(dst.buffer), WAV_HEADER_BYTES)
  return out
}

function decodeWavFloat32(bytes) {
  check(bytes.byteLength >= 12, 'An audio file in this DAWproject is not a valid WAV file.')
  check(readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE', 'An audio file in this DAWproject is not a valid WAV file.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const riffEnd = 8 + view.getUint32(4, true)
  check(riffEnd <= bytes.byteLength, 'An audio file in this DAWproject is truncated.')
  let fmt = null
  let data = null
  let pos = 12
  let chunks = 0
  while (pos < riffEnd) {
    check(++chunks <= MAX_WAV_CHUNKS, 'An audio file in this DAWproject has too many WAV chunks.')
    check(pos + 8 <= riffEnd, 'An audio file in this DAWproject is truncated.')
    const id = readAscii(bytes, pos, 4)
    const chunkSize = view.getUint32(pos + 4, true)
    const start = pos + 8
    const end = start + chunkSize
    check(end <= riffEnd, 'An audio file in this DAWproject is damaged (truncated WAV chunk).')
    if (id === 'fmt ') {
      check(!fmt, 'An audio file in this DAWproject has duplicate format chunks.')
      check(chunkSize === 16 || chunkSize === 18 || chunkSize === 40, 'Only 32-bit float WAV files are supported.')
      const extensible = chunkSize === 40 && view.getUint16(start, true) === WAVE_EXTENSIBLE
      const audioFormat = view.getUint16(start + (extensible ? 24 : 0), true)
      const channelCount = view.getUint16(start + 2, true)
      const rate = view.getUint32(start + 4, true)
      const byteRate = view.getUint32(start + 8, true)
      const blockAlign = view.getUint16(start + 12, true)
      const bitsPerSample = view.getUint16(start + 14, true)
      const cbSize = chunkSize === 16 ? 0 : view.getUint16(start + 16, true)
      check(audioFormat === 3 && bitsPerSample === 32 && cbSize === (extensible ? 22 : 0), 'Only 32-bit float WAV files are supported.')
      check(channelCount === 1 || channelCount === 2, 'Audio must be mono or stereo.')
      check(rate >= MIN_RATE && rate <= MAX_RATE, `Unsupported sample rate (${rate} Hz).`)
      check(blockAlign === channelCount * 4 && byteRate === rate * blockAlign, 'An audio file in this DAWproject has a damaged WAV header.')
      fmt = { rate, channelCount, blockAlign }
    } else if (id === 'data') {
      check(!data, 'An audio file in this DAWproject has duplicate data chunks.')
      data = { start, size: chunkSize }
    }
    pos = end + (chunkSize % 2 && end < riffEnd ? 1 : 0)
  }
  check(fmt && data, 'An audio file in this DAWproject is missing WAV header or data.')
  check(data.size % fmt.blockAlign === 0, 'An audio file in this DAWproject has an incomplete audio frame.')
  const frames = data.size / fmt.blockAlign
  const channels = Array.from({ length: fmt.channelCount }, () => new Float32Array(frames))
  const srcBytes = bytes.slice(data.start, data.start + data.size)
  const src = new Uint32Array(srcBytes.buffer)
  if (fmt.channelCount === 1) {
    new Uint32Array(channels[0].buffer).set(src)
  } else {
    const left = new Uint32Array(channels[0].buffer)
    const right = new Uint32Array(channels[1].buffer)
    for (let i = 0; i < frames; i++) {
      left[i] = src[i * 2]
      right[i] = src[i * 2 + 1]
    }
  }
  return { rate: fmt.rate, channels }
}

// ---------- XML serialization ----------

const esc = (s) => String(s ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;')

/** Serializes `metadata.xml` valid against MetaData.xsd. */
export function serializeMetadataXml(title = '', comment = '') {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<MetaData>']
  if (title) lines.push(`  <Title>${esc(title)}</Title>`)
  if (comment) lines.push(`  <Comment>${esc(comment)}</Comment>`)
  lines.push('</MetaData>\n')
  return lines.join('\n')
}

/** Serializes `project.xml` valid against Project.xsd. */
export function serializeDawprojectXml(project) {
  const bpm = clamp(Number(project.bpm ?? 120), MIN_BPM, MAX_BPM)
  const numerator = clamp(Math.round(Number(project.numerator ?? 4)), 1, 16)
  const rawDen = Math.round(Number(project.denominator ?? 4))
  const denominator = [1, 2, 4, 8, 16].includes(rawDen) ? rawDen : 4
  const tracks = project.tracks ?? []
  const sToBeats = (s) => s * bpm / 60

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Project version="1.0">',
    `  <Application name="${esc(project.appName || 'Bloodline')}" version="${esc(project.appVersion || '1.0')}"/>`,
    '  <Transport>',
    `    <Tempo id="tempo_p" min="${MIN_BPM}" max="${MAX_BPM}" unit="bpm" value="${bpm}"/>`,
    `    <TimeSignature id="ts_p" numerator="${numerator}" denominator="${denominator}"/>`,
    '  </Transport>',
  ]

  const masterIdx = tracks.findIndex((t) => t.kind === 'master')
  const masterId = masterIdx >= 0 ? `ch_${masterIdx}` : 'ch_master'

  // An id can stand only once in a file, and automation needs the control that it moves.
  const written = new Set()
  function mark(id) {
    if (!id || written.has(id)) return ''
    written.add(id)
    return ` id="${esc(id)}"`
  }

  function writeChannel(t, idx, destId, indent) {
    const role = t.kind === 'group' ? 'submix' : t.kind === 'return' ? 'effect' : t.kind === 'master' ? 'master' : 'regular'
    const dest = destId && t.kind !== 'master' ? ` destination="${esc(destId)}"` : ''
    const solo = t.solo ? 'true' : 'false'
    lines.push(`${indent}<Channel id="ch_${idx}" name="${esc(t.name)}" role="${role}" audioChannels="2"${dest} solo="${solo}">`)
    if (t.devices?.length) {
      lines.push(`${indent}  <Devices>`)
      for (const d of t.devices) {
        for (const id of allIds(d)) written.add(id)
        writeElement(d, d.attrs, `${indent}    `, lines)
      }
      lines.push(`${indent}  </Devices>`)
    }
    lines.push(`${indent}  <Mute${mark(t.ids?.Mute)} value="${t.mute ? 'true' : 'false'}"/>`)
    const panNorm = clamp(((t.pan ?? 0) + 1) * 0.5, 0, 1)
    lines.push(`${indent}  <Pan${mark(t.ids?.Pan)} min="0" max="1" unit="normalized" value="${panNorm}"/>`)
    if (t.sends?.length) {
      lines.push(`${indent}  <Sends>`)
      for (const s of t.sends) {
        if (s.to >= 0 && s.to < tracks.length) {
          lines.push(`${indent}    <Send destination="ch_${s.to}" type="${s.pre ? 'pre' : 'post'}">`)
          lines.push(`${indent}      <Volume${mark(s.id)} min="0" max="${MAX_GAIN}" unit="linear" value="${clamp(s.gain ?? 1, 0, MAX_GAIN)}"/>`)
          lines.push(`${indent}    </Send>`)
        }
      }
      lines.push(`${indent}  </Sends>`)
    }
    lines.push(`${indent}  <Volume${mark(t.ids?.Volume)} min="0" max="${MAX_GAIN}" unit="linear" value="${clamp(t.gain ?? 1, 0, MAX_GAIN)}"/>`)
    lines.push(`${indent}</Channel>`)
  }

  function writeTrack(idx, indent) {
    const t = tracks[idx]
    const destId = t.parent !== null && t.parent !== undefined ? `ch_${t.parent}` : masterId
    const hasAudio = Boolean(t.audioClips?.length)
    const hasNotes = Boolean(t.noteClips?.length)
    const ct = t.kind === 'group' ? 'tracks' : hasAudio && hasNotes ? 'audio notes' : hasNotes ? 'notes' : 'audio'
    const col = t.colour ? ` color="${esc(t.colour)}"` : ''
    lines.push(`${indent}<Track id="tr_${idx}" name="${esc(t.name)}"${col} contentType="${ct}" loaded="true">`)
    writeChannel(t, idx, destId, indent + '  ')
    for (let ci = 0; ci < tracks.length; ci++) {
      if (tracks[ci].parent === idx && tracks[ci].kind !== 'return' && tracks[ci].kind !== 'master') {
        writeTrack(ci, indent + '  ')
      }
    }
    lines.push(`${indent}</Track>`)
  }

  lines.push('  <Structure>')
  if (masterIdx < 0) {
    lines.push('    <Channel id="ch_master" name="Master" role="master" audioChannels="2">')
    lines.push(`      <Volume min="0" max="${MAX_GAIN}" unit="linear" value="1.0"/>`)
    lines.push('    </Channel>')
  }
  for (let idx = 0; idx < tracks.length; idx++) {
    const t = tracks[idx]
    if (t.kind === 'master' || t.kind === 'return') writeChannel(t, idx, masterId, '    ')
    else if (t.parent === null || t.parent === undefined) writeTrack(idx, '    ')
  }
  lines.push('  </Structure>')

  // Clips with one link share a content: the first has it, and the others refer to it if theirs is the same.
  const links = new Map()
  const contentOf = (c) => JSON.stringify(c.notes ?? [c.file, c.gain ?? 1, c.channels, c.sampleRate, c.fileDur])
  for (const t of tracks) {
    if (t.kind !== 'track') continue
    for (const c of [...(t.audioClips ?? []), ...(t.noteClips ?? [])]) {
      if (!c.link) continue
      const known = links.get(c.link)
      if (!known) links.set(c.link, { first: c, content: contentOf(c), id: `content_${links.size + 1}`, others: new Set() })
      else if (known.content === contentOf(c)) known.others.add(c)
    }
  }
  /** The end of a clip's tag, whole for one that refers to a content, and the id of its own content. */
  function sharing(c) {
    const shared = links.get(c.link)
    if (shared?.others.has(c)) return { end: ` reference="${shared.id}"/>`, id: '', refers: true }
    return { end: '>', id: shared?.first === c && shared.others.size ? ` id="${shared.id}"` : '', refers: false }
  }

  lines.push('  <Arrangement id="arr_1">')
  lines.push('    <Lanes timeUnit="beats">')
  for (let idx = 0; idx < tracks.length; idx++) {
    const t = tracks[idx]
    if (t.kind !== 'track' || (!t.audioClips?.length && !t.noteClips?.length)) continue
    lines.push(`      <Clips track="tr_${idx}" timeUnit="beats">`)
    for (const c of t.audioClips ?? []) {
      const durBeats = sToBeats(c.dur)
      const offset = c.offset ?? 0
      const playStop = offset + c.dur
      const fileDur = c.fileDur > 0 ? c.fileDur : playStop
      const gain = clamp(c.gain ?? 1, 0, MAX_GAIN)
      const { end, id, refers } = sharing(c)
      lines.push(`        <Clip name="${esc(c.name)}" time="${c.start}" duration="${durBeats}" contentTimeUnit="seconds" playStart="${offset}" playStop="${playStop}" fadeTimeUnit="seconds" fadeInTime="${c.fadeIn ?? 0}" fadeOutTime="${c.fadeOut ?? 0}" enable="true"${end}`)
      if (refers) continue
      if (Math.abs(gain - 1) > 0.000001) {
        lines.push(`          <Lanes${id} timeUnit="seconds">`)
        lines.push(`            <Audio channels="${c.channels ?? 2}" sampleRate="${c.sampleRate ?? 48000}" duration="${fileDur}">`)
        lines.push(`              <File path="${esc(c.file)}" external="false"/>`)
        lines.push('            </Audio>')
        lines.push('            <Points unit="linear">')
        lines.push('              <Target expression="gain"/>')
        lines.push(`              <RealPoint time="0" value="${gain}" interpolation="hold"/>`)
        lines.push('            </Points>')
        lines.push('          </Lanes>')
      } else {
        lines.push(`          <Audio${id} channels="${c.channels ?? 2}" sampleRate="${c.sampleRate ?? 48000}" duration="${fileDur}">`)
        lines.push(`            <File path="${esc(c.file)}" external="false"/>`)
        lines.push('          </Audio>')
      }
      lines.push('        </Clip>')
    }
    for (const nc of t.noteClips ?? []) {
      const offset = nc.offset ?? 0
      const { end, id, refers } = sharing(nc)
      lines.push(`        <Clip name="${esc(nc.name)}" time="${nc.start}" duration="${nc.dur}" contentTimeUnit="beats" playStart="${offset}" playStop="${offset + nc.dur}" enable="true"${end}`)
      if (refers) continue
      lines.push(`          <Notes${id} timeUnit="beats">`)
      for (const n of nc.notes ?? []) {
        lines.push(`            <Note time="${n.time}" duration="${n.duration}" channel="${n.channel ?? 0}" key="${n.key}" vel="${n.vel ?? 0.8}"/>`)
      }
      lines.push('          </Notes>')
      lines.push('        </Clip>')
    }
    lines.push('      </Clips>')
  }
  for (const [idx, t] of tracks.entries()) {
    for (const { el, unit } of t.lanes ?? []) {
      if (!written.has(attr(child(el, 'Target'), 'parameter'))) continue
      const attrs = new Map(el.attrs).set('timeUnit', attr(el, 'timeUnit') || unit)
      if (t.kind === 'track' || t.kind === 'group') attrs.set('track', `tr_${idx}`)
      else attrs.delete('track')
      writeElement(el, attrs, '      ', lines)
    }
  }
  lines.push('    </Lanes>')

  if (project.markers?.length) {
    lines.push('    <Markers timeUnit="beats">')
    for (const m of project.markers) {
      const col = m.colour ? ` color="${esc(m.colour)}"` : ''
      lines.push(`      <Marker name="${esc(m.name)}"${col} time="${m.beat}"/>`)
    }
    lines.push('    </Markers>')
  }

  if (project.tempos?.length) {
    lines.push('    <TempoAutomation timeUnit="beats" unit="bpm">')
    lines.push('      <Target parameter="tempo_p"/>')
    for (const pt of project.tempos) {
      lines.push(`      <RealPoint time="${pt.beat}" value="${clamp(pt.bpm, MIN_BPM, MAX_BPM)}" interpolation="${pt.ramp ? 'linear' : 'hold'}"/>`)
    }
    lines.push('    </TempoAutomation>')
  }

  if (project.signatures?.length) {
    lines.push('    <TimeSignatureAutomation timeUnit="beats">')
    lines.push('      <Target parameter="ts_p"/>')
    for (const pt of project.signatures) {
      lines.push(`      <TimeSignaturePoint time="${pt.beat}" numerator="${pt.numerator}" denominator="${pt.denominator}"/>`)
    }
    lines.push('    </TimeSignatureAutomation>')
  }

  lines.push('  </Arrangement>')
  lines.push('</Project>\n')
  return lines.join('\n')
}

// ---------- Stored ZIP writer ----------

function buildZip(entries) {
  const parts = []
  const cdParts = []
  let offset = 0

  for (const { name, data } of entries) {
    const nameBytes = encoder.encode(name)
    const crc = crc32(data)
    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, LFH_SIG, true)
    lv.setUint16(4, ZIP_VERSION, true)
    lv.setUint16(6, UTF8_FLAG, true)
    lv.setUint16(12, DOS_DATE, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, CD_SIG, true)
    cv.setUint16(4, ZIP_VERSION, true)
    cv.setUint16(6, ZIP_VERSION, true)
    cv.setUint16(8, UTF8_FLAG, true)
    cv.setUint16(14, DOS_DATE, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)

    parts.push(local, data)
    cdParts.push(cd)
    offset += local.length + data.length
  }

  let cdSize = 0
  for (const c of cdParts) cdSize += c.length
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, EOCD_SIG, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)

  return new Blob([...parts, ...cdParts, eocd], { type: 'application/zip' })
}

/**
 * Packs a DAWproject object and Map of `archivePath -> { rate, channels: Float32Array[] }`
 * into a `.dawproject` Blob valid against the published DAWproject 1.0 schema.
 */
export function writeDawproject(project, audio = new Map(), metadata = {}) {
  check(project && typeof project === 'object', 'A project object is required.')
  check(audio instanceof Map, 'Audio must be provided as a Map.')
  const entries = [
    { name: 'metadata.xml', data: encoder.encode(serializeMetadataXml(metadata.title ?? project.title ?? '', metadata.comment ?? '')) },
    { name: 'project.xml', data: encoder.encode(serializeDawprojectXml(project)) },
  ]
  for (const [path, sample] of audio) {
    check(isSafeArchivePath(path), `Unsafe audio archive path: ${path}`)
    entries.push({ name: path, data: encodeWavFloat32(sample) })
  }
  return buildZip(entries)
}

/**
 * Opens a `.dawproject` Blob (stored or deflate-compressed) and returns
 * `{ project, metadata, audio: Map<string, { rate, channels }>, leftOut: string[] }`.
 */
export async function readDawproject(blob) {
  check(blob && typeof blob.size === 'number' && typeof blob.slice === 'function', 'No DAWproject file was provided.')
  const entries = await readZipEntries(blob)
  const projectEntry = entries.get('project.xml')
  check(projectEntry, 'This archive is not a DAWproject file (missing project.xml).')

  const budget = { used: 0 }
  const projectBytes = await extractEntry(blob, projectEntry, MAX_XML_BYTES, budget)
  const { project, leftOut } = parseProjectXml(projectBytes)

  let metadata = {}
  const metaEntry = entries.get('metadata.xml')
  if (metaEntry) {
    const metaBytes = await extractEntry(blob, metaEntry, MAX_XML_BYTES, budget)
    metadata = parseMetadataXml(metaBytes)
    if (metadata.title) project.title = metadata.title
  }

  const audio = new Map()
  for (const track of project.tracks) {
    for (const clip of track.audioClips) {
      if (audio.has(clip.file)) continue
      const entry = entries.get(clip.file)
      if (!entry) {
        leftOut.push(`Audio file "${clip.file}" is missing from the archive.`)
        continue
      }
      const wavBytes = await extractEntry(blob, entry, MAX_ENTRY_BYTES, budget)
      audio.set(clip.file, decodeWavFloat32(wavBytes))
    }
  }

  return { project, metadata, audio, leftOut }
}
